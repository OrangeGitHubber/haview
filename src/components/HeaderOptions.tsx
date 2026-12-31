import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { isSettingEntity, labelsOf } from '../lib/ha/registryFlags';
import { isLightEntity, isLightSwitch } from '../lib/lightish';
import { displayName } from '../lib/names';
import { ensureLabels, haLabels, labelName } from '../lib/ha/labels';
import { useCountedLights } from './HousePills';
import { Section, Field, CheckItem } from './OptionsDialog';
import { InfoButton, InfoText, useInfo } from './InfoTip';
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
/** a name (+ ⓘ) with a short visible note, and its button on the right */
function Summary({
  name,
  note,
  info,
  children,
}: {
  name: string;
  note?: ComponentChildren;
  info?: ComponentChildren;
  children?: ComponentChildren;
}) {
  const [open, toggle] = useInfo();
  return (
    <div>
      <div class={opt.summary}>
        <span class={opt.summaryText}>
          <span class={opt.summaryLine}>
            <span class={opt.summaryName}>{name}</span>
            {info && <InfoButton open={open} onToggle={toggle} about={name} />}
          </span>
          {note && <span class={opt.dim}>{note}</span>}
        </span>
        {children}
      </div>
      {info && open && <InfoText>{info}</InfoText>}
    </div>
  );
}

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
      <Summary
        name="Lights counted"
        note={`${counted.size} of ${all.length}`}
        info="Lights, plus switches with the light label or named “… light” / “… lamp”. Status LEDs and backlights are left out. Choose… to add or drop single ones."
      >
        <button class={opt.segBtn} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Done' : 'Choose…'}
        </button>
      </Summary>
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
      <Field
        label="Light label"
        info="Switches with this Home Assistant label count as lights, whatever their name. Switches named “… light” or “… lamp” count anyway."
      >
        <LabelSelect
          value={h.lightLabel}
          onChange={(v) => updateHeader({ lightLabel: v })}
          none="None (names only)"
        />
      </Field>
      <Summary
        name="Light groups"
        info="Another label, such as “Kids lights”, gets its own pill (“2 kids lights on”) while any of them is on. They still count in “lights on”."
      >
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
      </Summary>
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

  const pill = (
    key: 'lights' | 'locks' | 'open' | 'garage' | 'plex' | 'battery' | 'usenet' | 'batteryNew' | 'vacuums' | 'vacuumBin' | 'dryer' | 'packages' | 'systemAlerts',
    label: string,
    info: string,
  ) => (
    <CheckItem
      checked={h[key]}
      onChange={(v) => updateHeader({ [key]: v })}
      label={label}
      info={info}
    />
  );

  return (
    // inline in the Settings panel, which has its own padding
    <div class={opt.form} style={{ padding: '6px 0 0' }}>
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

      <Section
        title="Clock layout"
        info="Stacked: the time over the date and weather. One row: date and weather, then a bigger time at the right. Side block: the biggest time, with the date and weather beside it. Phones always use Stacked."
      >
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
      </Section>

      <Section title="Clock and weather colour">
        <CheckItem
          checked={h.clockFollowAccent}
          onChange={(v) => updateHeader({ clockFollowAccent: v })}
          label="Follow the accent colour"
        />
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

      <Section
        title="Weather popup"
        info={
          <>
            <p>Opens when you tap the clock on the header.</p>
            {!h.weather && (
              <p>It uses the settings of your weather card until you change them here.</p>
            )}
          </>
        }
      >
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
        <CheckItem
          checked={w.liveSky}
          onChange={(v) => setWeather({ liveSky: v })}
          label="Live sky"
          info="Rain, snow, the sun or the moon moving behind the temperature."
        />
        <CheckItem
          checked={w.hourlyCurve}
          onChange={(v) => setWeather({ hourlyCurve: v })}
          label="Temperature curve"
          info="A curve of the temperature over the next hours. Off: a plain row of hours."
        />
        <TextSizeRow scale={w.fontScale} onChange={(pct) => setWeather({ fontScale: pct })} />
        <CheckItem
          checked={h.freeze}
          onChange={(v) => updateHeader({ freeze: v })}
          label="Freeze warning"
          info="“Freeze Thu 30°” under the clock when the forecast drops to freezing today or in the next two days."
        />
        <Field
          label="Closes by itself"
          info="How long popups stay open without a touch: the weather, thermostats, live cameras and the header's lists."
        >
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

      <Section
        title="House pills"
        info="Small status pills on the header. Tap one on the dashboard to see the list behind it (lights by room)."
      >
        {pill('lights', 'Lights on', 'How many lights are on, or “Lights off” when none are.')}
        {pill('locks', 'Unlocked locks', 'Shows only while a lock is unlocked.')}
        {pill('open', 'Doors and windows open', 'From the door and window sensors. Garage doors have their own pill.')}
        {pill(
          'garage',
          'Garage door open',
          'Its own pill, so a garage door is never mistaken for a house door. From sensors set to “Show as: Garage door” in Home Assistant (and garage door covers).',
        )}
        {pill('plex', 'Plex', 'One pill per person watching, at home or away: who, and what.')}
        {pill(
          'battery',
          'Low batteries',
          'From Battery Notes: devices below their own alert level (e.g. the Yale lock at 60 %). Tap the pill for the list and what to buy. “Clear” hides it on that screen until the daily battery check runs again.',
        )}
        {pill(
          'usenet',
          'Usenet data low',
          'From Home Assistant (sensor.usenet_gb_left): shows while less than 5 GB of the prepaid Usenet block is left, until a new block is added. Tap it to add one (50 GB, 100 GB or another size; needs the PIN). Adding it in HA instead (script “Usenet: new block”) clears it too.',
        )}
        {pill(
          'batteryNew',
          'New batteries?',
          'When Battery Notes sees a battery jump up (e.g. 59 % → 97 %), a green pill asks whether you replaced it. “Yes” (PIN) presses that device’s Battery replaced button, so its replaced date becomes today; “No” drops the question. Rechargeable batteries (Battery Notes type “Rechargeable…”) are never asked: a jump there is just a charge. Needs Home Assistant’s battery_replaced package (sensor.battery_replaced_questions).',
        )}
        {pill(
          'vacuums',
          'Robot vacuum needs help',
          'A red pill while a robot vacuum is stuck, or stopped somewhere and not on its dock: which one, and what is wrong. Tap it to start it again, send it home or let it beep. It goes away by itself once the vacuum is moving again or back on its dock; “Clear” hides it on that screen until then. A vacuum that is just cleaning never shows here. Home Assistant decides it, with its robot_vacuum_help package (binary_sensor.…_needs_help); without that, only a vacuum that reports an error counts.',
        )}
        {pill(
          'vacuumBin',
          'Robot vacuum bin full',
          'A yellow pill while a robot vacuum says its bin is full. It goes away by itself once the bin was taken out, emptied and put back; “Clear” hides it on that screen until then. From the vacuum’s own sensor in Home Assistant (binary_sensor.…_bin_full), which knows full or not full, not how full. A vacuum without that sensor, such as a Shark, never shows here.',
        )}
        {pill(
          'dryer',
          'Dryer',
          'While the clothes dryer runs: for how long already. Then “Dryer is done” until someone taps Clear or it starts again. Tap the pill for the times and the Clear button. Home Assistant decides it from the dryer’s power use, with its dryer package (binary_sensor.dryer_running and the helper under Settings → Alarms → Dryer alarm).',
        )}
        {pill(
          'packages',
          'Packages on the way',
          'Packages from the shipping emails in your Gmail: how many are late, due today and on the way. Tap it for the list, to track one with its carrier or to hide one on every screen (for a package that never got a “delivered” email). Home Assistant keeps the list, with its packages package (sensor.packages_on_the_way) and a small script in each Gmail account; haview never sees the emails. No pill while there is nothing on the way.',
        )}
        {pill(
          'systemAlerts',
          'System alerts',
          'A bell pill while a message from Slack, Discord or a webhook (Settings → Connections) is unread on this profile: red for a problem, yellow for a warning. The bell rings when a new one comes in. Tap it to read them; each stays until you mark it read (here or in a System alerts card). Marking read stays in haview: Slack is not changed.',
        )}
        <LightLabels />
        <LightChooser />
      </Section>

      <Section
        title="Alert pills"
        info="A pill appears on the header only while its rule holds (a door open, a temperature over a limit…). Tap it on the dashboard for the device."
      >
        <CheckItem
          checked={h.sharedAlerts}
          onChange={setUseShared}
          label="Share with all profiles"
          info={
            h.sharedAlerts
              ? 'One list for every screen: a change here shows on all profiles that share, within a minute. Pill names you set travel along.'
              : "This profile keeps its own list. Turn sharing on to use the shared list again (this profile's own list is kept, unused)."
          }
        />
        {!h.sharedAlerts && (
          <Summary
            name="Replace the shared rules"
            note={
              pushed
                ? 'Done: every sharing profile now shows these rules.'
                : `Shared now: ${sharedPills.value?.alerts.length ?? 0} rule(s)`
            }
            info="Copies this profile's list over the shared list, so every profile that shares shows these rules."
          >
            <button
              class={opt.segBtn}
              onClick={() => void pushOwnToShared().then((ok) => setPushed(ok))}
            >
              Push to all
            </button>
          </Summary>
        )}
        <AlertRulesEditor
          items={alerts}
          onChange={setHeaderAlerts}
          startClosed
        />
        {ribbons().map((r) => {
          const fresh = r.items.filter((it) => !alerts.some((x) => sameRule(x, it)));
          return (
            <Summary
              key={r.id}
              name={`Alert ribbon on ${r.pageTitle}`}
              note={`${r.items.length} rule${r.items.length === 1 ? '' : 's'}${
                fresh.length < r.items.length ? `, ${r.items.length - fresh.length} already here` : ''
              }`}
              info="An older alert ribbon card on that page. Copy its rules here, then remove the ribbon so the alerts don't show twice."
            >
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
            </Summary>
          );
        })}
      </Section>
    </div>
  );
}
