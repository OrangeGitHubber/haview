import { useEffect } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { WithInfo } from '../../components/InfoTip';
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

import type { SettingsRowProps as RowProps } from '../../plugins/types';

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
        note={
          w.on
            ? `Now: ${moodLabel(previewMood.value ?? weatherMood.value ?? live)}${
                entity ? ` (${entity.state}, ${entity.attributes.temperature}${unit})` : ''
              } → ${lookName(lookForMood(w, (previewMood.value ?? weatherMood.value ?? live) || 'partly'))}${
                previewMood.value ? ' · preview' : ''
              }`
            : undefined
        }
        hint="The look changes with the current weather: sunny, cloudy, rain, storm, snow, fog, cold, hot and clear nights. Pick which look goes with each below. A change waits 5 minutes, so the screen doesn't flicker."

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
        hint="A quiet animation behind the cards that shows the current weather: rain and snow fall, the sun glows by day, the moon (in its real phase) and stars come out at night, clouds and fog drift, lightning flashes. Glass cards skip their blur while it runs."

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
