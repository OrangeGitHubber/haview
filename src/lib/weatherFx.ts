import type { WeatherMood } from './looks';

/**
 * What the animated weather layer (components/WeatherEffects.tsx) draws.
 * Numbers are amounts, 0 = none, 1 = normal.
 */
export interface FxScene {
  sun: number; // glowing, pulsing sun (1 = normal, >1 = hot)
  moon: boolean; // moon in its real phase, with a soft halo
  stars: number;
  clouds: number; // how many drifting clouds
  wind: number; // cloud speed factor
  rain: number;
  hail: boolean;
  snow: number;
  lightning: boolean;
  fog: number;
  sparkle: number; // frost glints on cold, dry days
}

const NONE: FxScene = {
  sun: 0,
  moon: false,
  stars: 0,
  clouds: 0,
  wind: 1,
  rain: 0,
  hail: false,
  snow: 0,
  lightning: false,
  fog: 0,
  sparkle: 0,
};

const sky = (night: boolean, stars = 1): Partial<FxScene> =>
  night ? { moon: true, stars } : { sun: 1 };

/** The scene for a Home Assistant weather condition (weather.* state). */
export function sceneOf(
  condition: string | undefined,
  sunDown: boolean,
  temp: number | undefined,
  coldBelow: number,
  hotAbove: number,
): FxScene {
  let s: Partial<FxScene>;
  switch (condition) {
    case 'sunny':
      s = sky(sunDown);
      break;
    case 'clear-night':
      s = sky(true);
      break;
    case 'partlycloudy':
      s = { ...sky(sunDown, 0.5), clouds: 3 };
      break;
    case 'cloudy':
      s = { clouds: 6 };
      break;
    case 'windy':
    case 'windy-variant':
      s = { clouds: 5, wind: 3 };
      break;
    case 'rainy':
      s = { rain: 1, clouds: 3 };
      break;
    case 'pouring':
      s = { rain: 1.9, clouds: 4 };
      break;
    case 'lightning':
      s = { clouds: 5, lightning: true };
      break;
    case 'lightning-rainy':
    case 'exceptional':
      s = { rain: 1.5, clouds: 5, lightning: true };
      break;
    case 'hail':
      s = { rain: 0.8, hail: true, clouds: 4 };
      break;
    case 'snowy':
      s = { snow: 1, clouds: 2 };
      break;
    case 'snowy-rainy':
      s = { snow: 0.6, rain: 0.5, clouds: 3 };
      break;
    case 'fog':
      s = { fog: 1 };
      break;
    default:
      return NONE;
  }
  const scene = { ...NONE, ...s };
  const dry = !scene.rain && !scene.snow;
  if (temp !== undefined && dry && temp < coldBelow) scene.sparkle = 1;
  if (temp !== undefined && scene.sun && !sunDown && temp > hotAbove) scene.sun = 1.4;
  return scene;
}

/** A Settings preview of a mood: the typical scene for it. */
export function sceneOfMood(mood: WeatherMood): FxScene {
  const c = (cond: string, night = false) => sceneOf(cond, night, undefined, 0, 999);
  switch (mood) {
    case 'sunny':
      return c('sunny');
    case 'partly':
      return c('partlycloudy');
    case 'cloudy':
      return c('cloudy');
    case 'rain':
      return c('rainy');
    case 'storm':
      return c('lightning-rainy');
    case 'snow':
      return c('snowy');
    case 'fog':
      return c('fog');
    case 'night':
      return c('clear-night', true);
    case 'cold':
      return { ...c('sunny'), sparkle: 1 };
    case 'hot':
      return { ...c('sunny'), sun: 1.4 };
  }
}

export const isEmptyScene = (s: FxScene) =>
  !s.sun && !s.moon && !s.clouds && !s.rain && !s.snow && !s.fog && !s.lightning && !s.sparkle;

/** 0 = new moon … 0.5 = full … 1 = next new moon */
export function moonAge(now = Date.now()): number {
  const SYNODIC = 29.530588853;
  const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14); // a known new moon
  const days = (now - NEW_MOON) / 86_400_000;
  return (((days % SYNODIC) + SYNODIC) % SYNODIC) / SYNODIC;
}
