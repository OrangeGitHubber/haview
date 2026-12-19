import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { HassEntity } from '../types';
import { displayName } from '../names';
import { haFetch } from './rest';
import { useEntitiesByDomain } from './entities';

/**
 * Which robot vacuums are stuck or need a hand: the header pill, the Robot
 * vacuums widget and the vacuum popup all use this one answer.
 *
 * A Roomba says so itself (state `error`, with an `error` text). Shark never
 * does: its integration leaves the state at cleaning, paused or stopped and
 * only sets `last_error_code`, and that code can stay behind after the problem
 * was solved. So a reported problem only counts while the vacuum is
 *   - paused or stopped away from its dock, or
 *   - still "cleaning" or "going home", when the problem was not there yet as
 *     that began (looked up once in HA's history).
 * On the dock nothing needs a hand, so the pill goes away by itself there, and
 * as soon as the vacuum is moving again.
 */

/** what it reports as wrong, in its own words; null = nothing */
export function complaintOf(a: Record<string, unknown> | undefined): string | null {
  if (!a) return null;
  const word = (v: unknown) =>
    typeof v === 'string' && v.trim() && !/^(none|no[ _]?errors?|ok|ready)$/i.test(v.trim())
      ? v.trim()
      : null;
  const last = Number(a.last_error_code);
  return (
    word(a.error) ?? word(a.error_message) ?? (last > 0 ? word(a.last_error_message) : null)
  );
}

/** a nearly empty battery is why it drives home: no hand needed while it does */
const LOW_BATTERY = /battery.*(low|charg)|low battery|charge battery/i;
const STILL = new Set(['paused', 'idle', 'off', 'stopped']);
const MOVING = new Set(['cleaning', 'on', 'returning']);

/* ---------- was the problem there when it set off? ---------- */

/** per "entity|last_changed": what it reported at the moment this state began */
const atStart = signal<Record<string, string | null>>({});
const asked = new Set<string>();
const RETRY_MS = 60_000;

const momentOf = (e: HassEntity) => `${e.entity_id}|${e.last_changed}`;

/** does answering for this vacuum take a look at the history? */
function wantsStart(e: HassEntity): boolean {
  if (!MOVING.has(e.state)) return false;
  const c = complaintOf(e.attributes);
  return !!c && !LOW_BATTERY.test(c);
}

async function lookUpStart(e: HassEntity): Promise<void> {
  const key = momentOf(e);
  if (asked.has(key)) return;
  asked.add(key);
  const from = Date.parse(e.last_changed);
  try {
    const data = await haFetch<{ state: string; attributes?: Record<string, unknown> }[][]>(
      `/api/history/period/${encodeURIComponent(new Date(from).toISOString())}?filter_entity_id=${encodeURIComponent(
        e.entity_id,
      )}&end_time=${encodeURIComponent(new Date(from + 1000).toISOString())}&significant_changes_only=0`,
    );
    // the last one of that second is the state it changed into
    const rows = data[0] ?? [];
    const first = rows[rows.length - 1];
    if (first?.state !== e.state) throw new Error('not recorded yet');
    atStart.value = { ...atStart.value, [key]: complaintOf(first.attributes) };
  } catch {
    // not in the history (yet): say nothing, and look again in a while
    setTimeout(() => asked.delete(key), RETRY_MS);
  }
}

/** keeps `atStart` filled for these vacuums */
export function useStartLookup(list: (HassEntity | undefined)[]): void {
  const want = list.filter((e): e is HassEntity => !!e && wantsStart(e));
  const key = want.map(momentOf).join(',');
  useEffect(() => {
    if (!key) return;
    const look = () => want.forEach((e) => void lookUpStart(e));
    look();
    const t = setInterval(look, RETRY_MS + 1000);
    return () => clearInterval(t);
  }, [key]);
}

/* ---------- the answer ---------- */

export interface VacuumHelp {
  /** in the vacuum's own words; null = it only says something is wrong */
  problem: string | null;
}

/** does it need a hand right now? (callers keep useStartLookup going) */
export function helpOf(e: HassEntity | undefined): VacuumHelp | null {
  if (!e) return null;
  const complaint = complaintOf(e.attributes);
  if (e.state === 'error') return { problem: complaint ?? statusText(e) };
  if (!complaint) return null;
  if (STILL.has(e.state)) return { problem: complaint };
  if (wantsStart(e)) {
    const before = atStart.value[momentOf(e)];
    if (before !== undefined && before !== complaint) return { problem: complaint };
  }
  return null;
}

function statusText(e: HassEntity): string | null {
  const s = e.attributes.status;
  return typeof s === 'string' && s.trim() && !/^error$/i.test(s.trim()) ? s.trim() : null;
}

/* ---------- the header pill ---------- */

const CLEARED_KEY = 'haview.vacuumPillCleared';

/** vacuum → the `last_changed` the pill was cleared at, on this screen. HA's
    own time, so a tablet with a wrong clock doesn't matter. */
type Cleared = Record<string, string>;

function readCleared(): Cleared {
  try {
    const v = JSON.parse(localStorage.getItem(CLEARED_KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Cleared) : {};
  } catch {
    return {};
  }
}

const cleared = signal<Cleared>(readCleared());

function writeCleared(next: Cleared): void {
  cleared.value = next;
  try {
    localStorage.setItem(CLEARED_KEY, JSON.stringify(next));
  } catch {
    /* private mode: cleared until reload */
  }
}

export interface StuckVacuum {
  entityId: string;
  name: string;
  problem: string | null;
  /** when it got into this state */
  since: number;
  entity: HassEntity;
}

/** "Clear": the pill leaves this screen until the vacuum has been helped and
    gets into trouble again */
export function clearVacuumPill(list: StuckVacuum[]): void {
  const next = { ...cleared.value };
  for (const v of list) next[v.entityId] = v.entity.last_changed;
  writeCleared(next);
}

const isCleared = (e: HassEntity) => {
  const at = Date.parse(cleared.value[e.entity_id] ?? '');
  return Number.isFinite(at) && at >= Date.parse(e.last_changed);
};

/** vacuums whose cleared trouble this screen has been watching since */
const watching = new Set<string>();

/** the vacuums that need a hand, without the ones cleared on this screen */
export function useStuckVacuums(): StuckVacuum[] {
  const all = useEntitiesByDomain('vacuum').value;
  useStartLookup(all);
  const marks = cleared.value;
  const stuck = all.filter((e) => helpOf(e));
  const key = all.map((e) => `${e.entity_id}=${e.state}@${e.last_changed}${helpOf(e) ? '!' : ''}`).join(',');

  useEffect(() => {
    const next = { ...marks };
    let changed = false;
    for (const e of all) {
      const id = e.entity_id;
      if (!next[id] || e.state === 'unavailable' || e.state === 'unknown') continue;
      if (!helpOf(e)) {
        // it was helped: the next time counts again
        watching.delete(id);
        delete next[id];
        changed = true;
      } else if (isCleared(e)) {
        watching.add(id);
      } else if (watching.has(id)) {
        // still the same trouble (stuck → stopped, or HA restarted): stays cleared
        next[id] = e.last_changed;
        changed = true;
      }
    }
    if (changed) writeCleared(next);
  }, [key, marks]);

  return stuck
    .filter((e) => !isCleared(e) && !watching.has(e.entity_id))
    .map((e) => ({
      entityId: e.entity_id,
      name: displayName(e, e.entity_id),
      problem: helpOf(e)!.problem,
      since: Date.parse(e.last_changed),
      entity: e,
    }));
}
