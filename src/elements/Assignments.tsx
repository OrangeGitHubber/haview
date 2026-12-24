import { at } from '../lib/base';
import { openSettings } from '../views/settings/openSettings';
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { Modal } from '../components/Modal';
import styles from './assignments.module.css';
import el from './elements.module.css';
import { TitleIcon } from './TitleIcon';

/**
 * "Assignments": school work from Infinite Campus (Campus Parent), one column
 * per student, with three tabs:
 *  - Due: missing work first (red), then what's due today, tomorrow and the
 *    next days (graded work drops off unless kept)
 *  - Grades: every course's current grade for this term; tap for its scores
 *  - Recent: work a teacher scored lately, newest first
 * Data comes from the haview server (server/campus.mjs), which holds the
 * parent login.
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
  /** the tab shown first (default 'due') */
  view?: AssignmentsView;
  /** days back for the Recent tab (default 7) */
  recentDays?: number;
}

export type AssignmentsView = 'due' | 'grades' | 'recent';
export const VIEWS: { id: AssignmentsView; label: string }[] = [
  { id: 'due', label: 'Due' },
  { id: 'grades', label: 'Grades' },
  { id: 'recent', label: 'Recent' },
];
export const DEFAULT_RECENT_DAYS = 7;

export function recentDaysOf(o: AssignmentsOptions): number {
  const d = Number(o.recentDays);
  return Number.isFinite(d) && d >= 1 ? Math.min(Math.round(d), 21) : DEFAULT_RECENT_DAYS;
}

export const DEFAULT_DAYS = 7;
const POLL_MS = 10 * 60 * 1000;

