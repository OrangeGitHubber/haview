import { useId, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import type { HassEntity } from '../lib/types';
import { fmtDate, fmtTime } from '../lib/datetime';
import { useHistory, type HistoryPoint } from './useHistory';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import { historySpan, shortNumber } from './roomFace';
import face from './roomFace.module.css';

const HOUR = 3_600_000;

/** round value labels: 3–5 lines that enclose the readings */
export function valueTicks(min: number, max: number, span: number): number[] {
  const grow = Math.max(span - (max - min), 0) / 2;
  const lo = min - grow;
  const hi = max + grow;
  const raw = Math.max(hi - lo, 1e-6) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  // readings that are never negative don't need a line below zero
  const first = min >= 0 ? Math.max(Math.floor(lo / step), 0) : Math.floor(lo / step);
  for (let i = first; i <= Math.ceil(hi / step); i++) out.push(i * step);
  return out;
}

/** labels on round local hours: every hour for 3 h, every day for a week */
export function timeTicks(t0: number, t1: number, hours: number): { t: number; text: string }[] {
  const every = hours <= 3 ? 1 : hours <= 12 ? 3 : hours <= 24 ? 6 : hours <= 48 ? 12 : 24;
  const out: { t: number; text: string }[] = [];
  for (let t = Math.ceil(t0 / HOUR) * HOUR; t <= t1; t += HOUR) {
    const d = new Date(t);
    const h = Number(fmtTime(d, { hour: '2-digit', hourCycle: 'h23' }).slice(0, 2));
    if (h % every) continue;
    const midnight = h === 0 && hours > 24;
    out.push({
      t,
      text: midnight ? fmtDate(d, { weekday: 'short' }) : fmtTime(d, { hour: 'numeric' }),
    });
  }
  return out;
}

export function when(t: number, hours: number): string {
  const d = new Date(t);
  const time = fmtTime(d, { hour: 'numeric', minute: '2-digit' });
  return hours > 12 ? `${fmtDate(d, { weekday: 'short' })} ${time}` : time;
}

/** The big graph in a room card's popup: labels, low / average / high, and
 *  the reading under the finger or pointer. */
export function RoomGraph({ entity, hours }: { entity: HassEntity; hours: number }) {
  const { points, stats, loading, error } = useHistory(entity.entity_id, hours, true);
  const [hover, setHover] = useState<HistoryPoint | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const fill = useId();
  const unitRaw = entity.attributes.unit_of_measurement;
  const unit = typeof unitRaw === 'string' ? unitRaw : '';
  const say = (v: number) => `${shortNumber(v)}${unit ? ` ${unit}` : ''}`;

  const vals = points.map((p) => p.v);
  const ticks =
    vals.length >= 2
      ? valueTicks(Math.min(...vals), Math.max(...vals), historySpan(entity) ?? 0)
      : [];
  const g = graphPaths(points, { smooth: true, range: [ticks[0], ticks[ticks.length - 1]] });

  if (!g || !stats)
    return (
      <div class={face.graphEmpty}>
        {loading ? 'Loading history…' : error ? `No history (${error})` : 'Not enough history yet.'}
      </div>
    );

  const left = (t: number) => `${(g.xOf(t) / GRAPH_W) * 100}%`;
  const top = (v: number) => `${(g.yOf(v) / GRAPH_H) * 100}%`;
  const last = points[points.length - 1];
  const onMove = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return;
    const t = points[0].t + ((e.clientX - box.left) / box.width) * (last.t - points[0].t);
    let best = points[0];
    for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    setHover(best);
  };
  const tiles: [string, number, string][] = [
    ['Low', stats.low.v, when(stats.low.t, hours)],
    ['Average', stats.avg, hours >= 48 ? `${hours / 24} days` : `${hours} hours`],
    ['High', stats.high.v, when(stats.high.t, hours)],
  ];

  return (
    <>
      <div class={face.stats}>
        {tiles.map(([label, v, sub]) => (
          <div key={label} class={face.stat}>
            <span class={face.statLabel}>{label}</span>
            <span class={face.statValue}>{say(v)}</span>
            <span class={face.statLabel}>{sub}</span>
          </div>
        ))}
      </div>
      <div class={face.graph}>
        <div class={face.yAxis} aria-hidden="true">
          {ticks.map((v) => (
            <span key={v} style={{ top: top(v) }}>
              {shortNumber(v)}
            </span>
          ))}
        </div>
        <div
          ref={plot}
          class={face.plot}
          onPointerDown={onMove}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((v) => (
            <span key={v} class={face.gridLine} style={{ top: top(v) }} />
          ))}
          <svg viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`} preserveAspectRatio="none" aria-hidden="true">
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" class={face.fillTop} />
              <stop offset="1" class={face.fillEnd} />
            </linearGradient>
            <path d={g.area} fill={`url(#${fill})`} />
            <path d={g.line} class={face.line} />
          </svg>
          {hover && <span class={face.cross} style={{ left: left(hover.t) }} />}
          <span
            class={face.dot}
            style={{ left: left((hover ?? last).t), top: top((hover ?? last).v) }}
          />
          {hover && (
            <span
              class={face.tip}
              style={{
                left: `clamp(3.5rem, ${left(hover.t)}, calc(100% - 3.5rem))`,
                top: top(hover.v),
              }}
              data-below={g.yOf(hover.v) < GRAPH_H * 0.3 || undefined}
            >
              <b>{say(hover.v)}</b>
              {when(hover.t, hours)}
            </span>
          )}
        </div>
        <div class={face.xAxis} aria-hidden="true">
          {timeTicks(points[0].t, last.t, hours)
            // a label at the very edge would be cut off
            .filter(({ t }) => g.xOf(t) > 3 && g.xOf(t) < GRAPH_W - 3)
            .map(({ t, text }) => (
              <span key={t} style={{ left: left(t) }}>
                {text}
              </span>
            ))}
        </div>
      </div>
    </>
  );
}
