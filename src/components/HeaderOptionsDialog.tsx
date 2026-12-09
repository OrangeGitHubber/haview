import { useState } from 'preact/hooks';
import { Modal } from './Modal';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { isSettingEntity, regFlags } from '../lib/ha/registryFlags';
import { isLightEntity, isLightSwitch } from '../lib/lightish';
import { displayName } from '../lib/names';
import { useCountedLights } from './PageHeader';
import { Section, Field } from './OptionsDialog';
import {
  newId,
  removeElement,
  settings,
  updateHeader,
  type HeaderAlert,
  type HeaderWeather,
} from '../lib/settings';
import { AlertRulesEditor } from '../elements/AlertRulesEditor';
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
      isLightSwitch(sw, regFlags.value[sw.entity_id]?.labels),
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
            {counted.size} of {all.length}: lights, and switches named light or lamp (status LEDs
            and backlights are left out)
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

const DAY_CHOICES = [3, 4, 5, 6, 7];
const CLOSE_CHOICES = [0, 15, 30, 60, 120];

/** alert ribbons on any page, with their rules (to move them to the header) */
function ribbons(): { pageId: string; pageTitle: string; id: string; items: HeaderAlert[] }[] {
  const out: { pageId: string; pageTitle: string; id: string; items: HeaderAlert[] }[] = [];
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
 * Settings → Appearance → Page header → Options: which house pills show,
 * the "show while…" alert pills (the alert ribbon's rules, moved into the
 * header) and the weather popup behind the clock.
 */
export function HeaderOptionsDialog({ onClose }: { onClose: () => void }) {
  const h = settings.value.header;
  const w = headerWeatherOf();
  const setWeather = (patch: Partial<HeaderWeather>) =>
    updateHeader({ weather: { ...w, ...patch } });

  const copyFrom = (items: HeaderAlert[]) => {
    const add = items
      .filter((it) => !h.alerts.some((x) => sameRule(x, it)))
      .map((it) => ({ ...it, id: newId('a') }));
    updateHeader({ alerts: [...h.alerts, ...add] });
  };

  const pill = (key: 'lights' | 'locks' | 'open', label: string) => (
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
    <Modal onClose={onClose} maxWidth={560} label="Page header options">
      <header class={opt.header}>
        <span>Page header</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <Section title="House pills">
          <p class={opt.dim}>Tap a pill on the header to see the list (lights by room).</p>
          {pill('lights', 'Lights on (or "Lights off")')}
          {pill('locks', 'Locks (unlocked or locked)')}
          {pill('open', 'Doors and windows open')}
          <LightChooser />
        </Section>

        <Section title="Alert pills">
          <AlertRulesEditor
            items={h.alerts}
            onChange={(next) => updateHeader({ alerts: next })}
            hint="A pill appears on the header only while its rule holds (door open, temperature over a limit…). Tap it for the device."
          />
          {ribbons().map((r) => {
            const fresh = r.items.filter((it) => !h.alerts.some((x) => sameRule(x, it)));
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

        <Section title="Weather popup (tap the clock)">
          {!h.weather && (
            <p class={opt.dim}>
              Using the settings of your weather card until you change them here.
            </p>
          )}
          <EntityChooser
            current={w.entityId}
            filter={(en) => en.entity_id.startsWith('weather.')}
            onPick={(entityId) => setWeather({ entityId })}
            emptyLabel="The profile's weather entity"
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
          <TextSizeRow scale={w.fontScale} onChange={(pct) => setWeather({ fontScale: pct })} />
          <Field label="Closes by itself">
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
      </div>
    </Modal>
  );
}
