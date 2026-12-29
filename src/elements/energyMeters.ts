import { useEffect, useState } from 'preact/hooks';
import { haFetch } from '../lib/ha/rest';
import { connectionStatus } from '../lib/ha/connection';

/**
 * Energy meters for the "Energy use" widget: every Home Assistant device that
 * has a power (W) or energy (kWh) sensor, found with one template render (the
 * entity registry is far too big here to load). Names come from HA's device
 * registry, never from widget settings.
 *
 * A meter can sit "downstream" of another one (a lamp plugged into a metered
 * power strip, the server behind the UPS). The widget's options keep that as
 * a child → parent map of meter keys; the tile draws a tree, shows the part
 * of a parent that no child explains as "Other", and adds up only the top
 * level so nothing is counted twice.
 */

export interface EnergyUseOptions {
  title?: string;
  /** the view a screen opens on: 'today' (default) = kWh over the last 24
   *  hours (the name is from older profiles), 'now' = live watts */
  view?: 'now' | 'today';
  /** meter key → the meter key it is plugged into (downstream of) */
  parents?: Record<string, string>;
  /** meter keys left off the tile (their children move up to their parent) */
  hidden?: string[];
  /** the meters on the incoming cables: together they are the total, and what
   *  no other device explains of it is the rest. Without them the total is the
   *  top-level devices added up */
  totalFrom?: string[];
  /** the meter that stands for that rest (devices can sit under it); without
   *  one the rest gets a line of its own */
  restKey?: string;
  /** show a parent's unmetered remainder as an "Other" row (default on) */
  showOther?: boolean;
  /** drop meters that read 0 (or are unavailable) from the tile */
  hideIdle?: boolean;
  /** look of the flow (on the tile and full size), same as the traffic tile's */
  flowStyle?: 'strings' | 'sankey';
  /** what the tile shows: the flow diagram (default), the table with bars, or
   *  the graph of power over time */
  body?: 'flow' | 'table' | 'graph';
  /** the time the graph opens on, in hours (24 by default) */
  graphHours?: number;
}

export interface Meter {
  /** HA device id, or 'entity:<entity_id>' for a sensor without a device */
  key: string;
  name: string;
  area: string | null;
  /** live power sensor (W), when the device has one */
  power: string | null;
  /** "today" energy sensor (kWh), when the device has one */
  today: string | null;
}

/** the rest of the total when no meter stands for it */
export const REST = '~rest';

/** a meter in the tree of what is plugged into what */
export interface EnergyNode {
  meter: Meter;
  value: number | null;
  children: EnergyNode[];
}

interface RawSensor {
  e: string;
  d: string | null;
  n: string | null;
  f: string | null;
  a: string | null;
  c: 'power' | 'energy';
}

const TEMPLATE = `{%- set ns = namespace(o=[]) -%}
{%- for s in states.sensor if s.attributes.device_class in ['power', 'energy'] -%}
{%- set d = device_id(s.entity_id) -%}
{%- set ns.o = ns.o + [{'e': s.entity_id, 'd': d,
  'n': (device_attr(d, 'name_by_user') or device_attr(d, 'name')) if d else none,
  'f': s.attributes.friendly_name, 'a': area_name(s.entity_id), 'c': s.attributes.device_class}] -%}
{%- endfor -%}
{{ ns.o | tojson }}`;

/** prefer the "current consumption" style sensor over others of a device */
function powerRank(id: string): number {
  if (/current_consumption|_power$|real_power/.test(id)) return 0;
  return 1;
}

