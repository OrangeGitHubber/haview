import { signal, type Signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { HassEntity } from '../types';
import { haFetch } from './rest';
import { connectionStatus } from './connection';

/**
 * The last 24 hours of on/off-like states, for EnvView's thin history strip
 * (row cards, device popup, room groups). Every strip on screen shares one
 * batched history request, refreshed every 10 minutes; the live state from
 * the websocket finishes the strip up to now, so it never waits for that.
 */

export interface Change {
  t: number;
  s: string;
}

/** what a strip block means: on (accent), open (yellow), alert (red), active (green) */
export type StripKind = 'on' | 'open' | 'alert' | 'ok';

export const STRIP_HOURS = 24;
const REFRESH_MS = 10 * 60_000;
/** ids per request: keeps the URL short */
const CHUNK = 40;

const sigs = new Map<string, Signal<Change[] | undefined>>();
const users = new Map<string, number>();
const fetchedAt = new Map<string, number>();
let debounce: ReturnType<typeof setTimeout> | undefined;
let refresh: ReturnType<typeof setInterval> | undefined;

function sigOf(id: string): Signal<Change[] | undefined> {
  let s = sigs.get(id);
  if (!s) sigs.set(id, (s = signal<Change[] | undefined>(undefined)));
  return s;
}

interface RawItem {
  entity_id?: string;
  state: string;
  last_changed?: string;
}

async function fetchIds(ids: string[]): Promise<void> {
  const start = new Date(Date.now() - STRIP_HOURS * 3_600_000).toISOString();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    let data: RawItem[][];
    try {
      data = await haFetch<RawItem[][]>(
        `/api/history/period/${encodeURIComponent(start)}?filter_entity_id=${encodeURIComponent(
          part.join(','),
        )}&minimal_response&no_attributes`,
      );
    } catch {
      continue; // the next refresh tries again; the strip shows what it has
    }
    const now = Date.now();
    for (const list of data) {
      // minimal_response: only the first item names its entity
      const id = list[0]?.entity_id;
      if (!id) continue;
      const out: Change[] = [];
      for (const it of list) {
        const t = it.last_changed ? Date.parse(it.last_changed) : NaN;
        if (Number.isFinite(t)) out.push({ t, s: it.state });
      }
      sigOf(id).value = out;
      fetchedAt.set(id, now);
    }
    // an entity with no history at all in the window still counts as fetched
    for (const id of part) if (!fetchedAt.has(id)) fetchedAt.set(id, now);
  }
}

function schedule(): void {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    const now = Date.now();
    const due = [...users.keys()].filter(
      (id) => now - (fetchedAt.get(id) ?? 0) > REFRESH_MS - 5000,
    );
    if (due.length && connectionStatus.peek() === 'connected') void fetchIds(due);
  }, 400);
  if (!refresh)
    refresh = setInterval(() => {
      if (!document.hidden && users.size) schedule();
    }, REFRESH_MS);
}

// fetch again once HA is back (the first fetch may have run before it connected)
connectionStatus.subscribe((s) => {
  if (s === 'connected' && users.size) schedule();
});

/** the 24 h of changes of one entity; null id or enabled false = none */
export function useStripHistory(entityId: string | null, enabled = true): Change[] | undefined {
  const on = !!entityId && enabled;
  useEffect(() => {
    if (!on) return;
    const id = entityId!;
    users.set(id, (users.get(id) ?? 0) + 1);
    schedule();
    return () => {
      const n = (users.get(id) ?? 1) - 1;
      if (n > 0) users.set(id, n);
      else users.delete(id);
    };
  }, [entityId, on]);
  return on ? sigOf(entityId!).value : undefined;
}

const OPENINGS = new Set(['door', 'window', 'garage_door', 'opening', 'garage', 'gate']);
const ALERTS = new Set([
  'moisture',
  'smoke',
  'gas',
  'problem',
  'safety',
  'carbon_monoxide',
  'tamper',
  'heat',
  'cold',
]);
const MOVING = new Set(['motion', 'occupancy', 'presence', 'moving', 'vibration', 'sound']);

/**
 * Which colour this entity's strip blocks take, and which states count as
 * "active". null = the entity has no strip (a plain reading such as a
 * temperature: that is what the 24 h line is for).
 */
