import { signal } from '@preact/signals';
/**
 * Look presets (the colours live in theme.css under [data-look]) and the
 * per-sun-phase background photos. Classic is the original orange look and
 * the default; the others are the glass looks from the look-refresh mock-up.
 */

export type LookId =
  | 'classic'
  | 'midnight'
  | 'dusk'
  | 'daylight'
  | 'graphite'
  | 'envview'
  | 'envlight'
  | 'sunny'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'frost'
  | 'fog'
  | 'cold'
  | 'heat';
export type SunPhase = 'day' | 'blue' | 'night';

export interface LookDef {
  id: LookId;
  name: string;
  /** preview colours for the picker: background, card, accent */
  bg: string;
  card: string;
  accent: string;
  /** what the preset suggests for the background when picked */
  suggestBg: 'flat' | 'photo';
  /** where Settings lists it: haview's own looks, EnvView's colours, or the
      looks made for "Follow the weather" (also usable on their own) */
  family: LookFamily;
}

export type LookFamily = 'haview' | 'envview' | 'weather';

export const LOOK_FAMILIES: { id: LookFamily; name: string; note?: string }[] = [
  { id: 'haview', name: 'haview looks' },
  { id: 'envview', name: 'EnvView looks' },
  { id: 'weather', name: 'Weather looks', note: 'made for Follow the weather, also usable on their own' },
];

export const LOOKS: LookDef[] = [
  { id: 'classic', name: 'Classic', bg: '#151312', card: '#201d1b', accent: '#f28c28', suggestBg: 'flat', family: 'haview' },
  { id: 'midnight', name: 'Midnight glass', bg: '#0c1220', card: '#1d2536', accent: '#7cc4ff', suggestBg: 'photo', family: 'haview' },
  { id: 'dusk', name: 'Warm dusk', bg: '#1a120d', card: '#33241c', accent: '#ffb36b', suggestBg: 'photo', family: 'haview' },
  { id: 'daylight', name: 'Daylight', bg: '#e6ebf1', card: '#ffffff', accent: '#1f7ae0', suggestBg: 'photo', family: 'haview' },
  { id: 'graphite', name: 'Graphite', bg: '#09090b', card: '#141416', accent: '#3b82f6', suggestBg: 'flat', family: 'haview' },
  // EnvView's own colours (Settings → Look → EnvView style)
  { id: 'envview', name: 'EnvView', bg: '#030712', card: '#1a2136', accent: '#8e97ff', suggestBg: 'flat', family: 'envview' },
  { id: 'envlight', name: 'EnvView light', bg: '#eef1f6', card: '#ffffff', accent: '#4f46e5', suggestBg: 'flat', family: 'envview' },
  // weather looks (also pickable by hand); "Follow the weather" switches between them
  { id: 'sunny', name: 'Sunny', bg: '#f6eddc', card: '#fffaf1', accent: '#e07b00', suggestBg: 'flat', family: 'weather' },
  { id: 'overcast', name: 'Overcast', bg: '#1d2127', card: '#2b3038', accent: '#aebdd0', suggestBg: 'flat', family: 'weather' },
  { id: 'rain', name: 'Rain', bg: '#0a1a21', card: '#14313c', accent: '#4cc6dc', suggestBg: 'flat', family: 'weather' },
  { id: 'storm', name: 'Storm', bg: '#110f17', card: '#221c2f', accent: '#b68cff', suggestBg: 'flat', family: 'weather' },
  { id: 'frost', name: 'Snow', bg: '#e9f1f8', card: '#ffffff', accent: '#2f86d2', suggestBg: 'flat', family: 'weather' },
  { id: 'fog', name: 'Fog', bg: '#24272b', card: '#33373c', accent: '#d2c8b8', suggestBg: 'flat', family: 'weather' },
  { id: 'cold', name: 'Cold', bg: '#0c1622', card: '#172739', accent: '#9fe4ff', suggestBg: 'flat', family: 'weather' },
  { id: 'heat', name: 'Heat', bg: '#1d0e09', card: '#341a11', accent: '#ff7a45', suggestBg: 'flat', family: 'weather' },
];

const LOOK_IDS = new Set<string>(LOOKS.map((l) => l.id));

export function isLookId(v: unknown): v is LookId {
  return typeof v === 'string' && LOOK_IDS.has(v);
}

/* ---------- looks that follow the weather ---------- */

/** what the weather is like, as far as the look goes */
export type WeatherMood =
  | 'sunny'
  | 'partly'
  | 'cloudy'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'night'
  | 'cold'
  | 'hot';

