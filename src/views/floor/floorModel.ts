import type { FloorOptions } from '../../lib/settings';
import type { HassEntity } from '../../lib/types';
import { isLightSwitch } from '../../lib/lightish';
import { labelsOf } from '../../lib/ha/registryFlags';
import type { AreaInfo, FloorContents } from '../../lib/ha/floors';

/** Entity domains shown as cards on a floor page unless changed per floor. */
export const CARD_DOMAINS = [
  'light',
  'switch',
  'fan',
  'cover',
  'climate',
  'lock',
  'media_player',
  'vacuum',
  'input_boolean',
];

/** All domains offered in the floor options, with labels. */
export const DOMAIN_LABELS: Record<string, string> = {
  light: 'Lights',
  switch: 'Switches & plugs',
  fan: 'Fans',
  cover: 'Covers & garage doors',
  climate: 'Thermostats',
  lock: 'Locks',
  media_player: 'Media players',
  vacuum: 'Vacuums',
  input_boolean: 'Helpers (toggles)',
  scene: 'Scenes',
  script: 'Scripts',
  sensor: 'Sensors',
  binary_sensor: 'Binary sensors',
};

const PRIORITY: Record<string, number> = {
  light: 0,
  cover: 1,
  climate: 2,
  fan: 3,
  lock: 4,
  switch: 5,
  input_boolean: 5,
  media_player: 6,
  vacuum: 7,
  scene: 8,
  script: 8,
  sensor: 9,
  binary_sensor: 9,
};

export const DEFAULT_MAX_CARDS = 6;

/** Server gear areas are hidden until shown in the floor options. */
const INFRA_AREA = /unraid|server|rack|home ?assistant|network/i;

export const domainOf = (id: string) => id.split('.')[0];

/** Not disabled, hidden or a config/diagnostic entity in HA. */
export function usable(id: string, c: FloorContents): boolean {
  const r = c.reg[id];
  if (r === undefined || r === null) return true; // not in the registry (YAML) — keep
  return !r.disabled_by && !r.hidden_by && !r.entity_category;
}

export function hiddenAreas(opts: FloorOptions, areas: AreaInfo[]): Set<string> {
  return new Set(
    opts.hiddenAreas ?? areas.filter((a) => INFRA_AREA.test(a.name)).map((a) => a.area_id),
  );
}

export function orderedAreas(opts: FloorOptions, areas: AreaInfo[]): AreaInfo[] {
  const order = opts.areaOrder ?? [];
  const rank = (a: AreaInfo) => {
    const i = order.indexOf(a.area_id);
    return i < 0 ? order.length + areas.indexOf(a) : i;
  };
  return [...areas].sort((a, b) => rank(a) - rank(b));
}

export const byPriority = (a: string, b: string) =>
  (PRIORITY[domainOf(a)] ?? 10) - (PRIORITY[domainOf(b)] ?? 10) || a.localeCompare(b);

const MAIN_DOMAINS = new Set([
  'light',
  'fan',
  'cover',
  'climate',
  'lock',
  'media_player',
  'vacuum',
]);

/**
 * A switch on a device that already has a main control — e.g. an Echo's
 * "Do not disturb", "Repeat" and "Shuffle" next to its media player. These
 * stay in the area popup but don't fill the panel unless ticked.
 */
export function secondary(id: string, c: FloorContents): boolean {
  const d = domainOf(id);
  if (d !== 'switch' && d !== 'input_boolean') return false;
  const did = c.deviceOf[id];
  const sibs = did ? (c.devices[did]?.[1] ?? []) : [];
  return sibs.some((s) => s !== id && MAIN_DOMAINS.has(domainOf(s)) && usable(s, c));
}

/** Is this entity shown as a card on the floor page? */
export function shownOnFloor(id: string, opts: FloorOptions, c: FloorContents): boolean {
  if (opts.pinnedEntities?.includes(id)) return true;
  if (opts.hiddenEntities?.includes(id)) return false;
  if (!usable(id, c) || secondary(id, c)) return false;
  return (opts.domains ?? CARD_DOMAINS).includes(domainOf(id));
}

/**
 * The cards for one area panel: pinned first, then by type, capped at
 * maxCards. `isDead` drops unavailable entities (dead devices) unless pinned.
 */
