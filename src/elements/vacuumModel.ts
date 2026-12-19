import type { HassEntity } from '../lib/types';
import type { AreaEntry, EntityEntry } from '../lib/ha/registries';
import { complaintOf, type VacuumHelp } from '../lib/ha/vacuumHelp';

/**
 * Robot vacuum model: what a vacuum is doing right now, what it can be told to
 * do, and the sensors on the same HA device (battery, bin, water tanks, clean
 * counts). Works for any HA vacuum entity; written against what the Roomba and
 * Shark IQ integrations provide. Anything a vacuum doesn't report is left out.
 */

export type Doing =
  | 'cleaning'
  | 'returning'
  | 'paused'
  | 'charging'
  | 'docked'
  | 'idle'
  | 'error'
  | 'offline';

/** `help` = it needs a hand (vacuumHelp.ts): a stuck Shark still says it is cleaning */
export function doingOf(
  e: HassEntity | undefined,
  charging = false,
  help: VacuumHelp | null = null,
): Doing {
  if (help) return 'error';
  switch (e?.state) {
    case 'cleaning':
    case 'on':
      return 'cleaning';
    case 'returning':
      return 'returning';
    case 'paused':
      return 'paused';
    case 'docked':
      return charging ? 'charging' : 'docked';
    case 'error':
      return 'error';
    case 'idle':
    case 'off':
      return 'idle';
    default:
      return 'offline';
  }
}

export const DOING_LABEL: Record<Doing, string> = {
  cleaning: 'Cleaning',
  returning: 'Going home',
  paused: 'Paused',
  charging: 'Charging',
  docked: 'Docked',
  idle: 'Stopped',
  error: 'Needs help',
  offline: 'Offline',
};

export const DOING_ICON: Record<Doing, string[]> = {
  cleaning: ['mdi:robot-vacuum'],
  returning: ['mdi:home-import-outline', 'mdi:robot-vacuum'],
  paused: ['mdi:pause'],
  charging: ['mdi:battery-charging', 'mdi:battery'],
  docked: ['mdi:home-outline', 'mdi:home'],
  idle: ['mdi:stop'],
  error: ['mdi:alert'],
  offline: ['mdi:lan-disconnect'],
};

/* ---------- what it can be told to do ---------- */

/** homeassistant/components/vacuum/const.py VacuumEntityFeature */
export const FEATURE = {
  pause: 4,
  stop: 8,
  home: 16,
  fanSpeed: 32,
  locate: 512,
  start: 8192,
  cleanArea: 16384,
} as const;

export function can(e: HassEntity, f: keyof typeof FEATURE): boolean {
  const s = e.attributes.supported_features;
  return typeof s === 'number' && (s & FEATURE[f]) !== 0;
}

export type Command = 'start' | 'pause' | 'stop' | 'home' | 'locate';

export interface CommandInfo {
  cmd: Command;
  label: string;
  /** shown on the button until the vacuum reports the change */
  busy: string;
  icon: string[];
  service: string;
  /** the states that mean it worked (none for locate: it only beeps) */
  done: Doing[];
}

const START: CommandInfo = {
  cmd: 'start',
  label: 'Start',
  busy: 'Starting…',
  icon: ['mdi:play'],
  service: 'start',
  done: ['cleaning'],
};
const PAUSE: CommandInfo = {
  cmd: 'pause',
  label: 'Pause',
  busy: 'Pausing…',
  icon: ['mdi:pause'],
  service: 'pause',
  done: ['paused', 'idle', 'docked', 'charging'],
};
const STOP: CommandInfo = {
  cmd: 'stop',
  label: 'Stop',
  busy: 'Stopping…',
  icon: ['mdi:stop'],
  service: 'stop',
  done: ['idle', 'paused', 'docked', 'charging'],
};
const HOME: CommandInfo = {
  cmd: 'home',
  label: 'Send home',
  busy: 'Sending…',
  icon: ['mdi:home-import-outline', 'mdi:home'],
  service: 'return_to_base',
  done: ['returning', 'docked', 'charging'],
};
export const LOCATE: CommandInfo = {
  cmd: 'locate',
  label: 'Find it',
  busy: 'Beeping…',
  icon: ['mdi:bullhorn-outline', 'mdi:bullhorn'],
  service: 'locate',
  done: [],
};

