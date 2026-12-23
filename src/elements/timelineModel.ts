import { dur, type ActionSpan } from './thermostatModel';

/**
 * The House timeline's events, from Home Assistant's history. One row per
 * thing that happened, not per state change: a door that opened and closed is
 * one row ("was open 3 min"), so is a clean or a heating run.
 */

export type EventKind = 'doors' | 'locks' | 'people' | 'vacuums' | 'climate' | 'water';

export const EVENT_KINDS: { key: EventKind; label: string }[] = [
  { key: 'doors', label: 'Doors and windows' },
  { key: 'locks', label: 'Locks' },
  { key: 'people', label: 'People' },
  { key: 'vacuums', label: 'Robot vacuums' },
  { key: 'climate', label: 'Heating and cooling' },
  { key: 'water', label: 'Water leaks' },
];

export type Tone = 'open' | 'bad' | 'ok' | 'heat' | 'cool' | 'plain';

export interface TimelineEvent {
  key: string;
  entityId: string;
  kind: EventKind;
  /** when it ended, or began when it is still going on */
  at: number;
  start: number;
  name: string;
  text: string;
  icon: string;
  tone: Tone;
  /** still going on */
  active: boolean;
}

export interface Change {
  t: number;
  s: string;
}

export interface Source {
  entityId: string;
  name: string;
  kind: Exclude<EventKind, 'climate'>;
  garage?: boolean;
}

interface Episode {
  state: string;
  start: number;
  end: number | null;
  /** it was already so when the window began: the real start is not known */
  cut: boolean;
}

/** runs of the same state. Offline moments are skipped: a sensor that drops
    out and comes back unchanged did nothing */
export function episodes(changes: Change[], from: number): Episode[] {
  const out: Episode[] = [];
  for (const c of changes) {
    if (c.s === 'unavailable' || c.s === 'unknown' || c.s === '') continue;
    const last = out[out.length - 1];
    if (last && last.state === c.s) continue;
    if (last) last.end = c.t;
    out.push({ state: c.s, start: c.t, end: null, cut: !last && c.t <= from + 60_000 });
  }
  return out;
}

const span = (e: Episode, word: string): string =>
  e.end === null ? '' : e.cut ? word : `${word} ${short(e.end - e.start)}`;

/** "8 s", "3 min", "1 h 5 min" */
export const short = (ms: number): string =>
  ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : dur(ms);

export function eventsOf(src: Source, changes: Change[], from: number): TimelineEvent[] {
  const eps = episodes(changes, from);
  const out: TimelineEvent[] = [];
  const add = (e: Episode, o: Pick<TimelineEvent, 'text' | 'icon' | 'tone'>, whole = true) => {
    const active = whole && e.end === null;
    out.push({
      key: `${src.entityId}|${e.start}|${e.state}`,
      entityId: src.entityId,
      kind: src.kind,
      name: src.name,
      start: e.start,
      at: whole ? (e.end ?? e.start) : e.start,
      active,
      ...o,
    });
  };

  if (src.kind === 'vacuums') return vacuumEvents(src, eps);
  eps.forEach((e, i) => {
    switch (src.kind) {
      case 'doors':
        if (e.state === 'on')
          add(e, {
            text: e.end === null ? 'is open' : span(e, 'was open'),
            icon: src.garage ? 'mdi:garage-open' : 'mdi:door-open',
            tone: e.end === null ? 'open' : 'plain',
          });
        break;
      case 'locks':
        // jammed, opening…: not locked either
        if (e.state === 'unlocked' || e.state === 'jammed' || e.state === 'open')
          add(e, {
            text:
              e.state === 'jammed'
                ? 'is jammed'
                : e.end === null
                  ? 'is unlocked'
                  : span(e, 'was unlocked'),
            icon: e.state === 'jammed' ? 'mdi:lock-alert' : 'mdi:lock-open-variant',
            tone: e.state === 'jammed' ? 'bad' : e.end === null ? 'open' : 'plain',
          });
        break;
      case 'water':
        if (e.state === 'on')
          add(e, {
            text: e.end === null ? 'is wet' : span(e, 'was wet'),
            icon: 'mdi:water-alert',
            tone: 'bad',
          });
        break;
      case 'people': {
        // the first run is where they were already
        const prev = eps[i - 1];
        if (!prev) break;
        if (e.state === 'home')
          add(
            e,
            {
              // out through several zones: counted from leaving home
              text: `came home${awayText(eps, i)}`,
              icon: 'mdi:home-import-outline',
              tone: 'ok',
            },
            false,
          );
        else if (prev.state === 'home')
          add(e, { text: 'left home', icon: 'mdi:home-export-outline', tone: 'plain' }, false);
        break;
      }
    }
  });
  return out;
}

function awayText(eps: Episode[], home: number): string {
  let i = home - 1;
  while (i > 0 && eps[i - 1].state !== 'home') i--;
  const left = eps[i];
  return left.cut ? '' : `, away ${short(eps[home].start - left.start)}`;
}

