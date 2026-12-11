import { useState } from 'preact/hooks';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { isSettingEntity, labelsOf } from '../lib/ha/registryFlags';
import { isLightEntity, isLightSwitch } from '../lib/lightish';
import { displayName } from '../lib/names';
import { ensureLabels, haLabels, labelName } from '../lib/ha/labels';
import { useCountedLights } from './PageHeader';
import { Section, Field } from './OptionsDialog';
import {
  newId,
  removeElement,
  settings,
  updateHeader,
  type HeaderAlert,
  type LightGroup,
  type HeaderWeather,
} from '../lib/settings';
import { AlertRulesEditor } from '../elements/AlertRulesEditor';
import {
  headerAlerts,
  pushOwnToShared,
  setHeaderAlerts,
  setUseShared,
  sharedPills,
} from '../lib/sharedPills';
import { EntityChooser } from '../elements/EntityChooser';
import { TextSizeRow } from '../elements/TextSizeRow';
import { headerWeatherOf } from './WeatherPopup';
import opt from './options.module.css';

/**
 * Which lights the "lights on" pill counts. Device settings (status LEDs,
 * button backlights: HA's entity category) are left out unless ticked here.
 */
function LightChooser() {
  const [open, setOpen] = useState(false);
  const h = settings.value.header;
  const all = [
    ...useEntitiesByDomain('light').value.filter(isLightEntity),
    ...useEntitiesByDomain('switch').value.filter((sw) =>
      isLightSwitch(sw, labelsOf(sw.entity_id)),
    ),
  ];
  const counted = new Set(useCountedLights(h).map((l) => l.entity_id));
  const sorted = [...all].sort((a, b) =>
    displayName(a, a.entity_id).localeCompare(displayName(b, b.entity_id)),
  );
  const set = (id: string, on: boolean) => {
    const next = { ...h.lightCount };
    // back to the default when the choice matches it
    if (on === !isSettingEntity(id)) delete next[id];
    else next[id] = on;
    updateHeader({ lightCount: next });
  };
  return (
    <>
      <div class={opt.summary}>
        <span class={opt.summaryText}>
          <span class={opt.summaryName}>Lights counted</span>
          <span class={opt.dim}>
            {counted.size} of {all.length}: lights, plus switches with the light label or named
            light/lamp (status LEDs and backlights are left out)
          </span>
        </span>
        <button class={opt.segBtn} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Choose…'}
        </button>
      </div>
      {open && (
        <ul class={opt.checklist}>
          {sorted.map((l) => (
            <li key={l.entity_id} class={opt.checkItem}>
              <label style={{ display: 'contents' }}>
                <input
                  type="checkbox"
                  checked={counted.has(l.entity_id)}
                  onChange={(e) => set(l.entity_id, (e.target as HTMLInputElement).checked)}
                />
                <span class={opt.checkName} title={l.entity_id}>
                  {displayName(l, l.entity_id)}
                  {isSettingEntity(l.entity_id) && (
                    <span class={opt.dim}> · device LED / setting</span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** a select of Home Assistant's labels; keeps a label HA no longer has */
function LabelSelect({
  value,
  onChange,
  none,
}: {
  value: string;
  onChange: (id: string) => void;
  none: string;
}) {
  ensureLabels();
  const labels = haLabels.value ?? [];
  const missing = value && !labels.some((l) => l.label_id === value);
  return (
    <select value={value} onChange={(e) => onChange((e.target as HTMLSelectElement).value)}>
      <option value="">{none}</option>
      {missing && <option value={value}>{value} (not in Home Assistant yet)</option>}
      {labels.map((l) => (
        <option key={l.label_id} value={l.label_id}>
          {l.name}
        </option>
      ))}
    </select>
  );
}

/**
 * Lights by Home Assistant label: the label that makes a switch (a Kasa wall
 * switch, a lamp plug) count as a light, and extra groups with a pill each.
 */
function LightLabels() {
  const h = settings.value.header;
  const setGroup = (id: string, patch: Partial<LightGroup>) =>
    updateHeader({
      lightGroups: h.lightGroups.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    });
  return (
    <>
      <Field label="Light label">
        <LabelSelect
          value={h.lightLabel}
          onChange={(v) => updateHeader({ lightLabel: v })}
          none="None (names only)"
        />
      </Field>
      <p class={opt.dim}>
        Switches with this Home Assistant label count as lights, whatever their name. Switches named
        “… light” or “… lamp” count anyway.
      </p>
      <div class={opt.summary}>
        <span class={opt.summaryText}>
          <span class={opt.summaryName}>Light groups</span>
          <span class={opt.dim}>
            Another label, such as “Kids lights”, gets its own pill (“2 kids lights on”) while any
            of them is on. They still count in “lights on”.
          </span>
        </span>
        <button
          class={opt.segBtn}
          onClick={() =>
            updateHeader({
              lightGroups: [...h.lightGroups, { id: newId('g'), label: '', name: '' }],
            })
          }
        >
          Add group
        </button>
      </div>
      {h.lightGroups.map((g) => (
        <div key={g.id} class={opt.groupRow}>
          <LabelSelect
            value={g.label}
            onChange={(v) =>
              setGroup(g.id, {
                label: v,
                name: g.name || (v ? labelName(v) : ''),
              })
            }
            none="Choose a label…"
          />
          <input
            type="text"
            value={g.name}
            placeholder={g.label ? labelName(g.label) : 'Pill name'}
            onInput={(e) => setGroup(g.id, { name: (e.target as HTMLInputElement).value })}
            aria-label="Pill name"
          />
          <button
            class={opt.segBtn}
            onClick={() =>
              updateHeader({
                lightGroups: h.lightGroups.filter((x) => x.id !== g.id),
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
    </>
  );
}

const DAY_CHOICES = [3, 4, 5, 6, 7];
const CLOSE_CHOICES = [0, 15, 30, 60, 120];

/** alert ribbons on any page, with their rules (to move them to the header) */
function ribbons(): {
  pageId: string;
  pageTitle: string;
  id: string;
  items: HeaderAlert[];
}[] {
  const out: {
    pageId: string;
    pageTitle: string;
    id: string;
    items: HeaderAlert[];
  }[] = [];
  for (const p of settings.value.pages)
    for (const el of p.elements ?? []) {
      if (el.type !== 'alerts') continue;
      const items = Array.isArray(el.options?.items) ? (el.options.items as HeaderAlert[]) : [];
      out.push({ pageId: p.id, pageTitle: p.title, id: el.id, items });
    }
  return out;
}

const sameRule = (a: HeaderAlert, b: HeaderAlert) =>
  a.entityId === b.entityId && a.op === b.op && (a.value ?? '') === (b.value ?? '');

/**
 * Settings → Header: which house pills show,
 * the "show while…" alert pills (the alert ribbon's rules, moved into the
 * header) and the weather popup behind the clock.
 */
/**
 * Settings → Header: everything about the page header (title, clock, pills,
 * alert pills, weather popup), shown inline in the Settings panel.
 */
export function HeaderOptions() {
  const h = settings.value.header;
  const w = headerWeatherOf();
  const setWeather = (patch: Partial<HeaderWeather>) =>
    updateHeader({ weather: { ...w, ...patch } });

  const alerts = headerAlerts.value;
  const [pushed, setPushed] = useState(false);
  const copyFrom = (items: HeaderAlert[]) => {
    const add = items
      .filter((it) => !alerts.some((x) => sameRule(x, it)))
      .map((it) => ({ ...it, id: newId('a') }));
    setHeaderAlerts([...alerts, ...add]);
  };

  const pill = (key: 'lights' | 'locks' | 'open' | 'plex', label: string) => (
    <label class={opt.checkItem}>
      <input
        type="checkbox"
        checked={h[key]}
        onChange={(e) => updateHeader({ [key]: (e.target as HTMLInputElement).checked })}
      />
      <span class={opt.checkName}>{label}</span>
    </label>
  );

  return (
    <div class={opt.form}>
      <Section title="Page title">
        <div class={opt.seg}>
          {(
            [
              ['show', 'Show'],
              ['hideMain', 'Hide on the main page'],
              ['hide', 'Hide everywhere'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${opt.segBtn}${h.pageTitle === v ? ` ${opt.segActive}` : ''}`}
              onClick={() => updateHeader({ pageTitle: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Clock layout">
        <div class={opt.seg}>
          {(
            [
              ['stacked', 'Stacked'],
              ['row', 'One row'],
              ['side', 'Side block'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${opt.segBtn}${h.clockLayout === v ? ` ${opt.segActive}` : ''}`}
              onClick={() => updateHeader({ clockLayout: v })}
            >
              {label}
            </button>
          ))}
        </div>
        <p class={opt.dim}>
          Stacked: time over the date and weather. One row: date and weather, then a bigger time at
          the right. Side block: the biggest time, with the date and weather beside it. Phones
          always use Stacked.
        </p>
      </Section>

      <Section title="Clock and weather colour">
        <label class={opt.checkItem}>
          <input
            type="checkbox"
            checked={h.clockFollowAccent}
            onChange={(e) =>
              updateHeader({
                clockFollowAccent: (e.target as HTMLInputElement).checked,
              })
            }
          />
          <span class={opt.checkName}>Follow the profile colour (accent)</span>
        </label>
        {!h.clockFollowAccent && (
          <Field label="Own colour">
            <input
              type="color"
              value={h.clockColor}
              onInput={(e) =>
                updateHeader({
                  clockColor: (e.target as HTMLInputElement).value,
                })
              }
              aria-label="Clock and weather colour"
            />
          </Field>
        )}
      </Section>

      <Section title="Weather popup (tap the clock)">
        {!h.weather && (
          <p class={opt.dim}>Using the settings of your weather card until you change them here.</p>
        )}
        <EntityChooser
          current={w.entityId}
          filter={(en) => en.entity_id.startsWith('weather.')}
          onPick={(entityId) => setWeather({ entityId })}
          emptyLabel="The profile's weather entity"
          startClosed
        />
        <Field label="Forecast days">
          <div class={opt.seg}>
            {DAY_CHOICES.map((d) => (
              <button
                key={d}
                class={`${opt.segBtn}${w.forecastDays === d ? ` ${opt.segActive}` : ''}`}
                onClick={() => setWeather({ forecastDays: d })}
              >
                {d}
              </button>
            ))}
          </div>
        </Field>
        <label class={opt.checkItem}>
          <input
            type="checkbox"
            checked={w.liveSky}
            onChange={(e) => setWeather({ liveSky: (e.target as HTMLInputElement).checked })}
          />
          <span class={opt.checkName}>
            Live sky (rain, snow, sun or moon moving behind the temperature)
          </span>
        </label>
        <label class={opt.checkItem}>
          <input
            type="checkbox"
            checked={w.hourlyCurve}
            onChange={(e) => setWeather({ hourlyCurve: (e.target as HTMLInputElement).checked })}
          />
          <span class={opt.checkName}>
            Temperature curve for the next hours (off: a plain row of hours)
          </span>
        </label>
        <TextSizeRow scale={w.fontScale} onChange={(pct) => setWeather({ fontScale: pct })} />
        <Field label="Closes by itself (weather and lights popups)">
          <div class={opt.seg}>
            {CLOSE_CHOICES.map((n) => (
              <button
                key={n}
                class={`${opt.segBtn}${h.weatherClose === n ? ` ${opt.segActive}` : ''}`}
                onClick={() => updateHeader({ weatherClose: n })}
              >
                {n === 0 ? 'Never' : n < 60 ? `${n} s` : `${n / 60} min`}
              </button>
            ))}
          </div>
        </Field>
      </Section>

      <Section title="House pills">
        <p class={opt.dim}>Tap a pill on the header to see the list (lights by room).</p>
        {pill('lights', 'Lights on (or "Lights off")')}
        {pill('locks', 'Unlocked locks (only while a lock is unlocked)')}
        {pill('open', 'Doors and windows open (door sensors)')}
        {pill('plex', 'Plex: one pill per person watching, at home or away (who and what)')}
        <LightLabels />
        <LightChooser />
      </Section>

      <Section title="Alert pills">
        <label class={opt.checkItem}>
          <input
            type="checkbox"
            checked={h.sharedAlerts}
            onChange={(e) => setUseShared((e.target as HTMLInputElement).checked)}
          />
          <span class={opt.checkName}>Share these rules with all profiles</span>
        </label>
        <p class={opt.dim}>
          {h.sharedAlerts
            ? 'One list for every screen: a change here shows on all profiles that share (within a minute). Pill names you set travel along.'
            : "This profile keeps its own list. Turn sharing on to use the shared list again (this profile's list is kept, unused)."}
        </p>
        {!h.sharedAlerts && (
          <div class={opt.summary}>
            <span class={opt.summaryText}>
              <span class={opt.summaryName}>Replace the shared rules with this list</span>
              <span class={opt.dim}>
                {pushed
                  ? 'Done: every sharing profile now shows these rules.'
                  : `Shared now: ${sharedPills.value?.alerts.length ?? 0} rule(s)`}
              </span>
            </span>
            <button
              class={opt.segBtn}
              onClick={() => void pushOwnToShared().then((ok) => setPushed(ok))}
            >
              Push to all
            </button>
          </div>
        )}
        <AlertRulesEditor
          items={alerts}
          onChange={setHeaderAlerts}
          startClosed
          hint="A pill appears on the header only while its rule holds (door open, temperature over a limit…). Tap it for the device."
        />
        {ribbons().map((r) => {
          const fresh = r.items.filter((it) => !alerts.some((x) => sameRule(x, it)));
          return (
            <div key={r.id} class={opt.summary}>
              <span class={opt.summaryText}>
                <span class={opt.summaryName}>Alert ribbon on {r.pageTitle}</span>
                <span class={opt.dim}>
                  {r.items.length} rule{r.items.length === 1 ? '' : 's'}
                  {fresh.length < r.items.length
                    ? `, ${r.items.length - fresh.length} already here`
                    : ''}
                </span>
              </span>
              {fresh.length > 0 && (
                <button class={opt.segBtn} onClick={() => copyFrom(r.items)}>
                  Copy rules
                </button>
              )}
              {fresh.length === 0 && (
                <button
                  class={opt.segBtn}
                  onClick={() => removeElement(r.pageId, r.id)}
                  title="Its rules are all in the header now"
                >
                  Remove ribbon
                </button>
              )}
            </div>
          );
        })}
      </Section>
    </div>
  );
}
