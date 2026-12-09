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