/** from leaving the dock until back on it, with the time it really cleaned */
function vacuumEvents(src: Source, eps: Episode[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const base = { entityId: src.entityId, kind: src.kind, name: src.name };
  let run: { start: number; cleaned: number; cut: boolean; stuck: boolean } | null = null;
  for (const e of eps) {
    if (e.state === 'cleaning') {
      run ??= { start: e.start, cleaned: 0, cut: e.cut, stuck: false };
      if (e.end === null)
        out.push({
          ...base,
          key: `${src.entityId}|${run.start}|run`,
          start: run.start,
          at: run.start,
          text: 'is cleaning',
          icon: 'mdi:robot-vacuum',
          tone: 'ok',
          active: true,
        });
      else run.cleaned += e.end - e.start;
    } else if (e.state === 'error') {
      if (run) run.stuck = true;
      out.push({
        ...base,
        key: `${src.entityId}|${e.start}|error`,
        start: e.start,
        at: e.end ?? e.start,
        text: e.end === null ? 'needs help' : span(e, 'needed help for'),
        icon: 'mdi:robot-vacuum-alert',
        tone: 'bad',
        active: e.end === null,
      });
    } else if ((e.state === 'docked' || e.state === 'idle') && run) {
      // back on the dock for a moment (emptying the bin) and out again is the same clean
      const soon = e.end !== null && e.end - e.start < 5 * 60_000;
      const again = soon && eps[eps.indexOf(e) + 1]?.state === 'cleaning';
      if (again) continue;
      if (run.cleaned >= 60_000)
        out.push({
          ...base,
          key: `${src.entityId}|${run.start}|run`,
          start: run.start,
          at: e.start,
          text: run.cut ? 'finished cleaning' : `cleaned for ${short(run.cleaned)}`,
          icon: 'mdi:robot-vacuum',
          tone: 'plain',
          active: false,
        });
      run = null;
    }
  }
  return out;
}

const MIN_RUN = 60_000;

/** heating and cooling runs; the fan alone is not worth a row */
export function climateEvents(
  entityId: string,
  name: string,
  spans: ActionSpan[],
  live: string,
  from: number,
): TimelineEvent[] {
  return spans.flatMap((s, i) => {
    if (s.action !== 'heat' && s.action !== 'cool') return [];
    const active = i === spans.length - 1 && s.action === live;
    if (!active && s.end - s.start < MIN_RUN) return [];
    const heat = s.action === 'heat';
    const cut = i === 0 && s.start <= from + 60_000;
    return [
      {
        key: `${entityId}|${s.start}|${s.action}`,
        entityId,
        kind: 'climate' as const,
        name,
        start: s.start,
        at: active ? s.start : s.end,
        text: active
          ? `is ${heat ? 'heating' : 'cooling'}`
          : cut
            ? `stopped ${heat ? 'heating' : 'cooling'}`
            : `${heat ? 'heated' : 'cooled'} for ${dur(s.end - s.start)}`,
        icon: heat ? 'mdi:fire' : 'mdi:snowflake',
        tone: heat ? ('heat' as const) : ('cool' as const),
        active,
      },
    ];
  });
}

/**
 * Newest first, with what is still going on at the top. Some sensors show the
 * same door twice in Home Assistant (two entities of one device): the same
 * thing at the same second is listed once, under the shortest name.
 */
export function mergeEvents(list: TimelineEvent[], from: number): TimelineEvent[] {
  const seen = new Map<string, TimelineEvent>();
  for (const e of list) {
    if (!e.active && e.at < from) continue;
    const twin = e.kind === 'doors' || e.kind === 'water';
    const k = twin ? `${e.kind}|${Math.round(e.start / 1000)}|${e.active || Math.round(e.at / 1000)}` : e.key;
    const had = seen.get(k);
    const same = had && (had.name.startsWith(e.name) || e.name.startsWith(had.name));
    if (had && !same) seen.set(`${k}|${e.entityId}`, e);
    else if (!had || e.name.length < had.name.length) seen.set(k, e);
  }
  const sorted = [...seen.values()].sort((a, b) =>
    a.active !== b.active ? (a.active ? -1 : 1) : b.at - a.at,
  );
  return foldDoors(sorted);
}

/** a door used several times with nothing else in between, within the hour,
    is one row: "was open 3 times, 14 s in total" */
function foldDoors(list: TimelineEvent[]): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  let total = 0;
  let times = 0;
  for (const e of list) {
    const top = out[out.length - 1];
    const door = e.kind === 'doors' && !e.active;
    if (door && top && times && top.entityId === e.entityId && top.start - e.at < 3_600_000) {
      times++;
      total += e.at - e.start;
      out[out.length - 1] = {
        ...top,
        start: e.start,
        text: `was open ${times} times, ${short(total)} in total`,
      };
      continue;
    }
    out.push(e);
    times = door ? 1 : 0;
    total = e.at - e.start;
  }
  return out;
}
