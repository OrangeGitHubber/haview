import type { HassEntity } from '../lib/types';
import { fmtDate, fmtTime } from '../lib/datetime';
import { displayName, nicknameOf } from '../lib/names';
import { minuteTick } from '../lib/clock';

/**
 * What an entity card says on a room page (options.room): a short name, a big
 * reading for numbers, words for everything else, and a colour per kind of
 * sensor. Cards on normal pages don't use any of this.
 */

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The card's name without what its heading already says: in the group "Emma's
 * Bathroom Temp_Hum sensor", "Emma's Bathroom Temp_Hum sensor Humidity" reads
 * "Humidity". Only the display is shortened; nicknames are left alone.
 */
export function roomName(entity: HassEntity, headings: string[]): string {
  const full = displayName(entity, entity.entity_id);
  if (nicknameOf(entity.entity_id) !== undefined) return full;
  let name = full;
  for (const h of headings) {
    if (!h) continue;
    const rest = name.replace(new RegExp(`^${escape(h)}(?=[\\s:–-])[\\s:–-]*`, 'i'), '');
    if (rest) name = rest;
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** sensor classes that get a history line, and the least range it spans
    (so a 0.3° wobble doesn't look like a heat wave) */
const GRAPHED: Record<string, number> = {
  temperature: 3,
  humidity: 8,
  moisture: 8,
  power: 5,
  current: 0.2,
  voltage: 4,
  illuminance: 10,
  pressure: 0.2,
  atmospheric_pressure: 0.2,
  carbon_dioxide: 100,
  pm25: 5,
  battery: 10,
};

/** the least range of this entity's history line, or null when it has none */
export function historySpan(entity: HassEntity): number | null {
  if (!entity.entity_id.startsWith('sensor.')) return null;
  const dc = entity.attributes.device_class;
  if (typeof dc !== 'string' || !(dc in GRAPHED)) return null;
  return Number.isFinite(Number(entity.state)) || entity.state === 'unknown' ? GRAPHED[dc] : null;
}

/** a colour for the kind of sensor (undefined = the look's accent) */
export function kindColor(entity: HassEntity): string | undefined {
  if (!entity.entity_id.startsWith('sensor.')) return undefined;
  switch (entity.attributes.device_class) {
    case 'temperature':
      return 'var(--tone-heat)';
    case 'humidity':
    case 'moisture':
    case 'precipitation':
    case 'precipitation_intensity':
      return 'var(--tone-cool)';
    case 'power':
    case 'energy':
    case 'current':
    case 'voltage':
    case 'illuminance':
      return 'var(--tone-motion)';
    case 'battery':
      return Number(entity.state) <= 20 ? 'var(--red)' : 'var(--green)';
    default:
      return undefined;
  }
}

/** 70.34 → 70.3, 54.0 → 54, 0.04 → 0.04, 12345.6 → 12,346 */
export function shortNumber(v: number): string {
  const a = Math.abs(v);
  return v.toLocaleString('en-US', {
    maximumFractionDigits: a >= 100 ? 0 : a >= 1 || a === 0 ? 1 : 2,
  });
}

/** the big number of a sensor card, or null when its state isn't a number */
export function reading(entity: HassEntity): { value: string; unit: string } | null {
  const domain = entity.entity_id.split('.')[0];
  if (domain === 'climate') {
    const cur = entity.attributes.current_temperature;
    return typeof cur === 'number' ? { value: `${shortNumber(cur)}°`, unit: '' } : null;
  }
  if (domain !== 'sensor' && domain !== 'number' && domain !== 'counter') return null;
  const n = Number(entity.state);
  if (!entity.state.trim() || !Number.isFinite(n)) return null;
  const unit = entity.attributes.unit_of_measurement;
  // °F and °C read as a plain 73.1°
  if (typeof unit === 'string' && unit.startsWith('°'))
    return { value: `${shortNumber(n)}°`, unit: '' };
  return { value: shortNumber(n), unit: typeof unit === 'string' ? unit : '' };
}

/** "5 min ago", "in 2 h", "Mon 7:10 AM", "Oct 14, 2025" */
export function relativeTime(t: number, now = Date.now()): string {
  const min = Math.round(Math.abs(now - t) / 60_000);
  const say = (s: string) => (t > now ? `in ${s}` : `${s} ago`);
  if (min < 1) return 'Just now';
  if (min < 60) return say(`${min} min`);
  if (min < 24 * 60) return say(`${Math.round(min / 60)} h`);
  const d = new Date(t);
  if (min < 6 * 24 * 60)
    return `${fmtDate(d, { weekday: 'short' })} ${fmtTime(d, { hour: 'numeric', minute: '2-digit' })}`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return fmtDate(d, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}

const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/;

/** states that are a moment (events, last seen, next alarm) in words */
export function momentText(entity: HassEntity): string | null {
  if (!ISO.test(entity.state)) return null;
  const t = Date.parse(entity.state);
  // read the tick so a card that just sits there keeps its "5 min ago" right
  void minuteTick.value;
  return Number.isFinite(t) ? relativeTime(t) : null;
}

/** icons for things Home Assistant gives none, from what their name says */
const NAMED_ICONS: [RegExp, string][] = [
  [/moisture|leak|water|flood/i, 'mdi:water-alert-outline'],
  [/underheat|freez|frost|cold/i, 'mdi:snowflake'],
  [/overheat|\bheat/i, 'mdi:thermometer-alert'],
  [/child lock/i, 'mdi:lock-outline'],
  [/is dark|dark/i, 'mdi:weather-night'],
  [/motion/i, 'mdi:motion-sensor'],
  [/door|window/i, 'mdi:door'],
  [/button/i, 'mdi:gesture-tap-button'],
  [/timer/i, 'mdi:timer-outline'],
  [/battery/i, 'mdi:battery'],
  [/power/i, 'mdi:flash'],
  [/bin\b/i, 'mdi:delete-outline'],
];

export function namedIcon(entity: HassEntity): string[] {
  const domain = entity.entity_id.split('.')[0];
  if (domain === 'timer') return ['mdi:timer-outline'];
  if (!['binary_sensor', 'event', 'sensor'].includes(domain)) return [];
  const name = displayName(entity, entity.entity_id);
  // the last match in the name wins: "Kitchen Door Sensor Battery" is a battery
  let best: { at: number; icon: string } | null = null;
  for (const [re, icon] of NAMED_ICONS) {
    const at = name.search(re);
    if (at >= 0 && (!best || at > best.at)) best = { at, icon };
  }
  return best ? [best.icon] : [];
}
