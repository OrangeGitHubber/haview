import { settings } from './settings';

/**
 * Rendering dates and times in the dashboard's timezone rather than the
 * viewing device's.
 *
 * The wall display sits in the house, so its own zone is right and the
 * setting defaults to '' (follow the device) — in that case every function
 * here falls through to the plain local-time methods, which is exactly the
 * behaviour this app had before. Setting a zone matters when you check the
 * board from somewhere else and want the house's day: its clock, its event
 * times, and which day counts as "today".
 *
 * All-day calendar events deliberately do NOT go through here. They're
 * floating dates — a birthday is on the 15th in every timezone — and are
 * built as local midnight in useCalendarEvents.parseDateOnly.
 */

/** The active zone, or undefined to follow the device. */
export function activeZone(): string | undefined {
  const tz = settings.value.timeZone;
  return tz ? tz : undefined;
}

/* ---------- formatting ---------- */

export function fmtTime(d: Date, opts: Intl.DateTimeFormatOptions = {}): string {
  return d.toLocaleTimeString(undefined, { ...opts, timeZone: activeZone() });
}

export function fmtDate(d: Date, opts: Intl.DateTimeFormatOptions = {}): string {
  return d.toLocaleDateString(undefined, { ...opts, timeZone: activeZone() });
}

export function fmtDateTime(d: Date, opts: Intl.DateTimeFormatOptions = {}): string {
  return d.toLocaleString(undefined, { ...opts, timeZone: activeZone() });
}

/* ---------- day arithmetic ---------- */

/**
 * The zone's UTC offset at a given instant, in ms. Derived by formatting the
 * instant in the zone and reading the result back as if it were UTC — the
 * standard trick, and the only one that stays correct across DST without
 * shipping a tzdata table.
 */
function offsetMs(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const p: Record<string, string> = {};
  for (const part of parts) p[part.type] = part.value;
  // hour can come back as "24" at midnight in some engines
  const asUTC = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  return asUTC - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Calendar year/month/day as seen in the zone. */
function ymdInZone(d: Date, tz: string): [number, number, number] {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const p: Record<string, string> = {};
  for (const part of parts) p[part.type] = part.value;
  return [Number(p.year), Number(p.month), Number(p.day)];
}

/** The instant at which y-m-d begins in the zone (month/day may overflow). */
function zonedMidnight(y: number, m: number, day: number, tz: string): Date {
  let ts = Date.UTC(y, m - 1, day);
  // guess with the offset at UTC midnight, then correct once — the second
  // pass matters on the days DST shifts, where the first guess lands in the
  // other offset
  const first = offsetMs(new Date(ts), tz);
  ts -= first;
  const second = offsetMs(new Date(ts), tz);
  if (second !== first) ts += first - second;
  return new Date(ts);
}

/**
 * Midnight on a given calendar date, in the active zone. Used to pin all-day
 * calendar events: they carry a floating date with no timezone, and anchoring
 * them to the same zone the day columns use is what keeps a birthday in the
 * column labelled with its own date.
 */
export function dateAtMidnight(y: number, m: number, day: number): Date {
  const tz = activeZone();
  if (!tz) return new Date(y, m - 1, day);
  return zonedMidnight(y, m, day, tz);
}

/** Start of the day containing `d`, in the active zone. */
export function startOfDay(d: Date = new Date()): Date {
  const tz = activeZone();
  if (!tz) {
    const local = new Date(d.getTime());
    local.setHours(0, 0, 0, 0);
    return local;
  }
  const [y, m, day] = ymdInZone(d, tz);
  return zonedMidnight(y, m, day, tz);
}

/**
 * Start of the day `n` days after the day containing `d`, in the active zone.
 * Recomputed from the calendar date rather than adding 86 400 000 ms, so a
 * DST transition doesn't slide the boundary by an hour.
 */
export function addDays(d: Date, n: number): Date {
  const tz = activeZone();
  if (!tz) {
    const local = new Date(d.getTime());
    local.setHours(0, 0, 0, 0);
    local.setDate(local.getDate() + n);
    return local;
  }
  const [y, m, day] = ymdInZone(d, tz);
  return zonedMidnight(y, m, day + n, tz);
}

/** Minutes past midnight at `d`, in the active zone (for the night window). */
export function minutesOfDay(d: Date = new Date()): number {
  const tz = activeZone();
  if (!tz) return d.getHours() * 60 + d.getMinutes();
  return Math.round((d.getTime() - startOfDay(d).getTime()) / 60_000) % 1440;
}
