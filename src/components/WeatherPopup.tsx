import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { settings, type HeaderWeather } from '../lib/settings';
import WeatherWidget from '../views/main/weather/WeatherWidget';
import type { GridElement } from '../grid/types';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

/**
 * The weather popup's settings: its own (Settings → Page header), else the
 * first weather card on any page, so it matches the card already set up.
 */
export function headerWeatherOf(): HeaderWeather {
  const s = settings.value;
  if (s.header.weather) return s.header.weather;
  for (const p of s.pages)
    for (const el of p.elements ?? []) {
      if (el.type !== 'weather') continue;
      const o = el.options ?? {};
      return {
        entityId: typeof o.entityId === 'string' ? o.entityId : '',
        forecastDays: typeof o.forecastDays === 'number' ? o.forecastDays : 5,
        fontScale: typeof o.fontScale === 'number' ? o.fontScale : 100,
      };
    }
  return { entityId: '', forecastDays: 5, fontScale: 100 };
}

/**
 * Tapping the page header's clock or weather: a big weather card in a popup.
 * It closes by itself after header.weatherClose seconds (0 = never); any tap
 * inside restarts the countdown, shown as a thin bar along the bottom.
 */
export function WeatherPopup({ onClose }: { onClose: () => void }) {
  const w = headerWeatherOf();
  const secs = settings.value.header.weatherClose;
  // bumped on each tap inside, restarting both the timer and the bar
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!secs) return;
    const t = setTimeout(onClose, secs * 1000);
    return () => clearTimeout(t);
  }, [secs, round]);

  const element: GridElement = {
    id: 'header-weather',
    type: 'weather',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    options: {
      ...(w.entityId ? { entityId: w.entityId } : {}),
      forecastDays: w.forecastDays,
      fontScale: w.fontScale,
      dropHourlyAtXs: false,
    },
  };

  return (
    <Modal onClose={onClose} maxWidth={980} label="Weather">
      <div class={styles.wxPop} onPointerDown={() => setRound((r) => r + 1)}>
        <header class={opt.header}>
          <span>Weather</span>
          <button class={opt.close} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div class={`${styles.wxBody} hide-card-title`}>
          <WeatherWidget pageId="" element={element} editing={false} />
        </div>
        {secs > 0 && (
          <div
            key={round}
            class={styles.wxTimer}
            style={{ animationDuration: `${secs}s` }}
            aria-hidden="true"
          />
        )}
      </div>
    </Modal>
  );
}
