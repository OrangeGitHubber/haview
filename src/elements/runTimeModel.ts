import type { ActionSpan } from './thermostatModel';

/** one bar: an hour of today or a whole day */
export interface RunBucket {
  start: number;
  end: number;
  heat: number;
  cool: number;
  /** ms of the bucket Home Assistant has a reading for */
  known: number;
}

/** heating and cooling time per bucket; `edges` = the bucket borders, oldest first */
export function runBuckets(spans: ActionSpan[], edges: number[]): RunBucket[] {
  return edges.slice(0, -1).map((start, i) => {
    const b: RunBucket = { start, end: edges[i + 1], heat: 0, cool: 0, known: 0 };
    for (const s of spans) {
      const ms = Math.min(s.end, b.end) - Math.max(s.start, b.start);
      if (ms <= 0 || s.action === 'unknown') continue;
      b.known += ms;
      if (s.action === 'heat') b.heat += ms;
      else if (s.action === 'cool') b.cool += ms;
    }
    return b;
  });
}
