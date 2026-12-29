import { useEffect, useState } from 'preact/hooks';
import { connectionStatus, getConnection } from '../lib/ha/connection';
import type { EnergyNode } from './energyMeters';

/**
 * Power over time for the "Energy use" graph. The numbers are Home Assistant's
 * own averages (recorder statistics: 5 minutes, or an hour for a week), never
 * the raw history: a panel meter reports every few seconds, which would be
 * hundreds of thousands of readings a day.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;

/** the graph's grid: `n` slots of `step` ms from `t0` */
export interface PowerHistory {
  hours: number;
  t0: number;
  step: number;
  n: number;
  /** power sensor → average W per slot, null where nothing was measured */
  byId: Map<string, (number | null)[]>;
  /** meter key → numbers worked out here, used instead of its sensor's */
  own?: Map<string, (number | null)[]>;
}

type StatRow = { start: number; mean?: number | null };

export function stepOf(hours: number): number {
  return hours <= 24 ? 5 * MIN : hours <= 48 ? 10 * MIN : HOUR;
}

/** statistics rows laid out on the graph's grid; slots after the last
 *  finished average are left off */
export function toGrid(
  raw: Record<string, StatRow[]>,
  hours: number,
  now: number,
): PowerHistory {
  const step = stepOf(hours);
  const t0 = Math.floor((now - hours * HOUR) / step) * step;
  const size = Math.ceil((now - t0) / step);
  const byId = new Map<string, (number | null)[]>();
  let n = 0;
  for (const [id, rows] of Object.entries(raw)) {
    const sum = new Array<number>(size).fill(0);
    const cnt = new Array<number>(size).fill(0);
    for (const r of rows) {
      const i = Math.floor((r.start - t0) / step);
      if (i < 0 || i >= size || typeof r.mean !== 'number' || !Number.isFinite(r.mean)) continue;
      sum[i] += r.mean;
      cnt[i]++;
      n = Math.max(n, i + 1);
    }
    // a clamp reads a watt or so below zero when nothing runs
    byId.set(id, sum.map((v, i) => (cnt[i] ? Math.max(v / cnt[i], 0) : null)));
  }
  for (const [id, v] of byId) byId.set(id, v.slice(0, n));
  return { hours, t0, step, n, byId };
}

export function usePowerHistory(
  ids: string[],
  hours: number,
): { data: PowerHistory | null; loading: boolean; error: string | null } {
  const [data, setData] = useState<PowerHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    if (!key) {
      setLoading(false);
      return;
    }
    let stop = false;
    setLoading(true);
    const run = async () => {
      try {
        const now = Date.now();
        const conn = await getConnection();
        const raw = await conn.sendMessagePromise<Record<string, StatRow[]>>({
          type: 'recorder/statistics_during_period',
          start_time: new Date(now - hours * HOUR).toISOString(),
          statistic_ids: key.split(','),
          period: hours <= 48 ? '5minute' : 'hour',
          types: ['mean'],
          units: { power: 'W' },
        });
        if (stop) return;
        setData(toGrid(raw, hours, now));
        setError(null);
      } catch (e) {
        if (!stop) setError((e as Error)?.message || 'no answer');
      }
      if (!stop) setLoading(false);
    };
    run();
    const t = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') run();
    }, 5 * MIN);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [key, hours]);
  return { data, loading, error };
}

/** one band of the graph */
export interface Band {
  key: string;
  name: string;
  vals: (number | null)[];
  /** over the whole window */
  kwh: number;
  /** a neutral band: the unmetered rest, or the small ones together */
  neutral?: boolean;
  /** what opening it shows */
  opens?: EnergyNode[];
  /** the opened device itself, for its unmetered rest */
  parent?: EnergyNode;
}

export const UNMETERED = '~other';
export const SMALL = '~small';
/** bands with a colour of their own; the rest go together */
export const MAX_BANDS = 8;

const add = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);

