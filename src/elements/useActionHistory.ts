import { useEffect, useState } from 'preact/hooks';
import { haFetch } from '../lib/ha/rest';
import { connectionStatus } from '../lib/ha/connection';
import type { HassEntity } from '../lib/types';
import { actionOf, type Action, type ActionSpan } from './thermostatModel';

interface RawItem {
  state: string;
  attributes?: Record<string, unknown>;
  last_updated?: string;
  last_changed?: string;
}

const REFRESH_MS = 5 * 60_000;
/** a week of history is big (about 1 MB per thermostat): ask less often */
const REFRESH_LONG_MS = 30 * 60_000;
/** last fetch per entity and window, so a page switch draws the strip at once */
const cache = new Map<string, { at: number; spans: ActionSpan[] }>();
const keyOf = (id: string, hours: number) => `${id}|${hours}`;

/** has this thermostat's history been read yet? (until then the hook only knows the live state) */
export const historyReady = (id: string, hours = 24): boolean => cache.has(keyOf(id, hours));

/** one thermostat's actions from `start` to now, from HA's history */
export async function fetchActionSpans(id: string, start: number): Promise<ActionSpan[]> {
  // end_time matters: without it HA answers with one day only, however far back the start is
  const data = await haFetch<RawItem[][]>(
    `/api/history/period/${encodeURIComponent(new Date(start).toISOString())}` +
      `?filter_entity_id=${encodeURIComponent(id)}&end_time=${encodeURIComponent(new Date().toISOString())}`,
  );
  const out: ActionSpan[] = [];
  for (const it of data[0] ?? []) {
    const t = Date.parse(it.last_updated ?? it.last_changed ?? '');
    if (!Number.isFinite(t)) continue;
    const action = actionOf({
      entity_id: id,
      state: it.state,
      attributes: it.attributes ?? {},
    } as HassEntity);
    const s = Math.max(t, start);
    const prev = out[out.length - 1];
    if (prev) prev.end = s;
    if (prev && prev.action === action) continue;
    out.push({ start: s, end: s, action });
  }
  return out;
}

/**
 * What a thermostat did over the last `hours` hours (heating, cooling, fan
 * only, idle…) as spans. hvac_action is an attribute, so this asks HA for the
 * history WITH attributes (no minimal_response) and reads every update. The
 * live state extends the last span up to now.
 */
export function useActionHistory(entity: HassEntity | undefined, hours = 24): ActionSpan[] {
  const id = entity?.entity_id ?? '';
  const key = keyOf(id, hours);
  const [spans, setSpans] = useState<ActionSpan[]>(() => cache.get(key)?.spans ?? []);

  useEffect(() => {
    if (!id) return;
    let disposed = false;
    const every = hours > 24 ? REFRESH_LONG_MS : REFRESH_MS;
    const fetchIt = async () => {
      try {
        const out = await fetchActionSpans(id, Date.now() - hours * 3_600_000);
        cache.set(key, { at: Date.now(), spans: out });
        if (!disposed) setSpans(out);
      } catch {
        /* keep what we have; the strip just stays as it was */
      }
    };
    const cached = cache.get(key);
    if (cached) setSpans(cached.spans);
    if (!cached || Date.now() - cached.at > every / 2) void fetchIt();
    const timer = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') void fetchIt();
    }, every);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [id, hours]);

  // the live state carries the strip up to now (and starts a new span on a change)
  const now = Date.now();
  const live: Action = actionOf(entity);
  if (!spans.length) return entity ? [{ start: now - hours * 3_600_000, end: now, action: live }] : [];
  const out = spans.map((s) => ({ ...s }));
  const last = out[out.length - 1];
  if (last.action === live) last.end = now;
  else {
    // changed since the fetch: the attribute change is the state's last_updated
    const changed = Date.parse(entity?.last_updated ?? '');
    const from = Math.min(now, Math.max(last.start, Number.isFinite(changed) ? changed : now));
    last.end = from;
    out.push({ start: from, end: now, action: live });
  }
  return out;
}
