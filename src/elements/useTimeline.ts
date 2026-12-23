import { useEffect, useRef, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { haFetch } from '../lib/ha/rest';
import { connectionStatus } from '../lib/ha/connection';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { actionOf } from './thermostatModel';
import { fetchActionSpans } from './useActionHistory';
import {
  climateEvents,
  eventsOf,
  mergeEvents,
  type EventKind,
  type Source,
  type TimelineEvent,
} from './timelineModel';

interface RawItem {
  entity_id?: string;
  state: string;
  last_changed?: string;
}

const DOORS = new Set(['door', 'window', 'garage_door', 'opening', 'garage', 'gate']);
/** a change on screen asks for the history again, once things are quiet */
const SETTLE_MS = 2500;
/** …and at least this often, for what this screen missed */
const REFRESH_MS = 10 * 60_000;
/** entities per request: keeps the address short */
const CHUNK = 40;

/** the things the timeline follows, for the kinds that are on */
function sourcesOf(kinds: Set<EventKind>, hidden: Set<string>): { sources: Source[]; climate: HassEntity[]; live: string } {
  const sensors = useEntitiesByDomain('binary_sensor').value;
  const covers = useEntitiesByDomain('cover').value;
  const locks = useEntitiesByDomain('lock').value;
  const people = useEntitiesByDomain('person').value;
  const vacuums = useEntitiesByDomain('vacuum').value;
  const climates = useEntitiesByDomain('climate').value;

  const pick = (list: HassEntity[], kind: Source['kind']): [HassEntity, Source][] =>
    kinds.has(kind)
      ? list
          .filter((e) => !hidden.has(e.entity_id))
          .map((e) => [
            e,
            {
              entityId: e.entity_id,
              name: displayName(e, e.entity_id),
              kind,
              garage: String(e.attributes.device_class ?? '').startsWith('garage'),
            },
          ])
      : [];
  const dc = (e: HassEntity) => String(e.attributes.device_class ?? '');
  const all = [
    ...pick(sensors.filter((e) => DOORS.has(dc(e))), 'doors'),
    ...pick(covers.filter((e) => DOORS.has(dc(e))), 'doors'),
    ...pick(locks, 'locks'),
    ...pick(sensors.filter((e) => dc(e) === 'moisture'), 'water'),
    ...pick(people, 'people'),
    ...pick(vacuums, 'vacuums'),
  ];
  const climate = kinds.has('climate') ? climates.filter((e) => !hidden.has(e.entity_id)) : [];
  return {
    sources: all.map(([, s]) => s),
    climate,
    live: [
      ...all.map(([e]) => `${e.entity_id}=${e.state}`),
      ...climate.map((e) => `${e.entity_id}=${actionOf(e)}`),
    ].join(','),
  };
}

export function useTimeline(
  kinds: EventKind[],
  hidden: string[],
  hours: number,
): { events: TimelineEvent[] | null; error: boolean } {
  const { sources, climate, live } = sourcesOf(new Set(kinds), new Set(hidden));
  const now = useRef({ sources, climate });
  now.current = { sources, climate };
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [error, setError] = useState(false);
  const connected = connectionStatus.value === 'connected';

  useEffect(() => {
    if (!connected || !live) return;
    let dead = false;
    const load = async () => {
      const { sources: src, climate: cl } = now.current;
      const from = Date.now() - hours * 3_600_000;
      try {
        const out: TimelineEvent[] = [];
        const byId = new Map(src.map((s) => [s.entityId, s]));
        const ids = [...byId.keys()];
        for (let i = 0; i < ids.length; i += CHUNK) {
          const data = await haFetch<RawItem[][]>(
            `/api/history/period/${encodeURIComponent(new Date(from).toISOString())}` +
              `?filter_entity_id=${encodeURIComponent(ids.slice(i, i + CHUNK).join(','))}` +
              `&end_time=${encodeURIComponent(new Date().toISOString())}&minimal_response&no_attributes`,
          );
          for (const list of data) {
            // minimal_response: only the first item names its entity
            const s = byId.get(list[0]?.entity_id ?? '');
            if (!s) continue;
            const changes = list.flatMap((it) => {
              const t = Date.parse(it.last_changed ?? '');
              if (!Number.isFinite(t)) return [];
              // covers say open/closed where a door sensor says on/off
              const st = !s.entityId.startsWith('cover.')
                ? it.state
                : it.state === 'closed'
                  ? 'off'
                  : it.state === 'open'
                    ? 'on'
                    : '';
              return [{ t, s: st }];
            });
            out.push(...eventsOf(s, changes, from));
          }
        }
        for (const e of cl) {
          const spans = await fetchActionSpans(e.entity_id, from);
          out.push(
            ...climateEvents(e.entity_id, displayName(e, e.entity_id), spans, actionOf(e), from),
          );
        }
        if (dead) return;
        setEvents(mergeEvents(out, from));
        setError(false);
      } catch {
        if (!dead) setError(true); // what is on screen stays
      }
    };
    const first = setTimeout(() => void load(), events ? SETTLE_MS : 300);
    const again = setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    return () => {
      dead = true;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [live, hours, connected]);

  return { events, error };
}
