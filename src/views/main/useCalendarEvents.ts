import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { haFetch, HaRestError } from '../../lib/ha/rest';
import { connectionStatus } from '../../lib/ha/connection';
import { addDays, dateAtMidnight, startOfDay } from '../../lib/datetime';
import { settings } from '../../lib/settings';
import type { CalendarEvent, CalendarInfo } from '../../lib/types';

interface RawCalendarEvent {
  summary: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  description?: string | null;
  location?: string | null;
}

export interface CalendarState {
  events: CalendarEvent[];
  calendars: CalendarInfo[];
  loading: boolean;
  error: HaRestError | null;
  lastFetched: number | null;
}

const REFRESH_MS = 5 * 60_000;
const STALE_MS = 2 * 60_000;

const EMPTY: CalendarState = {
  events: [],
  calendars: [],
  loading: true,
  error: null,
  lastFetched: null,
};

/**
 * The last answer per set of calendars, kept across page switches so a page
 * comes back filled in while it refreshes. `day` is the midnight the window
 * started at: yesterday's answer would be missing the last day.
 */
const lastGood = new Map<string, { day: number; state: CalendarState }>();

function kept(key: string): CalendarState {
  const hit = lastGood.get(key);
  return hit && hit.day === startOfDay().getTime() ? hit.state : EMPTY;
}

/** Deterministic per-calendar accent color. */
export function calendarColor(calendarId: string): string {
  let hash = 0;
  for (let i = 0; i < calendarId.length; i++) hash = (hash * 31 + calendarId.charCodeAt(i)) | 0;
  return `hsl(${((hash % 360) + 360) % 360} 60% 62%)`;
}

/**
 * All-day events carry a *floating* calendar date ("2026-09-24") with no
 * timezone — a birthday is on the 24th everywhere. `new Date("2026-09-24")`
 * parses that as UTC midnight (the spec's rule for date-only ISO forms), so
 * every display west of UTC rendered it as the 23rd, and the week board filed
 * it under the wrong column.
 *
 * Pin it to midnight in the dashboard's own zone instead — the same zone the
 * day columns and date labels use — so the date shown always equals the date
 * written in the calendar.
 */
function parseDateOnly(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return new Date(NaN);
  return dateAtMidnight(y, m, d);
}

function parseEvent(raw: RawCalendarEvent, cal: CalendarInfo): CalendarEvent | null {
  const allDay = !!raw.start.date;
  // a dateTime is absolute and already carries its offset — only the
  // date-only (all-day) form needs the local-midnight treatment
  const start = raw.start.dateTime
    ? new Date(raw.start.dateTime)
    : parseDateOnly(raw.start.date ?? '');
  const end = raw.end.dateTime ? new Date(raw.end.dateTime) : parseDateOnly(raw.end.date ?? '');
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
  return {
    start,
    end,
    allDay,
    summary: raw.summary || '(untitled)',
    description: raw.description ?? undefined,
    location: raw.location ?? undefined,
    calendarId: cal.entity_id,
    calendarName: cal.name,
  };
}

/**
 * @param days  fetch window from today's midnight
 * @param only  calendar entity_ids to fetch events for; null = all
 */
export function useCalendarEvents(
  days = 7,
  only: string[] | null = null,
): CalendarState & { refresh: () => void } {
  const inFlight = useRef(false);
  // stable dep key: array identity changes every render
  const onlyKey = only === null ? '*' : only.join(',');
  const onlyRef = useRef(only);
  onlyRef.current = only;
  // the fetch window is anchored to midnight in the dashboard's zone, so a
  // change of zone has to refetch (and subscribes this hook to the setting)
  const zoneKey = settings.value.timeZone;
  const cacheKey = `${days}|${zoneKey}|${onlyKey}`;
  const [state, setState] = useState<CalendarState>(() => kept(cacheKey));
  const lastFetchedRef = useRef<number | null>(state.lastFetched);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const calendars = await haFetch<CalendarInfo[]>('/api/calendars');
      const sel = onlyRef.current;
      const active = sel === null ? calendars : calendars.filter((c) => sel.includes(c.entity_id));
      const start = startOfDay();
      const end = addDays(start, days);
      const q = `?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;

      const perCalendar = await Promise.all(
        active.map(async (cal) => {
          try {
            const raw = await haFetch<RawCalendarEvent[]>(
              `/api/calendars/${encodeURIComponent(cal.entity_id)}${q}`,
            );
            return raw
              .map((r) => parseEvent(r, cal))
              .filter((ev): ev is CalendarEvent => ev !== null);
          } catch {
            return []; // one broken calendar shouldn't blank the whole board
          }
        }),
      );

      const events = perCalendar.flat().sort((a, b) => a.start.getTime() - b.start.getTime());
      lastFetchedRef.current = Date.now();
      const next: CalendarState = {
        events,
        calendars,
        loading: false,
        error: null,
        lastFetched: lastFetchedRef.current,
      };
      lastGood.set(cacheKey, { day: start.getTime(), state: next });
      setState(next);
    } catch (err) {
      const error = err instanceof HaRestError ? err : new HaRestError(0, String(err));
      // keep showing stale events if we have them
      setState((prev) => ({ ...prev, loading: false, error }));
    } finally {
      inFlight.current = false;
    }
  }, [days, onlyKey, zoneKey, cacheKey]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);

    const onVisible = () => {
      const last = lastFetchedRef.current;
      if (!document.hidden && (last === null || Date.now() - last > STALE_MS)) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    // refetch when the WS connection comes back (HA restart, wifi drop)
    let prevStatus = connectionStatus.peek();
    const unsub = connectionStatus.subscribe((status) => {
      if (status === 'connected' && prevStatus !== 'connected' && lastFetchedRef.current !== null) {
        refresh();
      }
      prevStatus = status;
    });

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      unsub();
    };
  }, [refresh]);

  return { ...state, refresh };
}
