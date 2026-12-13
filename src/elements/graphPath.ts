import type { HistoryPoint } from './useHistory';

// viewBox units; stretched to the card (line width stays fixed via
// vector-effect: non-scaling-stroke)
export const GRAPH_W = 100;
export const GRAPH_H = 36;

export interface GraphPaths {
  min: number;
  max: number;
  avg: number;
  line: string;
  area: string;
  xOf: (t: number) => number;
}

/** SVG paths and min/avg/max of a history, or null with fewer than 2 points */
export function graphPaths(points: HistoryPoint[]): GraphPaths | null {
  if (points.length < 2) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (const p of points) {
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
    sum += p.v;
  }
  const t0 = points[0].t;
  const span = Math.max(points[points.length - 1].t - t0, 1);
  const pad = Math.max(max - min, 1e-9) * 0.08;
  const lo = min - pad;
  const vspan = max + pad - lo;
  const y = (v: number) => GRAPH_H - ((v - lo) / vspan) * GRAPH_H;
  const xOf = (t: number) => ((t - t0) / span) * GRAPH_W;
  const line = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.t).toFixed(2)} ${y(p.v).toFixed(2)}`)
    .join(' ');
  return {
    min,
    max,
    avg: sum / points.length,
    line,
    area: `${line} L${GRAPH_W} ${GRAPH_H} L0 ${GRAPH_H} Z`,
    xOf,
  };
}
