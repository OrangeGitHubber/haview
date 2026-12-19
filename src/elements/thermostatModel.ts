import type { HassEntity } from '../lib/types';
import type { DeviceEntry, EntityEntry } from '../lib/ha/registries';

/**
 * Thermostat widget model: what a climate entity is doing right now, its
 * set point(s), and the sensors that belong to it. Works for any HA climate
 * entity (ecobee over HomeKit, Honeywell, …); ecobee remote sensors are found
 * through HA's device links (a remote sensor's device is "via" its thermostat).
 */

/** what the equipment is doing, from hvac_action (fan_action as a fallback) */
export type Action = 'heat' | 'cool' | 'fan' | 'dry' | 'idle' | 'off' | 'unknown';

export function actionOf(e: HassEntity | undefined): Action {
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return 'unknown';
  const fanRunning = e.attributes.fan_action === 'running';
  switch (String(e.attributes.hvac_action ?? '')) {
    case 'heating':
    case 'preheating':
    case 'defrosting':
      return 'heat';
    case 'cooling':
      return 'cool';
    case 'drying':
      return 'dry';
    case 'fan':
      return 'fan';
    case 'off':
      return fanRunning ? 'fan' : 'off';
    case 'idle':
      return fanRunning ? 'fan' : 'idle';
  }
  if (fanRunning) return 'fan';
  return e.state === 'off' ? 'off' : 'idle';
}

export const ACTION_LABEL: Record<Action, string> = {
  heat: 'Heating',
  cool: 'Cooling',
  fan: 'Fan only',
  dry: 'Drying',
  idle: 'Idle',
  off: 'Off',
  unknown: 'Offline',
};

export const ACTION_ICON: Record<Action, string> = {
  heat: 'mdi:fire',
  cool: 'mdi:snowflake',
  fan: 'mdi:fan',
  dry: 'mdi:water-percent',
  idle: 'mdi:thermostat',
  off: 'mdi:power',
  unknown: 'mdi:lan-disconnect',
};

const MODE_LABEL: Record<string, string> = {
  heat: 'Heat',
  cool: 'Cool',
  heat_cool: 'Auto',
  auto: 'Schedule',
  dry: 'Dry',
  fan_only: 'Fan',
  off: 'Off',
};

export function modeLabel(mode: string): string {
  return MODE_LABEL[mode] ?? cap(mode.replace(/_/g, ' '));
}

export function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export interface Targets {
  /** one set point (heat or cool mode) */
  single: number | null;
  /** heat-to and cool-to in auto (heat_cool) mode */
  low: number | null;
  high: number | null;
}

export function targetsOf(e: HassEntity): Targets {
  const a = e.attributes;
  return {
    single: num(a.temperature),
    low: num(a.target_temp_low),
    high: num(a.target_temp_high),
  };
}

export function currentOf(e: HassEntity): number | null {
  return num(e.attributes.current_temperature);
}

export function humidityOf(e: HassEntity): number | null {
  return num(e.attributes.current_humidity);
}

/** °F thermostats step by 1, °C by 0.5, unless HA says otherwise */
export function stepOf(e: HassEntity): number {
  const s = num(e.attributes.target_temp_step);
  if (s) return s;
  return String(e.attributes.temperature_unit ?? '').includes('C') ? 0.5 : 1;
}

