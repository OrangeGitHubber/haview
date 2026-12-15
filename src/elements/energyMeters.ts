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
  /** 'now' = live watts, 'today' = kWh since midnight */
  view?: 'now' | 'today';
  /** meter key → the meter key it is plugged into (downstream of) */
  parents?: Record<string, string>;
  /** meter keys left off the tile (their children move up to their parent) */
  hidden?: string[];
  /** show a parent's unmetered remainder as an "Other" row (default on) */
  showOther?: boolean;
  /** drop meters that read 0 (or are unavailable) from the tile */
  hideIdle?: boolean;
  /** look of the flow (on the tile and full size), same as the traffic tile's */
  flowStyle?: 'strings' | 'sankey';
  /** what the tile shows: the flow diagram (default) or the table with bars */
  body?: 'flow' | 'table';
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

/** local midnight today */
function midnight(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** kWh since midnight from a power sensor's history (each reading holds until the next) */
export function integrateKwh(
  items: { state: string; last_changed?: string }[],
  end: number,
): number {
  let wh = 0;
  for (let i = 0; i < items.length; i++) {
    const v = Number(items[i].state);
    const t0 = Date.parse(items[i].last_changed ?? '');
    const t1 = i + 1 < items.length ? Date.parse(items[i + 1].last_changed ?? '') : end;
    if (!Number.isFinite(v) || !Number.isFinite(t0) || !Number.isFinite(t1)) continue;
    wh += (v * Math.max(t1 - t0, 0)) / 3_600_000;
  }
  return wh / 1000;
}

const integrated = new Map<string, number>();

/**
 * Today's kWh for power sensors that have no "today" energy sensor (the UPS,
 * the Unraid CPU), worked out from their history since midnight; every 5 min.
 */
export function useIntegratedToday(ids: string[], on: boolean): Map<string, number> {
  const [vals, setVals] = useState<Map<string, number>>(() => new Map(integrated));
  const key = ids.join(',');
  useEffect(() => {
    if (!on || !key) return;
    let stop = false;
    const run = async () => {
      try {
        const start = midnight().toISOString();
        const data = await haFetch<
          { entity_id?: string; state: string; last_changed?: string }[][]
        >(
          `/api/history/period/${encodeURIComponent(start)}?filter_entity_id=${encodeURIComponent(key)}&minimal_response&no_attributes`,
        );
        const now = Date.now();
        for (const series of data) {
          const id = series[0]?.entity_id;
          if (id) integrated.set(id, integrateKwh(series, now));
        }
        if (!stop) setVals(new Map(integrated));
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
  }, [key, on]);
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
