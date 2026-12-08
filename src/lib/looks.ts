import { signal } from '@preact/signals';
/**
 * Look presets (the colours live in theme.css under [data-look]) and the
 * per-sun-phase background photos. Classic is the original orange look and
 * the default; the others are the glass looks from the look-refresh mock-up.
 */

export type LookId = 'classic' | 'midnight' | 'dusk' | 'daylight';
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
}

export const LOOKS: LookDef[] = [
  { id: 'classic', name: 'Classic', bg: '#151312', card: '#201d1b', accent: '#f28c28', suggestBg: 'flat' },
  { id: 'midnight', name: 'Midnight glass', bg: '#0c1220', card: '#1d2536', accent: '#7cc4ff', suggestBg: 'photo' },
  { id: 'dusk', name: 'Warm dusk', bg: '#1a120d', card: '#33241c', accent: '#ffb36b', suggestBg: 'photo' },
  { id: 'daylight', name: 'Daylight', bg: '#e6ebf1', card: '#ffffff', accent: '#1f7ae0', suggestBg: 'photo' },
];

export function isLookId(v: unknown): v is LookId {
  return v === 'classic' || v === 'midnight' || v === 'dusk' || v === 'daylight';
}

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

/** Settings → Appearance can preview a phase without waiting for the sun
    (not saved; null = follow HA) */
export const previewPhase = signal<SunPhase | null>(null);
