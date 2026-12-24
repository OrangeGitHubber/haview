import { useEffect, useState } from 'preact/hooks';
import { haFetch, HaRestError } from '../lib/ha/rest';
import { connectionStatus } from '../lib/ha/connection';

export interface HistoryPoint {
  t: number;
  v: number;
}

interface HistoryState {
  points: HistoryPoint[];
  stats?: HistoryStats;
  loading: boolean;
  error: string | null;
}

/** low, high and average of every reading (the points are thinned out) */
export interface HistoryStats {
  low: HistoryPoint;
  high: HistoryPoint;
  /** weighted by how long each reading lasted */
  avg: number;
}

function statsOf(pts: HistoryPoint[], end: number): HistoryStats | undefined {
  if (!pts.length) return undefined;
  let low = pts[0];
  let high = pts[0];
  let sum = 0;
  pts.forEach((p, i) => {
    if (p.v < low.v) low = p;
    if (p.v > high.v) high = p;
    sum += p.v * Math.max((pts[i + 1]?.t ?? end) - p.t, 0);
  });
  const span = end - pts[0].t;
  return { low, high, avg: span > 0 ? sum / span : pts[0].v };
}

interface RawHistoryItem {
  state: string;
  last_changed?: string;
}

const REFRESH_MS = 5 * 60_000;
const MAX_POINTS = 240;

/**
 * Numeric state history of one sensor over the last `hours` hours.
 * holdLast: end with the last reading at the current time, so a sensor that
 * only reports changes (battery temperature / humidity) is drawn up to now.
 */
export function useHistory(entityId: string, hours: number, holdLast = false): HistoryState {
  const [state, setState] = useState<HistoryState>({ points: [], loading: true, error: null });

  useEffect(() => {
    if (!entityId) {
      setState({ points: [], loading: false, error: null });
      return;
    }
    let disposed = false;
    setState((p) => ({ ...p, loading: true }));

    const fetchIt = async () => {
      try {
        const now = Date.now();
        const start = new Date(now - hours * 3_600_000).toISOString();
        // without an end, Home Assistant answers with one day only
        const end = hours > 24 ? `&end_time=${encodeURIComponent(new Date(now).toISOString())}` : '';
        const data = await haFetch<RawHistoryItem[][]>(
          `/api/history/period/${encodeURIComponent(start)}?filter_entity_id=${encodeURIComponent(entityId)}&minimal_response&no_attributes${end}`,
        );
        const pts: HistoryPoint[] = [];
        for (const item of data[0] ?? []) {
          const v = Number(item.state);
          const t = item.last_changed ? Date.parse(item.last_changed) : NaN;
          if (Number.isFinite(v) && Number.isFinite(t)) pts.push({ t, v });
        }
        const step = Math.ceil(pts.length / MAX_POINTS);
        const out = step > 1 ? pts.filter((_, i) => i % step === 0) : pts;
        const last = data[0]?.[data[0].length - 1];
        // not when it went unavailable: nothing is known since then
        if (holdLast && pts.length && last?.state.trim() && Number.isFinite(Number(last.state)))
          out.push({ t: Math.max(Date.now(), pts[pts.length - 1].t), v: pts[pts.length - 1].v });
        const stats = statsOf(pts, out[out.length - 1]?.t ?? 0);
        if (!disposed) setState({ points: out, stats, loading: false, error: null });
      } catch (err) {
        if (!disposed) {
          setState((p) => ({
            ...p,
            loading: false,
            error: err instanceof HaRestError ? err.message : String(err),
          }));
        }
      }
    };

    fetchIt();
    const timer = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') fetchIt();
    }, REFRESH_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [entityId, hours, holdLast]);

  return state;
}