export interface Assignment {
  id: string;
  name: string;
  course: string;
  due: string | null;
  assigned: string | null;
  /** when the score last changed (ISO) */
  scored?: string | null;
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

export interface Grade {
  course: string;
  teacher: string;
  term: string;
  task: string;
  score: unknown;
  percent: number | null;
  points: number | null;
  total: number | null;
  updated: string | null;
}

export interface Student {
  id: string;
  name: string;
  assignments: Assignment[];
  /** null when Infinite Campus didn't send grades */
  grades?: Grade[] | null;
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
        const r = await fetch(at('/campus/assignments'), { cache: 'no-store' });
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

function pctOf(x: { percent: number | null; points: number | null; total: number | null }) {
  if (x.percent != null) return x.percent;
  if (x.points != null && x.total) return (x.points / x.total) * 100;
  return null;
}

/** A ≥ 90 good, B ≥ 80 ok, C ≥ 70 watch, below that low */
function band(pct: number | null): string {
  if (pct == null) return '';
  return pct >= 90 ? styles.gA : pct >= 80 ? styles.gB : pct >= 70 ? styles.gC : styles.gD;
}

/** a score change as a local YYYY-MM-DD */
function scoredDay(a: Assignment): string | null {
  if (!a.scored) return null;
  const d = new Date(a.scored);
  if (Number.isNaN(d.getTime())) return a.scored.slice(0, 10);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** work scored in the last n days, newest first */
export function recentFor(s: Student, n: number): Assignment[] {
  const from = dayKey(-(n - 1));
  return s.assignments
    .filter((a) => graded(a) && (scoredDay(a) ?? '') >= from)
    .sort((a, b) => String(b.scored).localeCompare(String(a.scored)));
}

function shortDay(key: string): string {
  if (key === dayKey(0)) return 'Today';
  if (key === dayKey(-1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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
  const [course, setCourse] = useState<{ g: Grade; s: Student } | null>(null);
  const [view, setView] = useState<AssignmentsView>(o.view ?? 'due');
  // the settings' first tab changed: follow it
  useEffect(() => setView(o.view ?? 'due'), [o.view]);
  const recentDays = recentDaysOf(o);
  // re-render at midnight-ish so "Today"/"Tomorrow" stay right
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const shell = (body: ComponentChildren, note?: string) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={el.graphHead}>
        <span class={el.titleRow}>
          <TitleIcon name="school" />
          <span class={`${el.name} card-title`} data-fit-ignore>
            {title}
          </span>
        </span>
        {note && <span class={styles.note}>{note}</span>}
        {load.state === 'ok' && (
          <div class={`${el.seg} ${styles.tabs}`} role="tablist">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                role="tab"
                aria-selected={view === v.id}
                class={`${el.segBtn}${view === v.id ? ` ${el.segOn}` : ''}`}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {body}
    </div>
  );

  if (load.state === 'off') {
    return shell(
      <p class={styles.msg}>
        Infinite Campus is not connected.{' '}
        <button type="button" class={styles.linkBtn} onClick={() => openSettings('connections')}>
          Connect it in Settings → Connections
        </button>
        .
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
            if (view === 'grades')
              return <GradesCol key={s.id} s={s} onOpen={(g) => setCourse({ g, s })} />;
            if (view === 'recent')
              return (
                <RecentCol
                  key={s.id}
                  s={s}
                  days={recentDays}
                  onOpen={(a) => setOpen({ a, who: s.name })}
                />
              );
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
      {course && (
        <CourseDetails
          g={course.g}
          s={course.s}
          onClose={() => setCourse(null)}
          onOpen={(a) => {
            setCourse(null);
            setOpen({ a, who: course.s.name });
          }}
        />
      )}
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
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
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
      </div>
    </Modal>
  );
}

function gradeText(g: Grade): string {
  const pct = pctOf(g);
  const sc = g.score != null && g.score !== '' ? String(g.score) : '';
  // a letter grade with its percent; a number score is already the percent
  if (sc && !/^\d+(\.\d+)?$/.test(sc)) return pct != null ? `${sc} · ${Math.round(pct)}%` : sc;
  return pct != null ? `${Math.round(pct * 10) / 10}%` : sc;
}

function GradesCol({ s, onOpen }: { s: Student; onOpen: (g: Grade) => void }) {
  const grades = s.grades ?? [];
  const pcts = grades.map(pctOf).filter((p): p is number => p != null);
  const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
  return (
    <section class={styles.col}>
      <header class={styles.colHead}>
        <span class={styles.student}>{s.name}</span>
        {grades[0]?.term && <span class={styles.chip}>{grades[0].term}</span>}
        {avg != null && (
          <span class={`${styles.chip} ${band(avg)}`} title="Average of the course grades">
            avg {Math.round(avg)}%
          </span>
        )}
      </header>
      <div class={styles.list}>
        {s.grades == null && <p class={styles.clear}>Grades are not available right now</p>}
        {s.grades && grades.length === 0 && <p class={styles.clear}>No grades yet this term</p>}
        {grades.map((g) => {
          const pct = pctOf(g);
          return (
            <button key={g.course} class={styles.row} onClick={() => onOpen(g)}>
              <span class={styles.rowText}>
                <span class={styles.rowName}>{g.course}</span>
                <span class={styles.rowCourse}>{g.teacher || g.task}</span>
              </span>
              <span class={`${styles.grade} ${band(pct)}`}>{gradeText(g) || '–'}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function RecentCol({
  s,
  days,
  onOpen,
}: {
  s: Student;
  days: number;
  onOpen: (a: Assignment) => void;
}) {
  const list = recentFor(s, days);
  let lastDay = '';
  return (
    <section class={styles.col}>
      <header class={styles.colHead}>
        <span class={styles.student}>{s.name}</span>
        <span class={styles.chip}>{list.length} graded</span>
      </header>
      <div class={styles.list}>
        {list.length === 0 && (
          <p class={styles.clear}>
            Nothing graded in the last {days === 1 ? 'day' : `${days} days`}
          </p>
        )}
        {list.map((a) => {
          const day = scoredDay(a) ?? '';
          const head = day !== lastDay;
          lastDay = day;
          const pct = pctOf(a);
          return (
            <div key={a.id}>
              {head && <h4 class={styles.day}>{shortDay(day)}</h4>}
              <button class={styles.row} onClick={() => onOpen(a)}>
                <span class={styles.rowText}>
                  <span class={styles.rowName}>{a.name}</span>
                  <span class={styles.rowCourse}>{a.course}</span>
                </span>
                <span class={`${styles.grade} ${band(pct)}`}>
                  {scoreText(a)}
                  {pct != null && a.points != null && (
                    <small class={styles.gradePct}> {Math.round(pct)}%</small>
                  )}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function CourseDetails({
  g,
  s,
  onClose,
  onOpen,
}: {
  g: Grade;
  s: Student;
  onClose: () => void;
  onOpen: (a: Assignment) => void;
}) {
  const work = s.assignments
    .filter((a) => a.course === g.course && graded(a))
    .sort((a, b) => String(b.scored ?? b.due).localeCompare(String(a.scored ?? a.due)));
  const pct = pctOf(g);
  return (
    <Modal onClose={onClose} maxWidth={520} label={g.course}>
      <div class={styles.detail}>
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <p class={styles.detailWho}>
          {s.name} · {g.term} {g.task ? `· ${g.task}` : ''}
        </p>
        <h2 class={styles.detailTitle}>{g.course}</h2>
        <dl class={styles.detailList}>
          <dt>Grade</dt>
          <dd class={band(pct)}>{gradeText(g) || '–'}</dd>
          {g.points != null && g.total != null && (
            <>
              <dt>Points</dt>
              <dd>
                {g.points} of {g.total}
              </dd>
            </>
          )}
          {g.teacher && (
            <>
              <dt>Teacher</dt>
              <dd>{g.teacher}</dd>
            </>
          )}
        </dl>
        {work.length > 0 && (
          <>
            <h4 class={styles.day}>Scores (last 3 weeks)</h4>
            <div class={styles.courseList}>
              {work.map((a) => (
                <button key={a.id} class={styles.row} onClick={() => onOpen(a)}>
                  <span class={styles.rowText}>
                    <span class={styles.rowName}>{a.name}</span>
                    <span class={styles.rowCourse}>{a.due ? `due ${shortDay(a.due)}` : ''}</span>
                  </span>
                  <span class={`${styles.grade} ${band(pctOf(a))}`}>{scoreText(a)}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
