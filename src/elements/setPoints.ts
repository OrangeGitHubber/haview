import { signal } from '@preact/signals';
import type { HassEntity } from '../lib/types';
import { callSvc } from '../lib/ha/service';
import { useEntity } from '../lib/ha/entities';
import { deg, stepOf, targetsOf } from './thermostatModel';

/**
 * Changing a thermostat's set points with the − / + buttons.
 *
 * Taps add up here first and go out as ONE call shortly after the last tap.
 * Sending every tap went wrong in two ways: quick taps were all counted from
 * the same old value (HA needs ~0.4 s to show a change), and an ecobee that is
 * still working on one change drops the next. It also answers with its OLD
 * values first and needs up to 8 s to settle, so until then the screen keeps
 * showing what was picked. Then the thermostat's own values are compared with
 * it: sent once more if they differ, and said so if they still do.
 *
 * Kept outside the popup, so a change is sent and checked after it closes.
 */

export interface SetPoints {
  temp?: number;
  low?: number;
  high?: number;
}

/** edit = taps coming in, sent = waiting for the thermostat, set = it has them,
    refused = it ended up on something else, twice */
export type SetStage = 'edit' | 'sent' | 'set' | 'refused';

export interface PendingSet {
  want: SetPoints;
  stage: SetStage;
  tries: number;
  /** ecobee comfort select, read again after a change (a hold turns it "unknown") */
  comfort?: string;
}

const SEND_AFTER = 900;
const SETTLE = 9_000;
const NOTE = { set: 20_000, refused: 30_000 };

const pending = signal<Record<string, PendingSet>>({});
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function put(id: string, p: PendingSet | null, next?: () => void, ms = 0): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const all = { ...pending.peek() };
  if (p) all[id] = p;
  else delete all[id];
  pending.value = all;
  if (next) timers.set(id, setTimeout(next, ms));
}

/** the change under way for a thermostat (subscribes the caller) */
export function pendingSetOf(id: string): PendingSet | undefined {
  return pending.value[id];
}

/** a set point changed by hand just now: the thermostat is on a hold, even
    while its comfort setting still reads Home */
export function justHeld(id: string): boolean {
  const p = pending.value[id];
  return !!p && p.stage !== 'refused';
}

/** drop it: another control (mode, comfort, Resume schedule) took over */
export function forgetSet(id: string): void {
  if (pending.peek()[id]) put(id, null);
}

/** the entity with the picked set points instead of its own, while they're on their way */
export function withPicked(e: HassEntity): HassEntity {
  const p = pending.value[e.entity_id];
  if (!p || p.stage === 'set' || p.stage === 'refused' || !fits(p.want, e)) return e;
  const a = { ...e.attributes };
  if (p.want.temp !== undefined) a.temperature = p.want.temp;
  else Object.assign(a, { target_temp_low: p.want.low, target_temp_high: p.want.high });
  return { ...e, attributes: a };
}

export function pointsText(s: SetPoints): string {
  return s.temp !== undefined
    ? deg(s.temp)
    : `${deg(s.low).slice(0, -1)}–${deg(s.high)}`;
}

/** same kind of set point as the thermostat has now (one, or heat + cool) */
function fits(s: SetPoints, e: HassEntity): boolean {
  const t = targetsOf(e);
  if (e.state === 'off') return false;
  const range = t.low !== null && t.high !== null;
  return s.temp !== undefined ? !range && t.single !== null : range;
}

function same(s: SetPoints, e: HassEntity): boolean {
  const t = targetsOf(e);
  const near = (a: number | undefined, b: number | null) =>
    a === undefined || (b !== null && Math.abs(a - b) < stepOf(e) / 2);
  return near(s.temp, t.single) && near(s.low, t.low) && near(s.high, t.high);
}

/**
 * The least room between heat and cool. An ecobee keeps its own "Heat/Cool min
 * delta" (5 °F unless changed on the unit) and moves the other set point when
 * they get closer. HomeKit doesn't report it, so 5 °F is assumed, or less when
 * the unit is on less right now.
 */
export function gapOf(e: HassEntity, ecobee: boolean): number {
  const step = stepOf(e);
  if (!ecobee) return step;
  const rule = String(e.attributes.temperature_unit ?? '').includes('C') ? 2.5 : 5;
  const { low, high } = targetsOf(e);
  const now = low !== null && high !== null ? high - low : rule;
  return Math.max(step, Math.min(rule, now));
}

const round = (t: number) => Math.round(t * 10) / 10;

/** one tap on − or + (dir -1 / 1); `e` is the thermostat's live entity */
export function nudge(
  e: HassEntity,
  which: 'temp' | 'low' | 'high',
  dir: 1 | -1,
  gap: number,
  comfort?: string,
): void {
  const id = e.entity_id;
  const p = pending.peek()[id];
  const t = targetsOf(e);
  const going = p && (p.stage === 'edit' || p.stage === 'sent') && fits(p.want, e) ? p.want : null;
  const step = stepOf(e) * dir;
  const lim = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const min = lim(e.attributes.min_temp, -Infinity);
  const max = lim(e.attributes.max_temp, Infinity);
  const clamp = (v: number, a: number, b: number) => round(Math.min(b, Math.max(a, v)));

  let want: SetPoints;
  if (which === 'temp') {
    const from = going?.temp ?? t.single;
    if (from === null) return;
    want = { temp: clamp(from + step, min, max) };
  } else {
    const low = going?.low ?? t.low;
    const high = going?.high ?? t.high;
    if (low === null || high === null) return;
    // the one that was tapped wins, the other makes room
    if (which === 'low') {
      const v = clamp(low + step, min, max - gap);
      want = { low: v, high: round(Math.max(high, v + gap)) };
    } else {
      const v = clamp(high + step, min + gap, max);
      want = { low: round(Math.min(low, v - gap)), high: v };
    }
  }
  put(id, { want, stage: 'edit', tries: 0, comfort }, () => send(id), SEND_AFTER);
}

function send(id: string): void {
  const p = pending.peek()[id];
  if (!p) return;
  const data: Record<string, unknown> =
    p.want.temp !== undefined
      ? { temperature: p.want.temp }
      : { target_temp_low: p.want.low, target_temp_high: p.want.high };
  put(id, { ...p, stage: 'sent', tries: p.tries + 1 }, () => check(id), SETTLE);
  void callSvc('climate', 'set_temperature', data, { entity_id: id }).then(() => {
    if (p.comfort)
      void callSvc('homeassistant', 'update_entity', undefined, { entity_id: p.comfort });
  });
}

function check(id: string): void {
  const p = pending.peek()[id];
  const e = useEntity(id).peek();
  if (!p) return;
  const done = () => put(id, null);
  if (!e || !fits(p.want, e)) return done(); // mode changed or gone meanwhile
  if (same(p.want, e)) return put(id, { ...p, stage: 'set' }, done, NOTE.set);
  if (p.tries < 2) return send(id);
  put(id, { ...p, stage: 'refused' }, done, NOTE.refused);
}