export function areaCards(
  areaId: string,
  opts: FloorOptions,
  c: FloorContents,
  isDead: (id: string) => boolean,
): { cards: string[]; more: number } {
  const pinned = opts.pinnedEntities ?? [];
  const ids = (c.areas[areaId] ?? []).filter(
    (id) => shownOnFloor(id, opts, c) && (pinned.includes(id) || !isDead(id)),
  );
  ids.sort((a, b) => {
    const pa = pinned.includes(a) ? 0 : 1;
    const pb = pinned.includes(b) ? 0 : 1;
    return pa - pb || byPriority(a, b);
  });
  const max = opts.maxCards ?? DEFAULT_MAX_CARDS;
  if (max <= 0 || ids.length <= max) return { cards: ids, more: 0 };
  return { cards: ids.slice(0, max), more: ids.length - max };
}

/** Area popup: every usable entity, grouped by device (devices by name). */
export function areaGroups(
  areaId: string,
  c: FloorContents,
  showAll: boolean,
): { name: string; ids: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const id of c.areas[areaId] ?? []) {
    if (!showAll && !usable(id, c)) continue;
    const did = c.deviceOf[id] ?? '';
    const list = groups.get(did) ?? [];
    list.push(id);
    groups.set(did, list);
  }
  const out = [...groups].map(([did, ids]) => ({
    name: did ? (c.devices[did]?.[0] ?? 'Device') : 'Not part of a device',
    ids: ids.sort(byPriority),
    did,
  }));
  out.sort((a, b) => (a.did ? 0 : 1) - (b.did ? 0 : 1) || a.name.localeCompare(b.name));
  return out;
}

/** Icon names for an area: HA's own icon, else a guess from the name. */
export function areaIconNames(a: AreaInfo): string[] {
  const n = a.name.toLowerCase();
  const guess: [RegExp, string][] = [
    [/kitchen/, 'mdi:silverware-fork-knife'],
    [/bath/, 'mdi:shower'],
    [/living|lounge|family/, 'mdi:sofa'],
    [/dining/, 'mdi:silverware-variant'],
    [/bed|room$/, 'mdi:bed'],
    [/office|study/, 'mdi:desk'],
    [/garage/, 'mdi:garage'],
    [/outside|garden|yard|patio/, 'mdi:tree'],
    [/cinema|theat|tv/, 'mdi:theater'],
    [/laundry/, 'mdi:washing-machine'],
    [/workshop|tool/, 'mdi:tools'],
    [/foyer|entry|hall/, 'mdi:door'],
    [/passage|open space|landing|stair/, 'mdi:floor-plan'],
    [/server|rack|unraid/, 'mdi:server'],
    [/home ?assistant/, 'mdi:home-assistant'],
    [/basement/, 'mdi:home-floor-b'],
  ];
  const names: string[] = [];
  if (a.icon) names.push(a.icon);
  for (const [re, icon] of guess) if (re.test(n)) names.push(icon);
  names.push('mdi:floor-plan', 'mdi:home');
  return names;
}

export interface AreaChip {
  text: string;
  icon: string;
  tone?: 'warm' | 'warn' | 'motion';
}

export interface AreaSummary {
  /** temperature · humidity, for the room card's summary line */
  climate: string[];
  /** lights on, motion, open, locks, playing */
  chips: AreaChip[];
  lightsOn: number;
  /** 'live': a sensor or camera sees movement now; 'recent': it stopped
      less than the hold time ago; null: nothing */
  motion: 'live' | 'recent' | null;
}

/** How long a room keeps showing motion after the sensor clears (seconds). */
export const DEFAULT_MOTION_HOLD = 60;
export const MOTION_HOLD_CHOICES = [0, 30, 60, 120, 300];

/** UniFi Protect smart detections: on while the camera sees one. They have
    no device class in HA, so they are found by their entity id. */
const SMART_DETECT = /_(person|vehicle|animal)_detected$/;
const MOTION_DC = new Set(['motion', 'occupancy', 'presence']);
const STUCK_MS = 60 * 60 * 1000;

type Who = 'person' | 'vehicle' | 'animal' | 'motion';
const WHO_CHIP: Record<Who, [string, string]> = {
  person: ['Person', 'mdi:walk'],
  vehicle: ['Vehicle', 'mdi:car'],
  animal: ['Animal', 'mdi:paw'],
  motion: ['Motion', 'mdi:motion-sensor'],
};
const WHO_RANK: Who[] = ['person', 'vehicle', 'animal', 'motion'];

