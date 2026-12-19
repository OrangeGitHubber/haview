import { useEffect, useState } from 'preact/hooks';
import { haFetch } from '../lib/ha/rest';
import { connectionStatus } from '../lib/ha/connection';
import { addDays, startOfDay } from '../lib/datetime';
import type { HassEntity } from '../lib/types';
import { cleansOf, daysOf, type Clean, type Day, type StateItem } from './vacuumModel';

const DAYS = 7;
const REFRESH_MS = 10 * 60_000;
/** HA writes a state change to its history a moment later */
const SETTLE_MS = 6_000;
/** last fetch per entity, so a page switch draws the week at once */
const cache = new Map<string, { at: number; items: StateItem[] }>();

export interface CleanHistory {
  /** false until HA has answered once */
  loaded: boolean;
  /** HA could see it at some point on the first of these days: no cleans then means none */
  whole: boolean;
  cleans: Clean[];
  days: Day[];
}

/**
 * The vacuum's cleans of the last 7 days, from HA's history (states only: a
 * vacuum changes state a few times a day, so this is tiny). The live state
 * carries it up to now.
 */
export function useCleanHistory(entity: HassEntity | undefined): CleanHistory {
  const id = entity?.entity_id ?? '';
  const [items, setItems] = useState<StateItem[] | null>(() => cache.get(id)?.items ?? null);
  const state = entity?.state;

  useEffect(() => {
    if (!id) return;
    let disposed = false;
    const fetchIt = async () => {
      try {
        const start = addDays(startOfDay(), 1 - DAYS);
        const data = await haFetch<{ state: string; last_changed?: string }[][]>(
          `/api/history/period/${encodeURIComponent(start.toISOString())}?filter_entity_id=${encodeURIComponent(
            id,
          )}&end_time=${encodeURIComponent(new Date().toISOString())}&minimal_response&no_attributes`,
        );
        const out: StateItem[] = [];
        for (const it of data[0] ?? []) {
          const t = Date.parse(it.last_changed ?? '');
          if (Number.isFinite(t)) out.push({ t, s: it.state });
        }
        cache.set(id, { at: Date.now(), items: out });
        if (!disposed) setItems(out);
      } catch {
        /* keep what we have */
      }
    };
    const cached = cache.get(id);
    setItems(cached?.items ?? null);
    if (!cached || Date.now() - cached.at > REFRESH_MS / 2) void fetchIt();
    // it paused, docked or started since the last fetch: that clean belongs in the week
    const seen = cached?.items[cached.items.length - 1]?.s;
    const settle = cached && seen !== state ? setTimeout(() => void fetchIt(), SETTLE_MS) : 0;
    const timer = setInterval(() => {
      if (!document.hidden && connectionStatus.peek() === 'connected') void fetchIt();
    }, REFRESH_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearTimeout(settle);
    };
  }, [id, state]);

  const list = [...(items ?? [])];
  const last = list[list.length - 1];
  if (entity && items && last?.s !== entity.state) {
    const t = Date.parse(entity.last_changed);
    list.push({ t: Math.max(Number.isFinite(t) ? t : Date.now(), last?.t ?? 0), s: entity.state });
  }
  const cleans = cleansOf(list);
  const today = startOfDay();
  const midnights = Array.from({ length: DAYS }, (_, i) => addDays(today, i + 1 - DAYS).getTime());
  const seen = list.find((x) => x.s !== 'unavailable' && x.s !== 'unknown');
  return {
    loaded: items !== null,
    whole: seen !== undefined && seen.t < midnights[1],
    cleans,
    days: daysOf(cleans, midnights),
  };
}
