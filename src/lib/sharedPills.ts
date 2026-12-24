import { at } from './base';
import { computed, signal } from '@preact/signals';
import { pinFetch } from './pin';
import { normalizeAlerts, settings, updateHeader, type HeaderAlert } from './settings';

/**
 * Header alert-pill rules shared by every profile. They live on the server
 * (/config/shared/pills), apart from the profiles, so changing them on one
 * screen changes them everywhere. A profile can opt out (header.sharedAlerts
 * off) and keep its own list instead.
 */

export interface SharedPills {
  alerts: HeaderAlert[];
  /** pill names (haview nicknames) for the rules' entities */
  names: Record<string, string>;
}

/** undefined = not loaded yet, null = nothing shared on the server yet */
export const sharedPills = signal<SharedPills | null | undefined>(undefined);

function normalize(raw: unknown): SharedPills | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const names: Record<string, string> = {};
  if (r.names && typeof r.names === 'object') {
    for (const [k, v] of Object.entries(r.names as object)) {
      if (typeof v === 'string' && v.trim()) names[k] = v.trim().slice(0, 60);
    }
  }
  return { alerts: normalizeAlerts(r.alerts), names };
}

export async function loadSharedPills(): Promise<void> {
  try {
    const r = await fetch(at('/config/shared/pills'));
    if (!r.ok) return;
    const next = normalize(await r.json());
    // only replace when it changed, so pills don't re-render every poll
    if (JSON.stringify(next) !== JSON.stringify(sharedPills.peek())) sharedPills.value = next;
  } catch {
    /* server offline: keep what we have */
  }
}

let started = false;
/** load now, then keep in step with other screens (every minute, on wake) */
export function startSharedPills(): void {
  if (started) return;
  started = true;
  void loadSharedPills();
  setInterval(() => void loadSharedPills(), 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void loadSharedPills();
  });
}

/** whether this profile uses the shared rules */
export const usesShared = computed(() => settings.value.header.sharedAlerts);

/** the rules the header shows on this screen */
export const headerAlerts = computed<HeaderAlert[]>(() =>
  usesShared.value ? (sharedPills.value?.alerts ?? []) : settings.value.header.alerts,
);

/** a shared pill name, for entities this profile hasn't named itself */
export function sharedNameOf(entityId: string): string | undefined {
  return usesShared.value ? sharedPills.value?.names[entityId] : undefined;
}

/** Save the shared rules for every profile. Names this profile gave the
    rules' entities travel along, so other screens label the pills the same. */
export async function saveSharedAlerts(alerts: HeaderAlert[]): Promise<boolean> {
  const own = settings.peek().entityNames;
  const prev = sharedPills.peek()?.names ?? {};
  const names: Record<string, string> = {};
  for (const a of alerts) {
    const n = own[a.entityId] ?? prev[a.entityId];
    if (n) names[a.entityId] = n;
  }
  const next: SharedPills = { alerts, names };
  sharedPills.value = next;
  try {
    const r = await pinFetch('/config/shared/pills', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** change the header's rules, wherever this profile keeps them */
export function setHeaderAlerts(alerts: HeaderAlert[]): void {
  if (usesShared.peek()) void saveSharedAlerts(alerts);
  else updateHeader({ alerts });
}

/**
 * Switch this profile between the shared rules and its own list. Turning
 * sharing off starts the own list as a copy of the shared rules; turning it
 * on with nothing shared yet makes this profile's rules the shared ones.
 */
export function setUseShared(on: boolean): void {
  const h = settings.peek().header;
  if (on) {
    if (!sharedPills.peek()?.alerts.length && h.alerts.length) void saveSharedAlerts(h.alerts);
    updateHeader({ sharedAlerts: true });
  } else {
    updateHeader({ sharedAlerts: false, alerts: sharedPills.peek()?.alerts ?? h.alerts });
  }
}

/** Own-list profiles: make this profile's rules the shared ones. */
export function pushOwnToShared(): Promise<boolean> {
  return saveSharedAlerts(settings.peek().header.alerts);
}
