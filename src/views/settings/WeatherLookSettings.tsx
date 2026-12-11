import { useEffect } from 'preact/hooks';
import type { ComponentChildren, FunctionComponent } from 'preact';
import { settings, updateSettings } from '../../lib/settings';
import { useEntitiesByDomain, useEntity } from '../../lib/ha/entities';
import {
  LOOKS,
  WEATHER_MOODS,
  lookForMood,
  previewMood,
  weatherMood,
  type LookId,
  type WeatherLookSettings,
  type WeatherMood,
} from '../../lib/looks';
import { useLiveMood, weatherLookEntity } from '../../components/WeatherLook';
import styles from './settings.module.css';

type RowProps = { label: string; hint?: string; children: ComponentChildren };

const lookName = (id: LookId) => LOOKS.find((l) => l.id === id)?.name ?? id;
const moodLabel = (m: WeatherMood | null) =>
  m ? (WEATHER_MOODS.find((x) => x.id === m)?.label ?? m) : 'unknown';

/**
 * Settings → Background & weather → "Follow the weather": the look changes with the current
 * weather (components/WeatherLook.tsx). Each mood picks a look; Preview shows
 * a mood's look right away (not saved, ends when leaving Settings).
 */
export function WeatherLookRows({ Row }: { Row: FunctionComponent<RowProps> }) {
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

  return (
    <>
      <Row
        label="Follow the weather"
        hint={
          w.on
            ? `Now: ${moodLabel(previewMood.value ?? weatherMood.value ?? live)}${
                entity ? ` (${entity.state}, ${entity.attributes.temperature}${unit})` : ''
              } → ${lookName(lookForMood(w, (previewMood.value ?? weatherMood.value ?? live) || 'partly'))}${
                previewMood.value ? ' · preview' : ''
              }. A change waits 5 minutes so the screen doesn't flicker.`
            : 'The look changes with the current weather: sunny, cloudy, rain, storm, snow, fog, cold, hot and clear nights'
        }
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
              class={`${styles.modeBtn}${w.on === v ? ` ${styles.modeActive}` : ''}`}
              onClick={() => set({ on: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>
      <Row
        label="Weather effects"
        hint={
          w.effects
            ? 'Rain and snow fall, the sun glows by day, the moon (in its real phase) and stars come out at night, clouds and fog drift. Glass cards skip their blur while it runs.'
            : 'Subtle animation behind the cards that shows the current weather: rain, snow, sun, moon and stars, clouds, fog, lightning'
        }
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
      {w.on && (
        <>
          {WEATHER_MOODS.map(({ id, label, hint }) => {
            const previewing = previewMood.value === id;
            const now = (weatherMood.value ?? live) === id;
            return (
              <Row
                key={id}
                label={`${label}${now ? ' · now' : ''}`}
                hint={
                  id === 'cold'
                    ? `Dry weather below ${w.coldBelow}${unit}`
                    : id === 'hot'
                      ? `Sunny above ${w.hotAbove}${unit}`
                      : hint
                }
              >
                <div class={styles.modeRow}>
                  <select
                    class={styles.select}
                    value={lookForMood(w, id)}
                    aria-label={`Look for ${label}`}
                    onChange={(e) => setMap(id, (e.target as HTMLSelectElement).value as LookId)}
                  >
                    {LOOKS.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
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
          <Row label="Cold below" hint={`Temperature in ${unit} from the weather entity`}>
            <input
              type="number"
              class={styles.select}
              style={{ width: '5.5rem' }}
              value={w.coldBelow}
              onChange={(e) => set({ coldBelow: Number((e.target as HTMLInputElement).value) })}
            />
          </Row>
          <Row label="Hot above" hint={`Temperature in ${unit} from the weather entity`}>
            <input
              type="number"
              class={styles.select}
              style={{ width: '5.5rem' }}
              value={w.hotAbove}
              onChange={(e) => set({ hotAbove: Number((e.target as HTMLInputElement).value) })}
            />
          </Row>
          <Row label="Weather from" hint="Default: the profile's weather entity">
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