export const WEATHER_MOODS: { id: WeatherMood; label: string; hint: string }[] = [
  { id: 'sunny', label: '☀️ Sunny', hint: 'Clear, daytime' },
  { id: 'partly', label: '⛅ Partly cloudy', hint: 'Daytime' },
  { id: 'cloudy', label: '☁️ Cloudy', hint: 'Overcast or windy' },
  { id: 'rain', label: '🌧️ Rain', hint: 'Rain or pouring' },
  { id: 'storm', label: '⛈️ Storm', hint: 'Thunder, hail, exceptional' },
  { id: 'snow', label: '❄️ Snow', hint: 'Snow or sleet' },
  { id: 'fog', label: '🌫️ Fog', hint: '' },
  { id: 'night', label: '🌙 Clear night', hint: 'Clear or partly cloudy after sunset' },
  { id: 'cold', label: '🥶 Cold', hint: 'Dry weather below the cold temperature' },
  { id: 'hot', label: '🔥 Hot', hint: 'Sunny above the hot temperature' },
];

export const DEFAULT_WEATHER_LOOKS: Record<WeatherMood, LookId> = {
  sunny: 'sunny',
  partly: 'daylight',
  cloudy: 'overcast',
  rain: 'rain',
  storm: 'storm',
  snow: 'frost',
  fog: 'fog',
  night: 'midnight',
  cold: 'cold',
  hot: 'heat',
};

/**
 * Starting points for "Follow the weather" (Settings → Look → Colours): a
 * whole set of looks in one tap; any line can still be changed after.
 * An empty map = DEFAULT_WEATHER_LOOKS (the weather looks).
 */
export const WEATHER_PRESETS: {
  id: 'weather' | 'haview' | 'envview';
  name: string;
  hint: string;
  map: Partial<Record<WeatherMood, LookId>>;
}[] = [
  {
    id: 'weather',
    name: 'Weather looks',
    hint: 'A look of its own for every kind of weather (the default).',
    map: {},
  },
  {
    id: 'haview',
    name: 'haview looks',
    hint: 'Daylight on sunny and snowy days, Classic when grey, Midnight glass for rain, storms, cold and night, Warm dusk when hot.',
    map: {
      sunny: 'daylight',
      partly: 'daylight',
      cloudy: 'classic',
      rain: 'midnight',
      storm: 'midnight',
      snow: 'daylight',
      fog: 'classic',
      night: 'midnight',
      cold: 'midnight',
      hot: 'dusk',
    },
  },
  {
    id: 'envview',
    name: 'EnvView looks',
    hint: 'EnvView light in fair weather; EnvView (dark) at night and for rain, storms and cold.',
    map: {
      sunny: 'envlight',
      partly: 'envlight',
      cloudy: 'envlight',
      rain: 'envview',
      storm: 'envview',
      snow: 'envlight',
      fog: 'envlight',
      night: 'envview',
      cold: 'envview',
      hot: 'envlight',
    },
  },
];

/** which starting point a mapping is (null = changed by hand) */
export function weatherPresetOf(map: Partial<Record<WeatherMood, LookId>>): string | null {
  for (const p of WEATHER_PRESETS) {
    if (WEATHER_MOODS.every(({ id }) => (map[id] ?? DEFAULT_WEATHER_LOOKS[id]) === (p.map[id] ?? DEFAULT_WEATHER_LOOKS[id])))
      return p.id;
  }
  return null;
}

export interface WeatherLookSettings {
  on: boolean;
  /** '' = the profile's weather entity */
  entityId: string;
  /** a mood's look; unset = DEFAULT_WEATHER_LOOKS */
  map: Partial<Record<WeatherMood, LookId>>;
  /** in the weather entity's own unit (°F here) */
  coldBelow: number;
  hotAbove: number;
  /** animated rain, snow, sun, moon… behind the cards (works without on) */
  effects: boolean;
}

export const DEFAULT_WEATHER_LOOK: WeatherLookSettings = {
  on: false,
  entityId: '',
  map: {},
  coldBelow: 40,
  hotAbove: 90,
  effects: false,
};

export function normalizeWeatherLook(v: unknown): WeatherLookSettings {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  const map: Partial<Record<WeatherMood, LookId>> = {};
  const rm = r.map && typeof r.map === 'object' ? (r.map as Record<string, unknown>) : {};
  for (const { id } of WEATHER_MOODS) if (isLookId(rm[id])) map[id] = rm[id] as LookId;
  const n = (x: unknown, d: number) =>
    typeof x === 'number' && Number.isFinite(x) ? Math.min(Math.max(x, -60), 140) : d;
  return {
    on: r.on === true,
    entityId: typeof r.entityId === 'string' ? r.entityId : '',
    map,
    coldBelow: n(r.coldBelow, DEFAULT_WEATHER_LOOK.coldBelow),
    hotAbove: n(r.hotAbove, DEFAULT_WEATHER_LOOK.hotAbove),
    effects: r.effects === true,
  };
}