/** "67°", "67.5°" */
export function deg(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${Math.round(v * 10) / 10}°`;
}

/** the set point text for the face: "67°" or "67–74°" (auto) */
export function targetText(e: HassEntity): string | null {
  if (e.state === 'off') return null;
  const t = targetsOf(e);
  if (t.low !== null && t.high !== null) return `${deg(t.low).slice(0, -1)}–${deg(t.high)}`;
  if (t.single !== null) return deg(t.single);
  return null;
}

/* ---------- sensors that belong to a thermostat ---------- */

/** one place the thermostat measures: the thermostat itself or a remote sensor */
export interface SensorSpot {
  deviceId: string;
  name: string;
  /** the thermostat's own sensor (not a remote one) */
  own: boolean;
  temp?: string;
  humidity?: string;
  occupancy?: string;
  motion?: string;
  battery?: string;
}

export interface ThermostatParts {
  deviceId: string | null;
  /** own sensor first, then remote sensors by name; empty when there are no remotes */
  spots: SensorSpot[];
  outdoorTemp?: string;
  outdoorHumidity?: string;
  /** ecobee comfort setting (select with home/away/sleep) */
  comfortSelect?: string;
  /** ecobee "Clear hold" button (HomeKit): pressing it ends a hold, back to the schedule */
  clearHold?: string;
}

const isOutdoor = (en: EntityEntry, st: HassEntity | undefined) =>
  /outdoor|outside/i.test(
    `${en.entity_id} ${en.original_name ?? ''} ${en.name ?? ''} ${st?.attributes.friendly_name ?? ''}`,
  );

/**
 * Sorts the thermostat device's entities and its remote sensors' entities into
 * spots. `stateOf` reads (and subscribes to) the live state of an entity: the
 * device class is only in the state, not in the entity registry list.
 */
export function partsOf(
  climateId: string,
  devices: DeviceEntry[],
  entries: EntityEntry[],
  stateOf: (id: string) => HassEntity | undefined,
): ThermostatParts {
  const deviceId = entries.find((en) => en.entity_id === climateId)?.device_id ?? null;
  if (!deviceId) return { deviceId: null, spots: [] };

  const remotes = devices
    .filter((d) => d.via_device_id === deviceId)
    .sort((a, b) => devName(a).localeCompare(devName(b)));
  const usable = (en: EntityEntry) => !en.disabled_by && !en.hidden_by;
  const out: ThermostatParts = { deviceId, spots: [] };

  const spotFor = (devId: string, name: string, own: boolean): SensorSpot => {
    const spot: SensorSpot = { deviceId: devId, name, own };
    for (const en of entries) {
      if (en.device_id !== devId || !usable(en)) continue;
      const id = en.entity_id;
      const domain = id.slice(0, id.indexOf('.'));
      if (domain === 'button') {
        if (own && (en.translation_key === 'clear_hold' || id.endsWith('_clear_hold')))
          out.clearHold ??= id;
        continue;
      }
      if (domain !== 'sensor' && domain !== 'binary_sensor' && domain !== 'select') continue;
      const st = stateOf(id);
      const dc = st?.attributes.device_class;
      if (domain === 'select') {
        const opts = st?.attributes.options;
        if (own && Array.isArray(opts) && opts.includes('away') && opts.includes('home'))
          out.comfortSelect = id;
        continue;
      }
      if (domain === 'sensor' && dc === 'temperature') {
        if (own && isOutdoor(en, st)) out.outdoorTemp ??= id;
        else spot.temp ??= id;
      } else if (domain === 'sensor' && dc === 'humidity') {
        if (own && isOutdoor(en, st)) out.outdoorHumidity ??= id;
        else spot.humidity ??= id;
      } else if (domain === 'sensor' && dc === 'battery') spot.battery ??= id;
      else if (domain === 'binary_sensor' && dc === 'occupancy') spot.occupancy ??= id;
      else if (domain === 'binary_sensor' && dc === 'motion') spot.motion ??= id;
    }
    return spot;
  };

  const own = spotFor(deviceId, 'Thermostat', true);
  if (remotes.length) {
    out.spots = [own, ...remotes.map((d) => spotFor(d.id, devName(d), false))];
  }
  return out;
}

function devName(d: DeviceEntry): string {
  return (d.name_by_user || d.name || 'Sensor').trim();
}

/* ---------- 24 h activity ---------- */

export interface ActionSpan {
  start: number;
  end: number;
  action: Action;
}

/** time spent per action in the spans */
export function totalsOf(spans: ActionSpan[]): Partial<Record<Action, number>> {
  const t: Partial<Record<Action, number>> = {};
  for (const s of spans) t[s.action] = (t[s.action] ?? 0) + Math.max(0, s.end - s.start);
  return t;
}

/** "3 h 10 min", "45 min" (the wording of every other haview duration) */
export function dur(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** presets that mean "a hold is on" (Honeywell 'hold', ecobee cloud 'temp') */
const HOLD_PRESETS = new Set(['hold', 'temp', 'temporary_hold', 'permanent_hold']);

/**
 * A thermostat whose hold is a preset (Honeywell): it is on hold now and
 * setting the preset back to "none" resumes its schedule.
 */
export function presetHoldOf(e: HassEntity): boolean {
  const p = e.attributes.preset_mode;
  const list = e.attributes.preset_modes;
  return (
    typeof p === 'string' && HOLD_PRESETS.has(p) && Array.isArray(list) && list.includes('none')
  );
}
