import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { Modal } from '../components/Modal';
import styles from './assignments.module.css';
import el from './elements.module.css';

/**
 * "Assignments": school work from Infinite Campus (Campus Parent), one column
 * per student: missing work first (red), then what's due today, tomorrow and
 * the next days. Graded work drops off. Data comes from the haview server
 * (server/campus.mjs), which holds the parent login.
 */
export interface AssignmentsOptions {
  title?: string;
  /** days ahead to show, today included (default 7) */
  days?: number;
  /** first names to show, comma separated; empty = every student on the account */
  students?: string;
  /** keep work that already has a score */
  showGraded?: boolean;
  /** list missing work (default on) */
  showMissing?: boolean;
}

export const DEFAULT_DAYS = 7;
const POLL_MS = 10 * 60 * 1000;

export interface Assignment {
  id: string;
  name: string;
  course: string;
  due: string | null;
  assigned: string | null;
  score: unknown;
  points: number | null;
  total: number | null;
  percent: number | null;
  missing: boolean;
  late: boolean;
  incomplete: boolean;
  turnedIn: boolean;
  notGraded: boolean;
}

export interface Student {
  id: string;
  name: string;
  assignments: Assignment[];
}

type Load =
  | { state: 'loading' }
  | { state: 'off' }
  | { state: 'error'; message: string }
  | { state: 'ok'; students: Student[]; updatedAt: number; stale?: string };

export function daysOf(o: AssignmentsOptions): number {
  const d = Number(o.days);
  return Number.isFinite(d) && d >= 1 ? Math.min(Math.round(d), 30) : DEFAULT_DAYS;
}

