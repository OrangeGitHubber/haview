import { useEffect } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { ensureRegistries, entityEntries } from '../lib/ha/registries';
import { callSvcChecked } from '../lib/ha/service';
import { activeZone } from '../lib/datetime';
import { displayName } from '../lib/names';

/**
 * ecobee vacations. They come from the "ecobee vacations" add-on for Home
 * Assistant (docs/ecobee-vacations.md): one sensor per thermostat with the
 * list, and which climate entities are that thermostat (also when haview
 * talks to it over HomeKit, which knows no vacations). Without the add-on
 * there are no such sensors and nothing about vacations is shown.
 *
 * Times are the thermostat's own wall-clock time ("2026-12-26T15:00:00"), so
 * they are formatted as they are, never converted to another time zone.
 */

const DOMAIN = 'ecobee_vacations';

export interface Vacation {
  name: string;
  start: string;
  end: string;
  heat: number | null;
  cool: number | null;
  fan: string;
  running: boolean;
}

export interface VacationLimits {
  heatMin: number | null;
  heatMax: number | null;
  coolMin: number | null;
  coolMax: number | null;
  gap: number;
}

/** one thermostat that can have vacations */
export interface VacationThermostat {
  sensor: string;
  name: string;
  reachable: boolean;
  vacations: Vacation[];
  limits: VacationLimits;
}

/** the thermostat a popup is about, plus every other one in the same account */
export interface Planned extends VacationThermostat {
  all: VacationThermostat[];
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function vacationsOf(e: HassEntity): Vacation[] {
  const list = e.attributes.vacations;
  if (!Array.isArray(list)) return [];
  return (list as Record<string, unknown>[])
    .map((v) => ({
      name: str(v.name),
      start: str(v.start),
      end: str(v.end),
      heat: num(v.heat_temp),
      cool: num(v.cool_temp),
      fan: str(v.fan) || 'auto',
      running: v.running === true,
    }))
    .filter((v) => v.start && v.end);
}

/** climate ids last seen per sensor: an unavailable sensor has no attributes */
const seen = new Map<string, string[]>();

/** the vacations of a climate entity, or null when it can't have any */
export function useVacations(climateId: string): Planned | null {
  useEffect(() => ensureRegistries(), []);
  const all: VacationThermostat[] = [];
  let mine: VacationThermostat | undefined;
  for (const en of entityEntries.value) {
    if (en.platform !== DOMAIN || en.disabled_by) continue;
    const e = useEntity(en.entity_id).value;
    if (!e) continue;
    const list = e.attributes.climates;
    if (Array.isArray(list)) seen.set(en.entity_id, list.filter((x) => typeof x === 'string'));
    const climates = seen.get(en.entity_id) ?? [];
    const climate = climates.includes(climateId) ? climateId : climates[0];
    const l = (e.attributes.limits ?? {}) as Record<string, unknown>;
    const t: VacationThermostat = {
      sensor: en.entity_id,
      name: climate
        ? displayName(useEntity(climate).value, climate)
        : displayName(e, en.entity_id).replace(/ vacations$/, ''),
      reachable: e.state !== 'unavailable' && e.state !== 'unknown',
      vacations: vacationsOf(e),
      limits: {
        heatMin: num(l.heat_min),
        heatMax: num(l.heat_max),
        coolMin: num(l.cool_min),
        coolMax: num(l.cool_max),
        gap: num(l.gap) ?? 0,
      },
    };
    all.push(t);
    if (climates.includes(climateId)) mine = t;
  }
  return mine ? { ...mine, all } : null;
}

export const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** the ecobee app doesn't ask for a name and fills in a code ("AAA71636309D"): "Vacation" */
export const shownName = (name: string) =>
  /^(?=.*\d)[0-9A-Z]{10,}$/.test(name) ? 'Vacation' : name;

/* ---------- wall-clock times ---------- */

/** now, in the house's time, as "2026-12-26T15:00:00" */
export function houseNow(plusDays = 0): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-US', {
    timeZone: activeZone(),
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date()))
    p[part.type] = part.value;
  return `${addDaysTo(`${p.year}-${p.month}-${p.day}`, plusDays)}T${p.hour}:${p.minute}:${p.second}`;
}

/** "2026-12-31" + 1 → "2027-01-01" */
export function addDaysTo(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const asUTC = (iso: string) => new Date(`${iso.slice(0, 19)}Z`);

export function dayText(iso: string): string {
  const other = iso.slice(0, 4) !== houseNow().slice(0, 4);
  return asUTC(iso).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: other && Math.abs(asUTC(iso).getTime() - Date.now()) > 180 * 86_400_000 ? 'numeric' : undefined,
  });
}

/** "3 PM", "3:30 PM" */
export function clockText(iso: string): string {
  return asUTC(iso)
    .toLocaleTimeString(undefined, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })
    .replace(/:00(?=\s?[AP]M)/i, '');
}

const SOON_DAYS = 7;

/** the card's few words: "Vacation until Jan 2", "Vacation from Dec 26" (a week ahead), or null */
export function vacationFact(list: Vacation[] | undefined): string | null {
  const now = list?.find((v) => v.running);
  const short = (iso: string, o: Intl.DateTimeFormatOptions) =>
    asUTC(iso).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
  if (now) return `Vacation until ${short(now.end, { month: 'short', day: 'numeric' })}`;
  const next = list?.[0];
  if (next && next.start < houseNow(SOON_DAYS))
    return `Vacation from ${short(next.start, { month: 'short', day: 'numeric' })}`;
  return null;
}

/* ---------- changes: the add-on answers when ecobee has them ---------- */

export function saveVacation(sensors: string[], v: Vacation, replace?: string): Promise<void> {
  return callSvcChecked(DOMAIN, 'save', {
    entity_id: sensors,
    name: v.name.trim(),
    start: v.start,
    end: v.end,
    heat_temp: v.heat,
    cool_temp: v.cool,
    fan: v.fan,
    ...(replace ? { replace } : {}),
  });
}

export function deleteVacation(sensors: string[], name: string): Promise<void> {
  return callSvcChecked(DOMAIN, 'delete', { entity_id: sensors, name });
}