export function stripKindOf(
  entity: Pick<HassEntity, 'entity_id' | 'attributes'>,
): { kind: StripKind; active: (s: string) => boolean } | null {
  const domain = entity.entity_id.split('.')[0];
  const dc = String(entity.attributes.device_class ?? '');
  const not =
    (...off: string[]) =>
    (s: string) =>
      !off.includes(s) && s !== 'unavailable' && s !== 'unknown';
  switch (domain) {
    case 'light':
    case 'switch':
    case 'input_boolean':
    case 'fan':
    case 'siren':
      return { kind: 'on', active: (s) => s === 'on' };
    case 'media_player':
      return { kind: 'on', active: (s) => s === 'playing' || s === 'paused' };
    case 'climate':
      return { kind: 'on', active: not('off') };
    case 'vacuum':
      return { kind: 'on', active: (s) => s === 'cleaning' || s === 'returning' };
    case 'lock':
      return { kind: 'open', active: not('locked', 'locking') };
    case 'cover':
      return { kind: 'open', active: (s) => s === 'open' || s === 'opening' || s === 'closing' };
    case 'alarm_control_panel':
      return { kind: 'alert', active: (s) => s === 'triggered' };
    case 'person':
    case 'device_tracker':
      return { kind: 'ok', active: (s) => s === 'home' };
    case 'binary_sensor':
      if (OPENINGS.has(dc)) return { kind: 'open', active: (s) => s === 'on' };
      if (ALERTS.has(dc)) return { kind: 'alert', active: (s) => s === 'on' };
      if (MOVING.has(dc)) return { kind: 'ok', active: (s) => s === 'on' };
      return { kind: 'on', active: (s) => s === 'on' };
    default:
      return null;
  }
}

/**
 * The window cut into `n` equal blocks: each the strip kind when the entity
 * was active at any moment in it, else null. `live` (the current state)
 * runs from its own change time to now.
 */
export function stripBlocks(
  changes: Change[] | undefined,
  live: HassEntity | undefined,
  n: number,
  now = Date.now(),
): (StripKind | null)[] {
  const out: (StripKind | null)[] = new Array(n).fill(null);
  if (!live) return out;
  const def = stripKindOf(live);
  if (!def) return out;
  const start = now - STRIP_HOURS * 3_600_000;
  const span = (now - start) / n;
  const list = [...(changes ?? [])];
  const liveT = Date.parse(live.last_changed);
  const lastT = list.length ? list[list.length - 1].t : -Infinity;
  // the live state always ends the strip (history may lag behind it)
  if (!list.length) list.push({ t: start, s: live.state });
  else if (list[list.length - 1].s !== live.state)
    list.push({ t: Math.max(Number.isFinite(liveT) ? liveT : now, lastT, start), s: live.state });
  for (let i = 0; i < list.length; i++) {
    if (!def.active(list[i].s)) continue;
    const a = Math.max(list[i].t, start);
    const b = Math.min(list[i + 1]?.t ?? now, now);
    if (b < a) continue;
    const from = Math.max(0, Math.floor((a - start) / span));
    const to = Math.min(n - 1, Math.floor((b - start - 1) / span));
    for (let k = from; k <= Math.max(from, to) && k < n; k++) out[k] = def.kind;
  }
  return out;
}

/** how long it was active today and how often it went active (popup facts) */
export function stripFacts(
  changes: Change[] | undefined,
  live: HassEntity | undefined,
  now = Date.now(),
): { activeMs: number; times: number } | null {
  if (!live) return null;
  const def = stripKindOf(live);
  if (!def) return null;
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const from = midnight.getTime();
  const list = [...(changes ?? [])];
  const liveT = Date.parse(live.last_changed);
  if (!list.length || list[list.length - 1].s !== live.state)
    list.push({
      t: Math.max(Number.isFinite(liveT) ? liveT : now, list[list.length - 1]?.t ?? -Infinity),
      s: live.state,
    });
  let activeMs = 0;
  let times = 0;
  for (let i = 0; i < list.length; i++) {
    const on = def.active(list[i].s);
    const a = Math.max(list[i].t, from);
    const b = Math.min(list[i + 1]?.t ?? now, now);
    if (on && b > a) activeMs += b - a;
    const wasOn = i > 0 && def.active(list[i - 1].s);
    if (on && !wasOn && list[i].t >= from && i > 0) times++;
  }
  return { activeMs, times };
}