/** the buttons that make sense right now, most useful first */
export function commandsFor(e: HassEntity, doing: Doing): CommandInfo[] {
  const list: CommandInfo[] = [];
  switch (doing) {
    case 'offline':
      return [];
    case 'cleaning':
      if (can(e, 'pause')) list.push(PAUSE);
      else if (can(e, 'stop')) list.push(STOP);
      if (can(e, 'home')) list.push(HOME);
      return list;
    case 'returning':
      if (can(e, 'pause')) list.push(PAUSE);
      else if (can(e, 'stop')) list.push(STOP);
      return list;
    case 'docked':
    case 'charging':
      if (can(e, 'start')) list.push(START);
      return list;
    default:
      if (can(e, 'start')) list.push(doing === 'paused' ? { ...START, label: 'Resume' } : START);
      if (can(e, 'home')) list.push(HOME);
      return list;
  }
}

/* ---------- the sensors that belong to it ---------- */

export interface VacuumParts {
  deviceId: string | null;
  platform?: string;
  battery?: string;
  charging?: string;
  /** bin full, water tanks, … : on = something to do */
  needs: { id: string; label: string }[];
  mopPlate?: string;
  /** the integration's own "last clean" moment, when it has one */
  lastClean?: string;
  stats: { id: string; label: string }[];
  /** HA areas mapped to this vacuum's rooms (entity settings → "Vacuum areas") */
  areaIds: string[];
}

const NEEDS: [RegExp, string][] = [
  [/dock_dirty_tank_full|dirty_tank_full/, 'Dock: empty the dirty water'],
  [/dock_clean_tank_empty|clean_tank_empty/, 'Dock: fill the clean water'],
  [/water_tank_empty/, 'Water tank empty'],
  [/bin_full/, 'Bin full'],
  [/replace_battery/, 'Battery needs replacing'],
];

const STATS: [RegExp, string][] = [
  [/total_missions/, 'Cleans in total'],
  [/successful_missions/, 'Finished'],
  [/failed_missions/, 'Failed'],
  [/total_cleaning_time|total_runtime/, 'Time in total'],
  [/total_cleaned_area/, 'Area in total'],
  [/average_mission_time/, 'Average clean'],
  [/battery_cycles/, 'Battery cycles'],
];

export function partsOf(
  vacuumId: string,
  entries: EntityEntry[],
  stateOf: (id: string) => HassEntity | undefined,
): VacuumParts {
  const own = entries.find((en) => en.entity_id === vacuumId);
  const deviceId = own?.device_id ?? null;
  const out: VacuumParts = {
    deviceId,
    platform: own?.platform,
    needs: [],
    stats: [],
    areaIds: mappedAreas(own),
  };
  if (!deviceId) return out;
  const stats = new Map<number, { id: string; label: string }>();
  for (const en of entries) {
    if (en.device_id !== deviceId || en.disabled_by || en.hidden_by) continue;
    const id = en.entity_id;
    const domain = id.slice(0, id.indexOf('.'));
    if (domain !== 'sensor' && domain !== 'binary_sensor') continue;
    const dc = stateOf(id)?.attributes.device_class;
    const key = `${en.translation_key ?? ''} ${id}`;
    if (domain === 'binary_sensor') {
      if (dc === 'battery_charging') out.charging ??= id;
      else if (/mop_plate/.test(key)) out.mopPlate ??= id;
      else {
        const need = NEEDS.find(([re]) => re.test(key));
        if (need) out.needs.push({ id, label: need[1] });
      }
      continue;
    }
    if (dc === 'battery') out.battery ??= id;
    else if (dc === 'timestamp' && /last_(mission|clean)/.test(key)) out.lastClean ??= id;
    else {
      const i = STATS.findIndex(([re]) => re.test(key));
      if (i >= 0 && !stats.has(i)) stats.set(i, { id, label: STATS[i][1] });
    }
  }
  out.stats = [...stats.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => s);
  return out;
}

