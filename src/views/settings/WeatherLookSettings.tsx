import { useEffect } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { WithInfo } from '../../components/InfoTip';
import { settings, updateSettings } from '../../lib/settings';
import { useEntitiesByDomain, useEntity } from '../../lib/ha/entities';
import {
  LOOKS,
  LOOK_FAMILIES,
  WEATHER_MOODS,
  WEATHER_PRESETS,
  weatherPresetOf,
  lookForMood,
  previewMood,
  weatherMood,
  type LookId,
  type WeatherLookSettings,
  type WeatherMood,
} from '../../lib/looks';
import { useLiveMood, weatherLookEntity } from '../../components/WeatherLook';
import styles from './settings.module.css';

import type { SettingsRowProps as RowProps } from '../../plugins/types';

export const lookName = (id: LookId) => LOOKS.find((l) => l.id === id)?.name ?? id;
export const moodLabel = (m: WeatherMood | null) =>
  m ? (WEATHER_MOODS.find((x) => x.id === m)?.label ?? m) : 'unknown';

/** Settings → Background & weather → Weather effects (works with or without Follow the weather) */
export function WeatherEffectsRow({ Row }: { Row: FunctionComponent<RowProps> }) {
  const w = settings.value.weatherLook;
  const set = (patch: Partial<WeatherLookSettings>) =>
    updateSettings({ weatherLook: { ...settings.peek().weatherLook, ...patch } });
  return (
    <Row
      label="Weather effects"
      hint="A quiet animation behind the cards that shows the current weather: rain and snow fall, the sun glows by day, the moon (in its real phase) and stars come out at night, clouds and fog drift, lightning flashes. Works with any look, also without Follow the weather (Look → Colours). Glass cards skip their blur while it runs."
    >
      <div class={styles.modeRow}>
        {(
          [
            [false, 'Off'],
            [true, 'On'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={label}
            class={`${styles.modeBtn}${w.effects === v ? ` ${styles.modeActive}` : ''}`}
            onClick={() => set({ effects: v })}
          >
            {label}
          </button>
        ))}
      </div>
    </Row>
  );
}

/** what Follow the weather shows right now, in words: "☁️ Cloudy → Overcast" */
export function useWeatherNow(): { mood: WeatherMood | null; look: LookId; preview: boolean } {
  const w = settings.value.weatherLook;
  const live = useLiveMood();
  const mood = previewMood.value ?? weatherMood.value ?? live;
  return { mood, look: mood ? lookForMood(w, mood) : settings.value.look, preview: !!previewMood.value };
}

/**
 * Settings → Look → Colours → Follow the weather: a starting set, then the
 * look for each kind of weather (components/WeatherLook.tsx switches it).
 * Preview shows a mood's look right away (not saved, ends when leaving Settings).
 */
export function WeatherMapRows({ Row }: { Row: FunctionComponent<RowProps> }) {
  const s = settings.value;
  const w = s.weatherLook;
  const live = useLiveMood();
  const entityId = weatherLookEntity();
  const entity = useEntity(entityId).value;
  const weathers = useEntitiesByDomain('weather').value;
  const unit =
    typeof entity?.attributes.temperature_unit === 'string' ? entity.attributes.temperature_unit : '°';
  // a preview is only for while you are here
  useEffect(() => () => void (previewMood.value = null), []);

  const set = (patch: Partial<WeatherLookSettings>) =>
    updateSettings({ weatherLook: { ...settings.peek().weatherLook, ...patch } });
  const setMap = (m: WeatherMood, id: LookId) =>
    set({ map: { ...settings.peek().weatherLook.map, [m]: id } });
  const preset = weatherPresetOf(w.map);

  return (
    <>
      <Row
        label="Start from"
        note={preset ? undefined : 'Changed by hand'}
        hint={
          <ul>
            {WEATHER_PRESETS.map((p) => (
              <li key={p.id}>
                {p.name}: {p.hint}
              </li>
            ))}
            <li>Any line below can still be changed after.</li>
          </ul>
        }
      >
        <div class={styles.modeRow}>
          {WEATHER_PRESETS.map((p) => (
            <button
              key={p.id}
              class={`${styles.modeBtn}${preset === p.id ? ` ${styles.modeActive}` : ''}`}
              onClick={() => set({ map: { ...p.map } })}
              aria-pressed={preset === p.id}
            >
              {p.name}
            </button>
          ))}
        </div>
      </Row>
      {(
        <>
          <WithInfo
            class={styles.subheadWrap}
            head={<h2 class={styles.subhead}>Look for each kind of weather</h2>}
            about="Look for each kind of weather"
            info={
              <ul>
                {WEATHER_MOODS.map(({ id, label, hint }) => (
                  <li key={id}>
                    {label}:{' '}
                    {id === 'cold'
                      ? `dry weather below ${w.coldBelow}${unit}`
                      : id === 'hot'
                        ? `sunny above ${w.hotAbove}${unit}`
                        : hint.toLowerCase() || 'fog or mist'}
                  </li>
                ))}
                <li>Preview shows a look here without waiting for the weather.</li>
              </ul>
            }
          />
          {WEATHER_MOODS.map(({ id, label }) => {
            const previewing = previewMood.value === id;
            const now = (weatherMood.value ?? live) === id;
            return (
              <Row
                key={id}
                label={label}
                note={now ? 'Now' : undefined}
              >
                <div class={styles.modeRow}>
                  <select
                    class={styles.select}
                    value={lookForMood(w, id)}
                    aria-label={`Look for ${label}`}
                    onChange={(e) => setMap(id, (e.target as HTMLSelectElement).value as LookId)}
                  >
                    {LOOK_FAMILIES.map((f) => (
                      <optgroup key={f.id} label={f.name}>
                        {LOOKS.filter((l) => l.family === f.id).map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <button
                    class={`${styles.modeBtn}${previewing ? ` ${styles.modeActive}` : ''}`}
                    onClick={() => (previewMood.value = previewing ? null : id)}
                  >
                    {previewing ? 'Stop preview' : 'Preview'}
                  </button>
                </div>
              </Row>
            );
          })}
          <Row
            label="Cold below"
            hint={`Below this temperature (${unit}, from the weather entity) dry weather counts as Cold.`}
          >
            <input
              type="number"
              class={styles.select}
              style={{ width: '5.5rem' }}
              value={w.coldBelow}
              onChange={(e) => set({ coldBelow: Number((e.target as HTMLInputElement).value) })}
            />
          </Row>
          <Row
            label="Hot above"
            hint={`Above this temperature (${unit}, from the weather entity) sunny weather counts as Hot.`}
          >
            <input
              type="number"
              class={styles.select}
              style={{ width: '5.5rem' }}
              value={w.hotAbove}
              onChange={(e) => set({ hotAbove: Number((e.target as HTMLInputElement).value) })}
            />
          </Row>
          <Row
            label="Weather from"
            hint="The Home Assistant weather entity the look follows. The first choice uses the profile's own weather entity."
          >
            <select
              class={styles.select}
              value={w.entityId}
              onChange={(e) => set({ entityId: (e.target as HTMLSelectElement).value })}
            >
              <option value="">Profile's weather ({s.weather.entityId || 'none'})</option>
              {weathers.map((e) => (
                <option key={e.entity_id} value={e.entity_id}>
                  {typeof e.attributes.friendly_name === 'string'
                    ? e.attributes.friendly_name
                    : e.entity_id}
                </option>
              ))}
            </select>
          </Row>
        </>
      )}
    </>
  );
}
