import { signal } from '@preact/signals';
import { getConnection } from './connection';

export interface RegFlags {
  /** 'config' / 'diagnostic': a device setting (an LED, a backlight), not a real control */
  category: string | null;
  hidden: boolean;
  /** HA label ids (e.g. 'light') */
  labels: string[];
}

/** entity id → registry flags, filled on demand (the full registry is huge here) */
export const regFlags = signal<Record<string, RegFlags>>({});
const asked = new Set<string>();

/**
 * Make sure the registry flags of these entities are loaded. One
 * get_entries call for the ones not asked for yet; regFlags updates when
 * it answers.
 */
export function ensureRegFlags(ids: string[]): void {
  const missing = ids.filter((id) => !asked.has(id));
  if (!missing.length) return;
  for (const id of missing) asked.add(id);
  getConnection()
    .then((conn) =>
      conn.sendMessagePromise<
        Record<
          string,
          { entity_category: string | null; hidden_by: string | null; labels?: string[] } | null
        >
      >({ type: 'config/entity_registry/get_entries', entity_ids: missing }),
    )
    .then((reg) => {
      const next = { ...regFlags.peek() };
      for (const id of missing) {
        const r = reg[id];
        next[id] = {
          category: r?.entity_category ?? null,
          hidden: !!r?.hidden_by,
          labels: Array.isArray(r?.labels) ? r.labels : [],
        };
      }
      regFlags.value = next;
    })
    .catch(() => {
      // try again next time
      for (const id of missing) asked.delete(id);
    });
}

/** A device setting (status LED, backlight) or hidden entity, not a real control. */
export function isSettingEntity(id: string): boolean {
  const f = regFlags.value[id];
  return !!f && (f.category !== null || f.hidden);
}
