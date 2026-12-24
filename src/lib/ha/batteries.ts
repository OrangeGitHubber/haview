import { storageKey } from '../base';
import { signal } from '@preact/signals';
import type { HassEntity } from '../types';
import { useEntitiesByDomain } from './entities';

/**
 * Low batteries for the header pill, from Battery Notes. Its "Battery+"
 * sensors carry `battery_low` (below the device's own threshold, e.g. 60 %
 * for the Yale lock), the same flag the daily battery-check automation
 * (`battery_notes.check_battery_low`) reports on.
 *
 * The pill can be cleared on a screen; it comes back after the check has run
 * again: the next `last_triggered` of the battery-check automation, or the
 * next day when there is no such automation.
 */

export interface LowBattery {
  entityId: string;
  name: string;
  level: number | null;
  threshold: number | null;
  /** "CR2450", "2× AA", "Rechargeable" */
  type: string;
  rechargeable: boolean;
}

/** the automation the user set up for this (homelab: 11:25 daily) */
const PREFERRED_CHECK = 'automation.battery_notes_daily_check';
const CLEARED_KEY = storageKey('haview.batteryPillCleared');

function readCleared(): string {
  try {
    return localStorage.getItem(CLEARED_KEY) ?? '';
  } catch {
    return '';
  }
}

/** the check run this screen cleared the pill for ('' = not cleared) */
export const batteryCleared = signal(readCleared());

export function clearBatteryPill(anchor: string): void {
  batteryCleared.value = anchor;
  try {
    localStorage.setItem(CLEARED_KEY, anchor);
  } catch {
    /* private mode: cleared until reload */
  }
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

/** Battery Notes "Battery+" sensors that are below their threshold */
export function lowBatteries(sensors: HassEntity[]): LowBattery[] {
  return sensors
    .filter((s) => s.attributes.battery_low === true && 'battery_low_threshold' in s.attributes)
    .map((s) => {
      const a = s.attributes;
      const type = String(a.battery_type_and_quantity ?? a.battery_type ?? '');
      return {
        entityId: s.entity_id,
        name: String(a.device_name || a.friendly_name || s.entity_id).replace(/ Battery\+$/, ''),
        level: num(s.state) ?? num(a.battery_last_reported_level),
        threshold: num(a.battery_low_threshold),
        type,
        rechargeable: /rechargeable/i.test(type),
      };
    })
    .sort((a, b) => (a.level ?? 999) - (b.level ?? 999) || a.name.localeCompare(b.name));
}

/** the battery-check automation: the user's, else the latest-run one named "battery" */
function checkAutomation(autos: HassEntity[]): HassEntity | undefined {
  const pref = autos.find((a) => a.entity_id === PREFERRED_CHECK);
  if (pref) return pref;
  return autos
    .filter((a) => /battery/i.test(a.entity_id) && a.attributes.last_triggered)
    .sort((a, b) =>
      String(b.attributes.last_triggered).localeCompare(String(a.attributes.last_triggered)),
    )[0];
}

function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export interface BatteryPill {
  low: LowBattery[];
  /** clearing stores this; the pill returns once it changes */
  anchor: string;
  /** when the check last ran (null = no check automation) */
  checkedAt: Date | null;
  cleared: boolean;
}

export function useBatteryPill(): BatteryPill {
  const sensors = useEntitiesByDomain('sensor').value;
  const autos = useEntitiesByDomain('automation').value;
  const check = checkAutomation(autos);
  const last = check?.attributes.last_triggered;
  const checkedAt = last ? new Date(String(last)) : null;
  const anchor = checkedAt ? `run:${String(last)}` : `day:${localDay()}`;
  const low = lowBatteries(sensors);
  return { low, anchor, checkedAt, cleared: batteryCleared.value === anchor };
}
