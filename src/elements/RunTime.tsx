import { useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { addDays, fmtDate, fmtTime, startOfDay } from '../lib/datetime';
import { dur } from './thermostatModel';
import { historyReady, useActionHistory } from './useActionHistory';
import { runBuckets, type RunBucket } from './runTimeModel';
import el from './elements.module.css';
import styles from './runTime.module.css';

const HOUR = 3_600_000;
const WEEK_HOURS = 7 * 24;

type View = 'today' | 'week';

/**
 * How long a thermostat heated and cooled: a bar per hour of today, or per
 * day of the last 7. Hatched = Home Assistant has no readings for that time
 * (offline, or not connected yet), so a gap never reads as "it was off".
 * Tap a bar for its numbers.
 */
export function RunTime({ entity }: { entity: HassEntity }) {
  const [view, setView] = useState<View>('today');
  return (
    <div>
      <div class={el.popStripHead}>
        <span>Run time</span>
        <span class={el.seg} role="group" aria-label="Period">
          {(
            [
              ['today', 'Today'],
              ['week', '7 days'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              class={`${el.segBtn}${view === v ? ` ${el.segOn}` : ''}`}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {label}
            </button>
          ))}
        </span>
      </div>
      <Bars key={view} entity={entity} view={view} />
    </div>
  );
}

function Bars({ entity, view }: { entity: HassEntity; view: View }) {
  const hours = view === 'today' ? 24 : WEEK_HOURS;
  const spans = useActionHistory(entity, hours);
  const [picked, setPicked] = useState<number | null>(null);
  if (!historyReady(entity.entity_id, hours)) return <p class={styles.note}>Loading…</p>;

  const now = Date.now();
  const today = startOfDay(new Date(now));
  const edges: number[] = [];
  if (view === 'today') {
    const end = addDays(today, 1).getTime();
    for (let t = today.getTime(); t <= end; t += HOUR) edges.push(t);
  } else for (let i = -6; i <= 1; i++) edges.push(addDays(today, i).getTime());
  const list = runBuckets(spans, edges);

  const peak = Math.max(...list.map((b) => b.heat + b.cool));
  // today: always the full hour; days: the next even number of hours
  const top = view === 'today' ? HOUR : Math.max(2 * HOUR, Math.ceil(peak / (2 * HOUR)) * 2 * HOUR);
  const pct = (ms: number) => `${(Math.min(ms, top) / top) * 100}%`;
  const sum = (k: 'heat' | 'cool') => list.reduce((n, b) => n + b[k], 0);
  const sel = picked === null ? null : list[picked];
  const heat = sel ? sel.heat : sum('heat');
  const cool = sel ? sel.cool : sum('cool');

  return (
    <>
      <div class={styles.line} aria-live="polite">
        <strong>{sel && !sel.known ? 'No readings' : dur(heat + cool)}</strong>
        <span>{sel ? nameOf(sel, view) : view === 'today' ? 'today' : 'in 7 days'}</span>
        <span class={styles.key}>
          <i data-k="heat" />
          Heating {dur(heat)}
        </span>
        <span class={styles.key}>
          <i data-k="cool" />
          Cooling {dur(cool)}
        </span>
      </div>
      <div class={styles.plot}>
        <span class={styles.scale} aria-hidden="true">
          <span>{dur(top)}</span>
          <span>{dur(top / 2)}</span>
          <span>0</span>
        </span>
        <div class={styles.bars}>
          {list.map((b, i) => {
            const past = Math.min(now, b.end) - b.start;
            // a few minutes missing is a restart, not a gap worth showing
            const gap = past > 0 && b.known < past * 0.5;
            return (
              <button
                key={b.start}
                type="button"
                class={styles.col}
                disabled={past <= 0}
                data-gap={gap ? '' : undefined}
                aria-pressed={picked === i}
                aria-label={`${nameOf(b, view)}: heating ${dur(b.heat)}, cooling ${dur(b.cool)}`}
                onClick={() => setPicked(picked === i ? null : i)}
              >
                <i data-k="cool" style={{ height: pct(b.cool), bottom: pct(b.heat) }} />
                <i data-k="heat" style={{ height: pct(b.heat) }} />
              </button>
            );
          })}
        </div>
      </div>
      <div class={styles.axis} data-view={view} aria-hidden="true">
        {view === 'today'
          ? [0, 6, 12, 18].map((h) => (
              <span key={h}>{fmtTime(new Date(edges[h]), { hour: 'numeric' })}</span>
            ))
          : list.map((b) => (
              <span key={b.start}>{fmtDate(new Date(b.start), { weekday: 'short' })}</span>
            ))}
      </div>
    </>
  );
}

function nameOf(b: RunBucket, view: View): string {
  const at = new Date(b.start);
  if (view === 'week') return fmtDate(at, { weekday: 'long' });
  const h = (t: number) => fmtTime(new Date(t), { hour: 'numeric' });
  return `${h(b.start)} – ${h(b.end)}`;
}
