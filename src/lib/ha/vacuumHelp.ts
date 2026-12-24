import { storageKey } from '../base';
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

/** vacuum → the `since` a pill was cleared for, on this screen */
type Cleared = Record<string, string>;

function clearedStore(name: string) {
  const key = storageKey(name);
  const read = (): Cleared => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Cleared) : {};
    } catch {
      return {};
    }
  };
  const marks = signal<Cleared>(read());
  const clear = (list: StuckVacuum[]): void => {
    const next = { ...marks.value };
    for (const v of list) next[v.entityId] = v.since;
    marks.value = next;
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* private mode: cleared until reload */
    }
  };
  return { marks, clear };
}

const helpCleared = clearedStore('haview.vacuumPillCleared');
const binCleared = clearedStore('haview.vacuumBinPillCleared');

export interface StuckVacuum {
  entityId: string;
  name: string;
  problem: string | null;
  /** when it began */
  since: string;
}

/** "Clear": the pill leaves this screen until the vacuum has been helped and
    gets into trouble again (HA then gives a new `since`) */
export const clearVacuumPill = helpCleared.clear;

/** the vacuums that need a hand, without the ones cleared on this screen */
export function useStuckVacuums(): StuckVacuum[] {
  const marks = helpCleared.marks.value;
  return useEntitiesByDomain('vacuum').value.flatMap((e) => {
    const help = helpOf(e);
    if (!help || marks[e.entity_id] === help.since) return [];
    return [{ entityId: e.entity_id, name: displayName(e, e.entity_id), ...help }];
  });
}

/* ---------- the "empty the bin" pill ---------- */

/** "Clear" on the bin pill: off this screen until the bin was emptied and is
    full again (or Home Assistant restarted: that gives the sensor a new time) */
export const clearBinPill = binCleared.clear;

/**
 * The vacuums whose bin is full, without the ones cleared on this screen:
 * `binary_sensor.<vacuum>_bin_full`, the vacuum's own sensor. A Roomba only
 * knows full or not full, and calls it empty once the bin was out and back in.
 */
export function useFullBins(): StuckVacuum[] {
  const marks = binCleared.marks.value;
  return useEntitiesByDomain('vacuum').value.flatMap((e) => {
    const key = e.entity_id.slice(e.entity_id.indexOf('.') + 1);
    const s = useEntity(`binary_sensor.${key}_bin_full`).value;
    if (s?.state !== 'on' || marks[e.entity_id] === s.last_changed) return [];
    return [
      {
        entityId: e.entity_id,
        name: displayName(e, e.entity_id),
        problem: 'The bin is full',
        since: s.last_changed,
      },
    ];
  });
}
