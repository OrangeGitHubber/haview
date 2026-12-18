import { useEffect, useState } from 'preact/hooks';
import { haFetch } from './rest';

export interface EntityPlace {
  area: string | null;
  floor: string | null;
}

/** entity id → its area and floor, cached for the session (areas rarely move) */
const cache = new Map<string, EntityPlace>();

/**
 * Area and floor names for a set of entities, from one HA template call.
 * Entities already looked up come from the cache.
 */
export async function placesOf(ids: string[]): Promise<Record<string, EntityPlace>> {
  const missing = ids.filter((id) => !cache.has(id));
  if (missing.length) {
    // ids are HA entity ids from our own state list; JSON-quote them anyway
    const template = `{%- set ns = namespace(o={}) -%}
{%- for e in ${JSON.stringify(missing)} -%}
{%- set ns.o = dict(ns.o, **{e: [area_name(e), floor_name(e)]}) -%}
{%- endfor -%}
{{ ns.o | tojson }}`;
    const raw = await haFetch<Record<string, [string | null, string | null]>>('/api/template', {
      method: 'POST',
      body: JSON.stringify({ template }),
    });
    for (const id of missing) {
      const [area, floor] = raw[id] ?? [null, null];
      cache.set(id, { area: area || null, floor: floor || null });
    }
  }
  const out: Record<string, EntityPlace> = {};
  for (const id of ids) out[id] = cache.get(id) ?? { area: null, floor: null };
  return out;
}

/** An entity's room and floor for a popup header, once it has loaded. */
export function usePlace(entityId: string): EntityPlace | null {
  const [place, setPlace] = useState<EntityPlace | null>(null);
  useEffect(() => {
    let alive = true;
    placesOf([entityId])
      .then((p) => alive && setPlace(p[entityId] ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [entityId]);
  return place;
}

/** "Kitchen · Ground", said once when the room is named after its floor. */
export function whereText(place: EntityPlace | null): string {
  return [...new Set([place?.area, place?.floor].filter(Boolean))].join(' · ');
}
