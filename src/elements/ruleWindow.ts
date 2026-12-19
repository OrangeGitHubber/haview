import { activeZone } from '../lib/datetime';
import type { RuleWindow } from './trafficApi';

/**
 * Words for when a timed UniFi rule runs ("Sun–Thu 10 PM–8 AM") and whether
 * it is running now. UniFi keeps the times in the gateway's local time, the
 * house's, which is the dashboard's zone (Settings → time zone, or the
 * screen's own).
 */

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const NAME: Record<string, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

function minutes(hhmm?: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "22:30" → "10:30 PM" (or "22:30" where the screen shows 24-hour time); "8:00 AM" → "8 AM", "00:00" → "midnight" */
function clock(hhmm?: string): string {
  const m = minutes(hhmm);
  if (m === null) return hhmm ?? '';
  const t = new Date(2000, 0, 1, Math.floor(m / 60) % 24, m % 60).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (!/[AP]M/i.test(t)) return t;
  // a no-break space: "10 PM" never splits over two lines
  return m % 1440 === 0 ? 'midnight' : t.replace(/:00(?=\s)/, '').replace(/\s/, '\u00a0');
}

/** ['mon','tue','wed','thu','sun'] → "Sun–Thu"; weekdays / weekends; '' = every day */
function daysText(days?: string[]): string {
  if (!days?.length) return '';
  const on = WEEK.map((d) => days.includes(d));
  const n = on.filter(Boolean).length;
  if (n === 7) return '';
  if (n === 5 && on.slice(0, 5).every(Boolean)) return 'weekdays';
  if (n === 2 && on[5] && on[6]) return 'weekends';
  // runs around the week, starting just after a day it does not run
  const first = WEEK.findIndex((_, i) => on[i] && !on[(i + 6) % 7]);
  const runs: string[] = [];
  for (let k = 0; k < 7; ) {
    const i = (first + k) % 7;
    if (!on[i]) {
      k++;
      continue;
    }
    let len = 0;
    while (len < 7 && on[(i + len) % 7]) len++;
    const a = NAME[WEEK[i]];
    const b = NAME[WEEK[(i + len - 1) % 7]];
    runs.push(len === 1 ? a : len === 2 ? `${a}, ${b}` : `${a}–${b}`);
    k += len;
  }
  return runs.join(', ');
}

function dateText(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const sameYear = y === new Date().getFullYear();
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** the hours alone: "10:30 PM–8 AM", or "all day" */
export function hoursText(w: RuleWindow): string {
  if (w.allDay || minutes(w.start) === minutes(w.end)) return 'all day';
  // a word joiner after the dash: the range stays on one line
  return `${clock(w.start)}–\u2060${clock(w.end)}`;
}

/** short, for a list row: "10:30 PM–8 AM", "Sun–Thu 10 PM–8 AM", "May 2 9 PM–11 PM" */
export function shortWindow(w: RuleWindow): string {
  const days = daysText(w.days);
  const hours = hoursText(w);
  return w.on ? `${dateText(w.on)}, ${hours}` : days ? `${days} ${hours}` : hours;
}

/** everything: "every day 10:30 PM–8 AM", "Sun–Thu 10 PM–8 AM, until Aug 26, 2027" */
export function windowText(w: RuleWindow): string {
  const days = daysText(w.days);
  const hours = hoursText(w);
  let s = w.on
    ? `${dateText(w.on)}, ${hours}`
    : days
      ? `${days} ${hours}`
      : hours === 'all day'
        ? 'all day, every day'
        : `every day ${hours}`;
  if (w.from || w.to) {
    const today = ymdNow(new Date()).ymd;
    if (w.from && w.from > today) s += `, from ${dateText(w.from)}`;
    if (w.to) s += `, until ${dateText(w.to)}`;
  }
  return s;
}

function ymdNow(now: Date): { day: string; mins: number; ymd: string; yesterday: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: activeZone(),
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const p: Record<string, string> = {};
  for (const x of parts) p[x.type] = x.value;
  const y = Number(p.year);
  const m = Number(p.month);
  const d = Number(p.day);
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return {
    day: p.weekday.slice(0, 3).toLowerCase(),
    mins: (Number(p.hour) % 24) * 60 + Number(p.minute),
    ymd: `${p.year}-${p.month}-${p.day}`,
    yesterday: prev.toISOString().slice(0, 10),
  };
}

/** the schedule no longer runs (its last date has passed) */
export function windowEnded(w: RuleWindow, now = new Date()): boolean {
  const last = w.on ?? w.to;
  if (!last) return false;
  const t = ymdNow(now);
  if (last >= t.ymd) return false;
  // a night from the last date still runs until its end this morning
  return !(last === t.yesterday && windowActive(w, now));
}

/** the rule is running right now */
export function windowActive(w: RuleWindow, now = new Date()): boolean {
  const t = ymdNow(now);
  const dayIdx = WEEK.indexOf(t.day);
  const yday = WEEK[(dayIdx + 6) % 7];
  const runsOn = (day: string, ymd: string) =>
    (!w.days?.length || w.days.includes(day)) &&
    (!w.on || w.on === ymd) &&
    (!w.from || ymd >= w.from) &&
    (!w.to || ymd <= w.to);
  const s = minutes(w.start);
  const e = minutes(w.end);
  if (w.allDay || s === null || e === null || s === e) return runsOn(t.day, t.ymd);
  if (s < e) return runsOn(t.day, t.ymd) && t.mins >= s && t.mins < e;
  // past midnight: tonight's part, or the end of last night's
  return (runsOn(t.day, t.ymd) && t.mins >= s) || (runsOn(yday, t.yesterday) && t.mins < e);
}

/** "until 8 AM" while it runs (all day: "until midnight") */
export function untilText(w: RuleWindow): string {
  if (w.allDay || minutes(w.start) === minutes(w.end)) return 'until midnight';
  return `until ${clock(w.end)}`;
}