function useAssignments(): Load {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  useEffect(() => {
    let stop = false;
    const run = async () => {
      try {
        const r = await fetch('/campus/assignments', { cache: 'no-store' });
        const body = await r.json().catch(() => ({}));
        if (stop) return;
        if (r.status === 503) setLoad({ state: 'off' });
        else if (!r.ok) setLoad({ state: 'error', message: body.error || `HTTP ${r.status}` });
        else
          setLoad({
            state: 'ok',
            students: Array.isArray(body.students) ? body.students : [],
            updatedAt: Number(body.updatedAt) || Date.now(),
            stale: typeof body.stale === 'string' ? body.stale : undefined,
          });
      } catch (e) {
        if (!stop) setLoad({ state: 'error', message: (e as Error).message });
      }
    };
    run();
    const t = setInterval(run, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  return load;
}

/** local YYYY-MM-DD, n days from today */
function dayKey(n = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function dayLabel(key: string): string {
  if (key === dayKey(0)) return 'Today';
  if (key === dayKey(1)) return 'Tomorrow';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function graded(a: Assignment): boolean {
  return a.points != null || a.percent != null;
}

function scoreText(a: Assignment): string {
  if (a.points != null && a.total != null) return `${a.points}/${a.total}`;
  if (a.percent != null) return `${Math.round(a.percent)}%`;
  if (a.score != null && a.score !== '') return String(a.score);
  return '';
}

interface Plan {
  missing: Assignment[];
  days: { key: string; items: Assignment[] }[];
}

/** what one student's column shows */
export function planFor(s: Student, o: AssignmentsOptions): Plan {
  const today = dayKey(0);
  const last = dayKey(daysOf(o) - 1);
  const missing =
    o.showMissing === false ? [] : s.assignments.filter((a) => a.missing && !graded(a));
  const missingIds = new Set(missing.map((a) => a.id));
  const byDay = new Map<string, Assignment[]>();
  for (const a of s.assignments) {
    if (!a.due || a.due < today || a.due > last || missingIds.has(a.id)) continue;
    if (!o.showGraded && graded(a)) continue;
    const list = byDay.get(a.due) ?? [];
    list.push(a);
    byDay.set(a.due, list);
  }
  return {
    missing,
    days: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([key, items]) => ({ key, items })),
  };
}

export default function Assignments({ element }: ElementProps) {
  const o = (element.options ?? {}) as AssignmentsOptions;
  const title = o.title?.trim() || 'Assignments';
  const tile = useTile();
  const load = useAssignments();
  const [open, setOpen] = useState<{ a: Assignment; who: string } | null>(null);
  // re-render at midnight-ish so "Today"/"Tomorrow" stay right
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const shell = (body: ComponentChildren, note?: string) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={el.graphHead}>
        <span class={`${el.name} card-title`}>{title}</span>
        {note && <span class={styles.note}>{note}</span>}
      </div>
      {body}
    </div>
  );

  if (load.state === 'off') {
    return shell(
      <p class={styles.msg}>
        Infinite Campus is not connected. Fill in <code>CAMPUS_USERNAME</code> and{' '}
        <code>CAMPUS_PASSWORD</code> on the haview container (Unraid → Docker → haview → Edit).
      </p>,
    );
  }
  if (load.state === 'error') return shell(<p class={styles.msg}>{load.message}</p>);
  if (load.state === 'loading') return shell(<p class={styles.msg}>Loading…</p>);

  const wanted = String(o.students ?? '')
    .split(',')
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  const students = load.students.filter(
    (s) => wanted.length === 0 || wanted.includes(s.name.toLowerCase()),
  );
  if (students.length === 0) {
    return shell(<p class={styles.msg}>No students found on this Campus Parent account.</p>);
  }

  return (
    <>
      {shell(
        <div class={styles.cols}>
          {students.map((s) => {
            const plan = planFor(s, o);
            const count = plan.days.reduce((n, d) => n + d.items.length, 0);
            return (
              <section key={s.id} class={styles.col}>
                <header class={styles.colHead}>
                  <span class={styles.student}>{s.name}</span>
                  {plan.missing.length > 0 && (
                    <span class={`${styles.chip} ${styles.chipMissing}`}>
                      {plan.missing.length} missing
                    </span>
                  )}
                  <span class={styles.chip}>{count} due</span>
                </header>
                <div class={styles.list}>
                  {plan.missing.length > 0 && (
                    <>
                      <h4 class={`${styles.day} ${styles.dayMissing}`}>Missing</h4>
                      {plan.missing.map((a) => (
                        <Row key={a.id} a={a} missing onOpen={() => setOpen({ a, who: s.name })} />
                      ))}
                    </>
                  )}
                  {plan.days.map((d) => (
                    <div key={d.key}>
                      <h4 class={`${styles.day}${d.key === dayKey(0) ? ` ${styles.dayToday}` : ''}`}>
                        {dayLabel(d.key)}
                      </h4>
                      {d.items.map((a) => (
                        <Row key={a.id} a={a} onOpen={() => setOpen({ a, who: s.name })} />
                      ))}
                    </div>
                  ))}
                  {plan.missing.length === 0 && plan.days.length === 0 && (
                    <p class={styles.clear}>Nothing due 🎉</p>
                  )}
                </div>
              </section>
            );
          })}
        </div>,
        load.stale ? 'not updated: ' + load.stale : undefined,
      )}
      {open && <Details a={open.a} who={open.who} onClose={() => setOpen(null)} />}
    </>
  );
}

function Row({ a, missing, onOpen }: { a: Assignment; missing?: boolean; onOpen: () => void }) {
  const score = scoreText(a);
  return (
    <button
      class={`${styles.row}${missing ? ` ${styles.rowMissing}` : ''}${a.turnedIn ? ` ${styles.rowDone}` : ''}`}
      onClick={onOpen}
    >
      <span class={styles.rowText}>
        <span class={styles.rowName}>{a.name}</span>
        <span class={styles.rowCourse}>{a.course}</span>
      </span>
      <span class={styles.rowSide}>
        {missing && a.due ? dayLabel(a.due).replace(/^(\w+day), /, '') : ''}
        {!missing && a.turnedIn ? '✓ turned in' : ''}
        {score ? ` ${score}` : ''}
      </span>
    </button>
  );
}

function Details({ a, who, onClose }: { a: Assignment; who: string; onClose: () => void }) {
  const score = scoreText(a);
  const flags = [
    a.missing && 'Missing',
    a.late && 'Late',
    a.incomplete && 'Incomplete',
    a.turnedIn && 'Turned in',
    a.notGraded && 'Not graded',
  ].filter(Boolean);
  return (
    <Modal onClose={onClose} maxWidth={480} label={a.name}>
      <div class={styles.detail}>
        <p class={styles.detailWho}>
          {who} · {a.course}
        </p>
        <h2 class={styles.detailTitle}>{a.name}</h2>
        <dl class={styles.detailList}>
          {a.due && (
            <>
              <dt>Due</dt>
              <dd>{dayLabel(a.due)}</dd>
            </>
          )}
          {a.assigned && (
            <>
              <dt>Assigned</dt>
              <dd>{dayLabel(a.assigned)}</dd>
            </>
          )}
          {score && (
            <>
              <dt>Score</dt>
              <dd>{score}</dd>
            </>
          )}
          {flags.length > 0 && (
            <>
              <dt>Status</dt>
              <dd>{flags.join(' · ')}</dd>
            </>
          )}
        </dl>
        <button class={styles.close} onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
