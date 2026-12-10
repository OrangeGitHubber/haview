import { useEffect, useRef } from 'preact/hooks';
import { settings } from '../lib/settings';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import {
  lookForMood,
  moodOf,
  previewMood,
  weatherLook,
  weatherMood,
  type WeatherMood,
} from '../lib/looks';

/** a new mood must last this long before the look changes (no flicker) */
const HOLD_MS = 5 * 60 * 1000;

/** the weather entity "Follow the weather" reads */
export function weatherLookEntity(): string {
  const s = settings.value;
  return s.weatherLook.entityId || s.weather.entityId || '';
}

/** the mood right now from Home Assistant (no hold), or null when unknown */
export function useLiveMood(): WeatherMood | null {
  const s = settings.value;
  const all = useEntitiesByDomain('weather').value;
  // no entity picked anywhere: use the first weather entity HA has
  const w = useEntity(weatherLookEntity() || all[0]?.entity_id || '').value;
  const sun = useEntity('sun.sun').value;
  if (!w) return null;
  const temp = Number(w.attributes.temperature);
  const sunDown = sun ? sun.state === 'below_horizon' : false;
  return moodOf(w.state, Number.isFinite(temp) ? temp : undefined, sunDown, s.weatherLook);
}

/**
 * Renders nothing: while "Follow the weather" is on, picks the look for the
 * current weather and publishes it (lib/looks weatherLook; settings.ts applies
 * it). The first mood applies at once; later changes wait HOLD_MS so a
 * condition flipping between two states doesn't make the screen flicker.
 * A Settings preview applies at once.
 */
export function WeatherLook() {
  const s = settings.value;
  const live = useLiveMood();
  const shown = useRef<WeatherMood | null>(null);

  useEffect(() => {
    if (!s.weatherLook.on) {
      weatherLook.value = null;
      weatherMood.value = null;
      shown.current = null;
      return;
    }
    const preview = previewMood.value;
    if (preview) {
      weatherLook.value = lookForMood(s.weatherLook, preview);
      weatherMood.value = preview;
      return;
    }
    const apply = (m: WeatherMood) => {
      shown.current = m;
      weatherMood.value = m;
      weatherLook.value = lookForMood(s.weatherLook, m);
    };
    // back from a preview, or the mood's look was changed in Settings: show
    // the current mood's look again straight away
    if (shown.current) apply(shown.current);
    else {
      weatherLook.value = null;
      weatherMood.value = null;
    }
    if (!live) return; // weather not known yet: keep what is shown
    if (shown.current === null || shown.current === live) {
      apply(live);
      return;
    }
    const t = setTimeout(() => apply(live), HOLD_MS);
    return () => clearTimeout(t);
    // s.weatherLook covers map/threshold edits; previewMood.value is read above
  }, [s.weatherLook, live, previewMood.value]);

  return null;
}