interface SummaryState {
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
}

/** What is going on in an area, from the states of its entities. */
export function areaSummary(
  ids: string[],
  c: FloorContents,
  state: (id: string) => SummaryState | undefined,
  /** keep showing motion this long after it clears (seconds) */
  holdSec = DEFAULT_MOTION_HOLD,
  now = Date.now(),
): AreaSummary {
  let lightsOn = 0;
  let temp: string | null = null;
  let hum: string | null = null;
  let live: Who | null = null;
  let recent: Who | null = null;
  const pick = (a: Who | null, b: Who) =>
    a === null || WHO_RANK.indexOf(b) < WHO_RANK.indexOf(a) ? b : a;
  let open = 0;
  let locks = 0;
  let unlocked = 0;
  let playing = 0;
  for (const id of ids) {
    const d = domainOf(id);
    if (
      !['light', 'switch', 'sensor', 'binary_sensor', 'lock', 'media_player', 'cover'].includes(d)
    )
      continue;
    if (!usable(id, c)) continue;
    const e = state(id);
    if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
    const dc = e.attributes.device_class;
    if (d === 'switch') {
      // a wall switch or lamp plug named "… light" / "… lamp" is a light
      if (
        e.state === 'on' &&
        isLightSwitch(
          { entity_id: id, ...e } as HassEntity,
          labelsOf(id, c.deviceOf[id] ?? c.reg[id]?.device_id),
        )
      )
        lightsOn++;
    } else if (d === 'light' && e.state === 'on') lightsOn++;
    else if (d === 'sensor' && dc === 'temperature' && temp === null) {
      const n = Number(e.state);
      if (Number.isFinite(n)) temp = `${Math.round(n)}°`;
    } else if (d === 'sensor' && dc === 'humidity' && hum === null) {
      const n = Number(e.state);
      if (Number.isFinite(n)) hum = `${Math.round(n)}% RH`;
    } else if (
      d === 'binary_sensor' &&
      ((typeof dc === 'string' && MOTION_DC.has(dc)) || SMART_DETECT.test(id))
    ) {
      const who = (SMART_DETECT.exec(id)?.[1] as Who | undefined) ?? 'motion';
      const since = e.last_changed ? now - Date.parse(e.last_changed) : 0;
      // a plain motion sensor "on" for over an hour is stuck (dead battery,
      // lost power), not someone moving; occupancy/presence may stay on
      if (e.state === 'on') {
        if (!(dc === 'motion' && since > STUCK_MS)) live = pick(live, who);
      } else if (holdSec > 0 && e.last_changed) {
        if (since >= 0 && since < holdSec * 1000) recent = pick(recent, who);
      }
    } else if (d === 'binary_sensor' && e.state === 'on') {
      if (dc === 'door' || dc === 'window' || dc === 'garage_door' || dc === 'opening') open++;
    } else if (d === 'cover' && (dc === 'garage' || dc === 'door') && e.state === 'open') open++;
    else if (d === 'lock') {
      locks++;
      if (e.state !== 'locked') unlocked++;
    } else if (d === 'media_player' && e.state === 'playing') playing++;
  }
  const chips: AreaChip[] = [];
  if (lightsOn)
    chips.push({
      text: `${lightsOn} light${lightsOn > 1 ? 's' : ''} on`,
      icon: 'mdi:lightbulb-on',
      tone: 'warm',
    });
  const who = live ?? recent;
  if (who) chips.push({ text: WHO_CHIP[who][0], icon: WHO_CHIP[who][1], tone: 'motion' });
  if (open) chips.push({ text: `${open} open`, icon: 'mdi:door-open', tone: 'warn' });
  if (locks)
    chips.push(
      unlocked
        ? { text: 'Unlocked', icon: 'mdi:lock-open-variant', tone: 'warn' }
        : { text: 'Locked', icon: 'mdi:lock' },
    );
  if (playing) chips.push({ text: 'Playing', icon: 'mdi:play' });
  const climate = [temp, hum].filter((x): x is string => !!x);
  return { climate, chips, lightsOn, motion: live ? 'live' : recent ? 'recent' : null };
}