/** a device's own readings; the sum of what is under it where it has none */
export function valuesOf(n: EnergyNode, h: PowerHistory): (number | null)[] {
  const set = h.own?.get(n.meter.key);
  if (set) return set;
  const own = n.meter.power ? h.byId.get(n.meter.power) : undefined;
  if (own && (!n.children.length || own.every((v) => v !== null))) return own;
  const out = own ? [...own] : new Array<number | null>(h.n).fill(null);
  const kids = n.children.map((c) => valuesOf(c, h));
  return out.map((v, i) => v ?? kids.reduce<number | null>((s, k) => add(s, k[i]), null));
}

/** what the main meters measured together, null where one of them has no reading */
export function mainsOf(ids: string[], h: PowerHistory): (number | null)[] {
  const all = ids.map((id) => h.byId.get(id));
  return Array.from({ length: h.n }, (_, i) =>
    all.reduce<number | null>((s, v) => {
      const x = v?.[i] ?? null;
      return s === null || x === null ? null : s + x;
    }, 0),
  );
}

/** the history with the rest of the total worked out: the main meters minus
 *  every other top-level device; its own numbers from before there were mains */
export function withRest(tree: EnergyNode[], rest: string, whole: (number | null)[], h: PowerHistory): PowerHistory {
  const node = tree.find((n) => n.meter.key === rest);
  if (!node) return h;
  const before = valuesOf(node, h);
  const others = tree.filter((n) => n !== node).map((n) => valuesOf(n, h));
  const vals = whole.map((w, i) =>
    w === null ? (before[i] ?? null) : Math.max(w - others.reduce((s, v) => s + (v[i] ?? 0), 0), 0),
  );
  return { ...h, own: new Map([[rest, vals]]) };
}

export const kwhOf = (vals: (number | null)[], step: number) =>
  (vals.reduce<number>((s, v) => s + (v ?? 0), 0) * step) / HOUR / 1000;

/**
 * The bands of one level, biggest first: `nodes`, plus what `parent` measured
 * beyond them. More than eight: the smallest are taken together (they open
 * into a level of their own). Devices that used nothing are left out.
 * `rank` keeps the order they first got: new averages don't sort them again.
 */
export function bandsOf(
  nodes: EnergyNode[],
  h: PowerHistory,
  parent?: EnergyNode,
  rank = new Map<string, number>(),
): Band[] {
  const all = nodes.map((n): Band => {
    const vals = valuesOf(n, h);
    return {
      key: n.meter.key,
      name: n.meter.name,
      vals,
      kwh: kwhOf(vals, h.step),
      ...(n.children.length ? { opens: n.children, parent: n } : {}),
    };
  });
  const bands = all
    .filter((b) => b.vals.some((v) => v !== null && v >= 1))
    .sort(
      (a, b) =>
        (rank.get(a.key) ?? rank.size) - (rank.get(b.key) ?? rank.size) ||
        b.kwh - a.kwh ||
        a.name.localeCompare(b.name),
    );
  for (const b of bands) if (!rank.has(b.key)) rank.set(b.key, rank.size);
  const out = bands.length > MAX_BANDS + 1 ? bands.slice(0, MAX_BANDS) : bands;
  if (out.length < bands.length) {
    const small = bands.slice(MAX_BANDS);
    const byKey = new Map(nodes.map((n) => [n.meter.key, n]));
    const vals = h.n ? small[0].vals.map((_, i) => small.reduce<number | null>((s, b) => add(s, b.vals[i]), null)) : [];
    out.push({
      key: SMALL,
      name: `${small.length} smaller ones`,
      vals,
      kwh: kwhOf(vals, h.step),
      neutral: true,
      opens: small.map((b) => byKey.get(b.key)!),
    });
  } else if (out.length > MAX_BANDS) out[MAX_BANDS] = { ...out[MAX_BANDS], neutral: true };
  const own = parent && (h.own?.get(parent.meter.key) ?? (parent.meter.power ? h.byId.get(parent.meter.power) : undefined));
  if (own) {
    const vals = own.map((v, i) =>
      v === null ? null : Math.max(v - all.reduce((s, b) => s + (b.vals[i] ?? 0), 0), 0),
    );
    if (vals.some((v) => v !== null && v >= 1))
      out.push({ key: UNMETERED, name: 'Other (not metered)', vals, kwh: kwhOf(vals, h.step), neutral: true });
  }
  return out;
}