export function lookForMood(w: WeatherLookSettings, mood: WeatherMood): LookId {
  return w.map[mood] ?? DEFAULT_WEATHER_LOOKS[mood];
}

/**
 * The mood for a Home Assistant weather condition (weather.* state), the
 * temperature and whether the sun is down. Rain, storm, snow and fog always
 * win; after sunset clear or partly cloudy becomes night; dry weather below
 * the cold mark is cold, sunny above the hot mark is hot.
 */
export function moodOf(
  condition: string | undefined,
  temp: number | undefined,
  sunDown: boolean,
  w: Pick<WeatherLookSettings, 'coldBelow' | 'hotAbove'>,
): WeatherMood | null {
  let mood: WeatherMood | null;
  switch (condition) {
    case 'sunny':
      mood = 'sunny';
      break;
    case 'clear-night':
      mood = 'night';
      break;
    case 'partlycloudy':
      mood = 'partly';
      break;
    case 'cloudy':
    case 'windy':
    case 'windy-variant':
      mood = 'cloudy';
      break;
    case 'rainy':
    case 'pouring':
      mood = 'rain';
      break;
    case 'lightning':
    case 'lightning-rainy':
    case 'hail':
    case 'exceptional':
      mood = 'storm';
      break;
    case 'snowy':
    case 'snowy-rainy':
      mood = 'snow';
      break;
    case 'fog':
      mood = 'fog';
      break;
    default:
      mood = null;
  }
  if (!mood) return null;
  if (sunDown && (mood === 'sunny' || mood === 'partly')) mood = 'night';
  const t = typeof temp === 'number' && Number.isFinite(temp) ? temp : null;
  if (t != null) {
    const dry = mood === 'sunny' || mood === 'partly' || mood === 'cloudy' || mood === 'night';
    if (dry && t < w.coldBelow) return 'cold';
    if (mood === 'sunny' && t > w.hotAbove) return 'hot';
  }
  return mood;
}

/** the look "Follow the weather" picked right now (null = use the profile's look) */
export const weatherLook = signal<LookId | null>(null);
/** the mood behind it, for Settings */
export const weatherMood = signal<WeatherMood | null>(null);
/** Settings can preview a mood's look without waiting for the weather (not saved) */
export const previewMood = signal<WeatherMood | null>(null);

export const SUN_PHASES: { id: SunPhase; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'blue', label: 'Blue hour' },
  { id: 'night', label: 'Night' },
];

/** an uploaded photo: the sharp copy and the copy blurred at upload time */
export interface LookPhoto {
  src: string;
  blur: string;
}

export type LookPhotos = Partial<Record<SunPhase, LookPhoto>>;

const MEDIA_URL = /^\/config\/media\/[a-f0-9]{24}\.(jpg|webp|png)$/;

/** an uploaded file's URL (served by server/media.mjs) */
export const isMediaUrl = (v: unknown): v is string => typeof v === 'string' && MEDIA_URL.test(v);

export function normalizeLookPhotos(v: unknown): LookPhotos {
  const out: LookPhotos = {};
  if (!v || typeof v !== 'object') return out;
  for (const { id } of SUN_PHASES) {
    const p = (v as Record<string, unknown>)[id] as Partial<LookPhoto> | undefined;
    if (p && typeof p.src === 'string' && typeof p.blur === 'string' && MEDIA_URL.test(p.src) && MEDIA_URL.test(p.blur))
      out[id] = { src: p.src, blur: p.blur };
  }
  return out;
}

/**
 * Sun phase from HA's sun.sun elevation, using HA's own blue hour (sun between
 * -6 and -4 degrees): the same moments the "Morning/Evening blue hour"
 * automations fire for the outside lights (sun.blue_hour_started/ended).
 */
export function sunPhaseOf(elevation: number | undefined): SunPhase {
  if (typeof elevation !== 'number' || !Number.isFinite(elevation)) return 'day';
  if (elevation >= -4) return 'day';
  if (elevation >= -6) return 'blue';
  return 'night';
}

/** Settings → Background & weather can preview a phase without waiting for the sun
    (not saved; null = follow HA) */
export const previewPhase = signal<SunPhase | null>(null);
