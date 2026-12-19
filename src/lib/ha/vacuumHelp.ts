import { signal } from '@preact/signals';
import type { HassEntity } from '../types';
import { displayName } from '../names';
import { useEntitiesByDomain, useEntity } from './entities';

/**
 * Which robot vacuums are stuck or need a hand: the header pill, the Robot
 * vacuums widget and the vacuum popup all use this one answer.
 *
 * Home Assistant decides it, not haview: `binary_sensor.<vacuum>_needs_help`
 * (HA package robot_vacuum_help) is on while the vacuum needs a hand, with
 * what is wrong in `problem` and since when in `since`. The Alexa and Slack
 * automations read the same sensor, so a new rule goes there.
 * A vacuum without that sensor only counts while it reports `error` itself.
 */

export interface VacuumHelp {
  /** what is wrong; null = only that something is */
  problem: string | null;
  /** when it began, as HA says it; also tells one time from the next */
  since: string;
}

const word = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** what the vacuum itself reports as wrong right now (`error`); null = nothing */
export function complaintOf(a: Record<string, unknown> | undefined): string | null {
  const w = word(a?.error) ?? word(a?.error_message);
  return w && !/^(none|no[ _]?errors?|ok|ready)$/i.test(w) ? w : null;
}

/** does it need a hand right now? (reads a signal: call it while rendering) */
export function helpOf(e: HassEntity | undefined): VacuumHelp | null {
  if (!e) return null;
  const key = e.entity_id.slice(e.entity_id.indexOf('.') + 1);
  const s = useEntity(`binary_sensor.${key}_needs_help`).value;
  if (s?.state === 'on')
    return { problem: word(s.attributes.problem), since: word(s.attributes.since) ?? s.last_changed };
  if (s?.state === 'off' || e.state !== 'error') return null;
  const status = word(e.attributes.status);
  return {
    problem: complaintOf(e.attributes) ?? (status && !/^error$/i.test(status) ? status : null),
    since: e.last_changed,
  };
}

/* ---------- the header pill ---------- */

const CLEARED_KEY = 'haview.vacuumPillCleared';

/** vacuum → the `since` the pill was cleared for, on this screen */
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
  /** when it began */
  since: string;
}

/** "Clear": the pill leaves this screen until the vacuum has been helped and
    gets into trouble again (HA then gives a new `since`) */
export function clearVacuumPill(list: StuckVacuum[]): void {
  const next = { ...cleared.value };
  for (const v of list) next[v.entityId] = v.since;
  writeCleared(next);
}

/** the vacuums that need a hand, without the ones cleared on this screen */
export function useStuckVacuums(): StuckVacuum[] {
  const marks = cleared.value;
  return useEntitiesByDomain('vacuum').value.flatMap((e) => {
    const help = helpOf(e);
    if (!help || marks[e.entity_id] === help.since) return [];
    return [{ entityId: e.entity_id, name: displayName(e, e.entity_id), ...help }];
  });
}