export function buildMeters(raw: RawSensor[]): Meter[] {
  const byKey = new Map<string, { m: Meter; powers: string[] }>();
  for (const s of raw) {
    const key = s.d ?? `entity:${s.e}`;
    let rec = byKey.get(key);
    if (!rec) {
      rec = {
        m: { key, name: s.n || s.f || s.e, area: s.a, power: null, today: null },
        powers: [],
      };
      byKey.set(key, rec);
    }
    if (s.c === 'power') rec.powers.push(s.e);
    else if (/today/.test(s.e) && !rec.m.today) rec.m.today = s.e;
  }
  const out: Meter[] = [];
  for (const { m, powers } of byKey.values()) {
    powers.sort((a, b) => powerRank(a) - powerRank(b) || a.localeCompare(b));
    m.power = powers[0] ?? null;
    // a device with only lifetime/monthly totals can't say "now" or "today"
    if (m.power || m.today) out.push(m);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

let cached: Meter[] | null = null;
let inflight: Promise<Meter[]> | null = null;

export function loadMeters(force = false): Promise<Meter[]> {
  if (cached && !force) return Promise.resolve(cached);
  if (!inflight) {
    inflight = haFetch<RawSensor[]>('/api/template', {
      method: 'POST',
      body: JSON.stringify({ template: TEMPLATE }),
    })
      .then((raw) => (cached = buildMeters(Array.isArray(raw) ? raw : [])))
      .finally(() => (inflight = null));
  }
  return inflight;
}

/** the meter list, kept across page switches; re-read every 30 minutes */
export function useMeters(): { meters: Meter[] | null; error: string | null } {
  const [meters, setMeters] = useState<Meter[] | null>(cached);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const run = (force: boolean) =>
      loadMeters(force)
        .then((m) => !stop && (setMeters(m), setError(null)))
        .catch((e) => !stop && setError((e as Error).message));
    run(false);
    const t = setInterval(() => run(true), 30 * 60_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  return { meters, error };
}

/** a history item's number; null for unknown, unavailable or no state at all */
function reading(state: unknown): number | null {
  if (typeof state !== 'string' || state.trim() === '') return null;
  const v = Number(state);
  return Number.isFinite(v) ? v : null;
}

/** hours of the window a sensor had a reading; 0 = it never had one */
export function hoursRead(
  items: { state: string; last_changed?: string }[],
  end: number,
  from = 0,
): number {
  let ms = 0;
  items.forEach((it, i) => {
    if (reading(it.state) === null) return;
    const t0 = Math.max(Date.parse(it.last_changed ?? ''), from);
    const t1 = i + 1 < items.length ? Date.parse(items[i + 1].last_changed ?? '') : end;
    if (Number.isFinite(t0) && Number.isFinite(t1)) ms += Math.max(t1 - t0, 0);
  });
  return ms / 3_600_000;
}

/** kWh from a power sensor's history (each reading holds until the next), in
 *  the sensor's own unit-hours / 1000: W → kWh, kW → MWh (the caller converts) */
export function integrateKwh(
  items: { state: string; last_changed?: string }[],
  end: number,
  from = 0,
): number {
  let wh = 0;
  for (let i = 0; i < items.length; i++) {
    const v = reading(items[i].state);
    // the first item is the state at the window start; count from there
    const t0 = Math.max(Date.parse(items[i].last_changed ?? ''), from);
    const t1 = i + 1 < items.length ? Date.parse(items[i + 1].last_changed ?? '') : end;
    if (v === null || !Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    wh += (v * Math.max(t1 - t0, 0)) / 3_600_000;
  }
  return wh / 1000;
}

/**
 * What an energy counter (a daily "today" sensor, or a lifetime total) went up
 * by over its history: a drop to a lower number is its reset (at midnight) and
 * counts from zero; a small dip is a glitch and is skipped. Below zero (a
 * clamp facing the wrong way counts down) nothing is used up.
 */
export function counterRise(items: { state: string }[]): number {
  let sum = 0;
  let prev: number | null = null;
  for (const it of items) {
    const v = reading(it.state);
    if (v === null) continue;
    if (prev !== null) {
      // up from below zero to above: count from zero, it may be the reset
      if (v >= prev) sum += v - (prev < 0 && v >= 0 ? 0 : prev);
      else if (v >= 0 && v < prev * 0.5) sum += v;
    }
    prev = v;
  }
  return sum;
}

const DAY = 24 * 3600_000;
const last24 = new Map<string, number>();
/** hours of those 24 a sensor had readings (a meter added today: a few) */
export const last24Hours = new Map<string, number>();

/**
 * Use over the last 24 hours, per sensor, from Home Assistant's history:
 * energy sensors by how much they went up (their midnight reset handled),
 * power sensors integrated. Values are in the sensor's own unit (energy) or
 * unit-hours / 1000 (power); re-read every 5 minutes while shown.
 */
export function useLast24h(
  energyIds: string[],
  powerIds: string[],
  on: boolean,
): Map<string, number> {
  const [vals, setVals] = useState<Map<string, number>>(() => new Map(last24));
  const eKey = energyIds.join(',');
  const pKey = powerIds.join(',');
  useEffect(() => {
    const ids = [eKey, pKey].filter(Boolean).join(',');
    if (!on || !ids) return;
    const energy = new Set(eKey ? eKey.split(',') : []);
    let stop = false;
    const run = async () => {
      try {
        const now = Date.now();
        const start = new Date(now - DAY).toISOString();
        const data = await haFetch<
          { entity_id?: string; state: string; last_changed?: string }[][]
        >(
          `/api/history/period/${encodeURIComponent(start)}?filter_entity_id=${encodeURIComponent(ids)}&minimal_response&no_attributes`,
        );
        for (const series of data) {
          const id = series[0]?.entity_id;
          if (!id) continue;
          const read = hoursRead(series, now, now - DAY);
          last24Hours.set(id, read);
          // never a reading is not "used nothing": its devices count instead
          if (!read) last24.delete(id);
          else last24.set(id, energy.has(id) ? counterRise(series) : integrateKwh(series, now, now - DAY));
        }
        if (!stop) setVals(new Map(last24));
      } catch {
        /* keep the last numbers; tried again in 5 minutes */
      }
    };
    run();
    const t = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') run();
    }, 5 * 60_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [eKey, pKey, on]);
  return vals;
}

/**
 * The parent a meter is shown under: its configured parent, skipping hidden
 * or unknown meters, and ignoring a loop (then it is a top-level meter).
 */
export function shownParent(
  key: string,
  parents: Record<string, string>,
  shown: Set<string>,
): string | null {
  const seen = new Set([key]);
  let p = parents[key];
  while (p) {
    if (seen.has(p)) return null;
    seen.add(p);
    if (shown.has(p)) return p;
    p = parents[p];
  }
  return null;
}

/** true when making `parent` the parent of `child` would create a loop */
export function wouldLoop(child: string, parent: string, parents: Record<string, string>): boolean {
  let p: string | undefined = parent;
  const seen = new Set<string>();
  while (p && !seen.has(p)) {
    if (p === child) return true;
    seen.add(p);
    p = parents[p];
  }
  return false;
}
