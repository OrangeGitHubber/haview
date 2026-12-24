import { useEffect, useState } from 'preact/hooks';
import { connectionStatus, getConnection } from '../lib/ha/connection';
import { useHistory, type HistoryPoint } from './useHistory';

/**
 * A server reading over time for the big view: its line and its peak. Up to a
 * day comes from the history; a week from Home Assistant's hourly statistics
 * (average for the line, highest for the peak), because a server reports every
 * few seconds and a week of that is a very long list. A sensor without
 * statistics uses its history for the week too.
 */

const HOUR = 3_600_000;
const REFRESH_MS = 5 * 60_000;

/** hours the big view can show */
export const RANGES = [
  [1, '1 h'],
  [24, '24 h'],
  [168, '7 days'],
] as const;

export interface Trend {
  points: HistoryPoint[];
  peak?: HistoryPoint;
  loading: boolean;
}

type StatRow = { start: number; mean?: number | null; max?: number | null };

/** null = this sensor has no statistics */
function useStats(entityId: string, hours: number): Trend | null {
  const [state, setState] = useState<Trend | null>({ points: [], loading: true });
  useEffect(() => {
    if (!entityId) return;
    let stop = false;
    setState({ points: [], loading: true });
    const run = async () => {
      try {
        const conn = await getConnection();
        const raw = await conn.sendMessagePromise<Record<string, StatRow[]> | null>({
          type: 'recorder/statistics_during_period',
          start_time: new Date(Date.now() - hours * HOUR).toISOString(),
          statistic_ids: [entityId],
          period: 'hour',
          types: ['mean', 'max'],
        });
        if (stop) return;
        const points: HistoryPoint[] = [];
        let peak: HistoryPoint | undefined;
        for (const r of raw?.[entityId] ?? []) {
          if (typeof r.mean !== 'number') continue;
          points.push({ t: r.start + HOUR / 2, v: r.mean });
          const top = typeof r.max === 'number' ? r.max : r.mean;
          if (!peak || top > peak.v) peak = { t: r.start, v: top };
        }
        setState(points.length ? { points, peak, loading: false } : null);
      } catch {
        // keep what was there; without anything, the history is asked
        if (!stop) setState((p) => (p?.points.length ? p : null));
      }
    };
    void run();
    const t = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') void run();
    }, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [entityId, hours]);
  return state;
}

export function useServerTrend(entityId: string, hours: number): Trend {
  const long = hours > 24;
  const stats = useStats(long ? entityId : '', hours);
  const own = useHistory(long && stats ? '' : entityId, hours, true);
  if (long && stats) return stats;
  return { points: own.points, peak: own.stats?.high, loading: own.loading };
}
