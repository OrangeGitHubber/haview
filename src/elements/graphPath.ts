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
  yOf: (v: number) => number;
}

export interface GraphPathOptions {
  /** a curve through the readings instead of straight pieces */
  smooth?: boolean;
  /** least value range the height stands for (centred on the readings) */
  minSpan?: number;
  /** fixed bottom and top values (for a graph with value labels) */
  range?: [number, number];
}

/**
 * Curve through all points that never swings past them (monotone cubic), so
 * it shows no highs or lows that weren't measured.
 */
function curve(xs: number[], ys: number[]): string {
  const n = xs.length;
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    slope.push(dx > 0 ? (ys[i + 1] - ys[i]) / dx : 0);
  }
  const m = xs.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const a = slope[i - 1];
    const b = slope[i];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    d += ` C${(xs[i] + h).toFixed(2)} ${(ys[i] + m[i] * h).toFixed(2)} ${(xs[i + 1] - h).toFixed(2)} ${(ys[i + 1] - m[i + 1] * h).toFixed(2)} ${xs[i + 1].toFixed(2)} ${ys[i + 1].toFixed(2)}`;
  }
  return d;
}

/** SVG paths and min/avg/max of a history, or null with fewer than 2 points */
export function graphPaths(
  points: HistoryPoint[],
  { smooth = false, minSpan = 0, range }: GraphPathOptions = {},
): GraphPaths | null {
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
  const pad = Math.max(max - min, 1e-9) * 0.08 + Math.max(minSpan - (max - min), 0) / 2;
  const lo = range ? range[0] : min - pad;
  const vspan = Math.max((range ? range[1] : max + pad) - lo, 1e-9);
  const y = (v: number) => GRAPH_H - ((v - lo) / vspan) * GRAPH_H;
  const xOf = (t: number) => ((t - t0) / span) * GRAPH_W;
  const line = smooth
    ? curve(
        points.map((p) => xOf(p.t)),
        points.map((p) => y(p.v)),
      )
    : points
        .map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.t).toFixed(2)} ${y(p.v).toFixed(2)}`)
        .join(' ');
  return {
    min,
    max,
    avg: sum / points.length,
    line,
    area: `${line} L${GRAPH_W} ${GRAPH_H} L0 ${GRAPH_H} Z`,
    xOf,
    yOf: y,
  };
}