function mappedAreas(en: EntityEntry | undefined): string[] {
  const map = (en?.options?.vacuum as { area_mapping?: unknown } | undefined)?.area_mapping;
  if (!map || typeof map !== 'object') return [];
  return Object.entries(map as Record<string, unknown>)
    .filter(([, segs]) => Array.isArray(segs) && segs.length > 0)
    .map(([area]) => area);
}

/* ---------- rooms ---------- */

export interface Rooms {
  list: { id: string; name: string }[];
  /** HA areas (vacuum.clean_area) or the robot's own room names (sharkiq.clean_room) */
  how: 'area' | 'shark';
}

/** the rooms it can be sent to, or null when it can't clean by room */
export function roomsOf(e: HassEntity, parts: VacuumParts, areas: AreaEntry[]): Rooms | null {
  if (can(e, 'cleanArea') && parts.areaIds.length) {
    const list = areas
      .filter((a) => parts.areaIds.includes(a.area_id))
      .map((a) => ({ id: a.area_id, name: a.name }));
    if (list.length) return { list, how: 'area' };
  }
  const own = e.attributes.rooms;
  if (parts.platform === 'sharkiq' && Array.isArray(own)) {
    const list = own
      .filter((r): r is string => typeof r === 'string' && r !== '')
      .map((r) => ({ id: r, name: r }));
    if (list.length) return { list, how: 'shark' };
  }
  return null;
}

/* ---------- readings ---------- */

export function batteryOf(e: HassEntity, sensor: HassEntity | undefined): number | null {
  for (const v of [sensor?.state, e.attributes.battery_level]) {
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  }
  return null;
}

/**
 * What is wrong, in the vacuum's own words. Shark keeps its last error around
 * long after it was solved, so without a need for help only a problem the
 * vacuum reports right now (`error`, Roomba) counts.
 */
export function problemOf(e: HassEntity, help: VacuumHelp | null): string | null {
  if (help) return help.problem;
  if (e.state === 'unavailable' || e.state === 'unknown') return null;
  return complaintOf({ error: e.attributes.error });
}

/* ---------- the cleans of the last week ---------- */

export interface StateItem {
  t: number;
  s: string;
}

export interface Clean {
  start: number;
  end: number;
  /** time spent cleaning (a pause or the way home doesn't count) */
  ms: number;
}

/** states inside one clean: it stays the same clean through a pause and the way home */
const DURING = new Set(['cleaning', 'on', 'paused', 'returning', 'error']);
/** a clean shorter than this was a false start or a nudge */
const MIN_CLEAN_MS = 60_000;

export function cleansOf(items: StateItem[], now = Date.now()): Clean[] {
  const out: Clean[] = [];
  let cur: Clean | null = null;
  for (let i = 0; i < items.length; i++) {
    const { t, s } = items[i];
    const end = Math.min(items[i + 1]?.t ?? now, now);
    const cleaning = s === 'cleaning' || s === 'on';
    if (cleaning) {
      cur ??= { start: t, end: t, ms: 0 };
      cur.ms += Math.max(0, end - t);
      cur.end = end;
    } else if (cur && !DURING.has(s)) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.filter((c) => c.ms >= MIN_CLEAN_MS);
}

export interface Day {
  /** local midnight */
  at: number;
  ms: number;
  cleans: number;
}

/** minutes cleaned on each of the last `n` days, oldest first; a clean counts
    on the day it started */
export function daysOf(cleans: Clean[], midnights: number[]): Day[] {
  return midnights.map((at, i) => {
    const next = midnights[i + 1] ?? Infinity;
    const list = cleans.filter((c) => c.start >= at && c.start < next);
    return { at, ms: list.reduce((t, c) => t + c.ms, 0), cleans: list.length };
  });
}
