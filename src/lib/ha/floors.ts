import { signal, type Signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { getConnection } from './connection';
import { haFetch } from './rest';
import { settings, updateSettings, type PageDef } from '../settings';

/**
 * Home Assistant floors → nav tabs ("floor tabs").
 *
 * Two layers, sized for this install (HA's full entity registry is ~70 MB
 * here — 134k entries, mostly UniFi client trackers — so it is never loaded):
 *   1. structure: floor + area registries (a few KB), loaded at startup when
 *      floor tabs are on and kept live via *_registry_updated events. Drives
 *      which tabs exist (syncFloorPages).
 *   2. contents: per floor, which entities sit in each area (HA's own
 *      area_entities(), so device-inherited areas count) and their devices,
 *      via one template render, plus only those entities' registry entries
 *      (get_entries) to drop config/diagnostic/hidden/disabled ones.
 */

export interface FloorEntry {
  floor_id: string;
  name: string;
  level: number | null;
  icon: string | null;
}

export interface AreaInfo {
  area_id: string;
  name: string;
  floor_id: string | null;
  icon: string | null;
}

export const floors = signal<FloorEntry[] | null>(null);
export const areaList = signal<AreaInfo[]>([]);

let structStarted = false;
let structTimer: ReturnType<typeof setTimeout> | undefined;

async function fetchStructure(): Promise<void> {
  const conn = await getConnection();
  const [f, a] = await Promise.all([
    conn.sendMessagePromise<FloorEntry[]>({ type: 'config/floor_registry/list' }),
    conn.sendMessagePromise<AreaInfo[]>({ type: 'config/area_registry/list' }),
  ]);
  floors.value = f.map((x) => ({
    floor_id: x.floor_id,
    name: x.name,
    level: x.level ?? null,
    icon: x.icon ?? null,
  }));
  areaList.value = a.map((x) => ({
    area_id: x.area_id,
    name: x.name,
    floor_id: x.floor_id ?? null,
    icon: x.icon ?? null,
  }));
}

export function ensureFloorStructure(): void {
  if (structStarted) return;
  structStarted = true;
  (async () => {
    const conn = await getConnection();
    await fetchStructure();
    const refetch = () => {
      clearTimeout(structTimer);
      structTimer = setTimeout(() => fetchStructure().catch(() => {}), 800);
    };
    for (const ev of ['floor_registry_updated', 'area_registry_updated'])
      conn.subscribeEvents(refetch, ev).catch(() => {});
  })().catch(() => {
    structStarted = false; // unconfigured / auth failed — retried on next use
  });
}

/** Areas of a floor in HA's order. */
export function areasOfFloor(floorId: string): AreaInfo[] {
  return areaList.value.filter((a) => a.floor_id === floorId);
}

/* ---------- nav tab sync ---------- */

export const floorPageId = (floorId: string) => `floor-${floorId}`;

/** Default nav icon for a floor: by level (pageIcons names). */
function floorIcon(f: FloorEntry): string {
  if (f.level !== null && f.level < 0) return 'floorB';
  if (f.level === 2) return 'homeFloor2';
  if (f.level === 0 || f.level === 1) return 'homeFloor1';
  return 'floors';
}

/**
 * Make the floor pages match HA: one per floor while floor tabs are on, none
 * when off. New floors are inserted after the existing floor tabs (or after
 * the first page), in HA's floor order; a floor renamed in HA renames its tab
 * unless the tab was renamed here. Idempotent — writes only on a real change.
 */
export function syncFloorPages(): void {
  const s = settings.peek();
  const list = floors.peek();
  const pages = s.pages;
  let next: PageDef[];
  if (!s.floorTabs) {
    next = pages.filter((p) => p.kind !== 'floor');
    // never remove the last page; a floor-only setup just keeps its tabs
    if (next.length === 0) return;
  } else {
    if (!list) return; // structure not loaded yet
    const want = new Map(list.map((f) => [f.floor_id, f]));
    next = pages
      .filter((p) => p.kind !== 'floor' || (p.floorId && want.has(p.floorId)))
      .map((p) => {
        if (p.kind !== 'floor' || !p.floorId) return p;
        const f = want.get(p.floorId)!;
        if (p.floorName === f.name) return p;
        const follow = !p.floorName || p.title === p.floorName;
        return { ...p, floorName: f.name, ...(follow ? { title: f.name } : {}) };
      });
    const have = new Set(next.filter((p) => p.kind === 'floor').map((p) => p.floorId));
    const add: PageDef[] = list
      .filter((f) => !have.has(f.floor_id))
      .map((f) => ({
        id: floorPageId(f.floor_id),
        title: f.name,
        icon: floorIcon(f),
        kind: 'floor',
        floorId: f.floor_id,
        floorName: f.name,
        elements: [],
      }));
    if (add.length) {
      let at = -1;
      next.forEach((p, i) => {
        if (p.kind === 'floor') at = i;
      });
      if (at < 0) at = Math.min(0, next.length - 1);
      next = [...next.slice(0, at + 1), ...add, ...next.slice(at + 1)];
    }
  }
  const same =
    next.length === pages.length &&
    next.every((p, i) => p === pages[i] || JSON.stringify(p) === JSON.stringify(pages[i]));
  // automatic: on a locked screen it stays on this screen (no PIN prompt)
  if (!same) updateSettings({ pages: next }, { auto: true });
}

/** Mounted once in the Shell: keeps floor tabs in step with HA. */
export function useFloorTabsSync(): void {
  const on = settings.value.floorTabs;
  const list = floors.value;
  const hasFloorPages = settings.value.pages.some((p) => p.kind === 'floor');
  useEffect(() => {
    if (on) ensureFloorStructure();
    if (on || hasFloorPages) syncFloorPages();
  }, [on, list, hasFloorPages]);
}

/* ---------- floor contents ---------- */

export interface RegEntry {
  entity_id: string;
  device_id: string | null;
  disabled_by: string | null;
  hidden_by: string | null;
  entity_category: 'config' | 'diagnostic' | null;
  icon?: string | null;
  labels?: string[];
}

export interface FloorContents {
  /** area_id → entity ids (HA's area_entities: own area or the device's) */
  areas: Record<string, string[]>;
  /** device_id → [name, entity ids] */
  devices: Record<string, [string | null, string[]]>;
  /** registry entries for the entities above (missing = not in registry) */
  reg: Record<string, RegEntry | null>;
  /** entity_id → device_id */
  deviceOf: Record<string, string>;
  loadedAt: number;
}

const contentsCache = new Map<string, Signal<FloorContents | null>>();
const inflight = new Map<string, Promise<void>>();

function template(floorId: string): string {
  // floorId comes from HA's own registry (slug); JSON-quote it regardless
  const fid = JSON.stringify(floorId);
  return `{%- set ns = namespace(a={}, d={}) -%}
{%- for a in floor_areas(${fid}) -%}
{%- set ns.a = dict(ns.a, **{a: area_entities(a)}) -%}
{%- for d in area_devices(a) -%}
{%- set ns.d = dict(ns.d, **{d: [device_attr(d,'name_by_user') or device_attr(d,'name'), device_entities(d)]}) -%}
{%- endfor -%}
{%- endfor -%}
{{ {'a': ns.a, 'd': ns.d} | tojson }}`;
}

async function fetchContents(floorId: string): Promise<void> {
  const raw = await haFetch<{
    a: Record<string, string[]>;
    d: Record<string, [string | null, string[]]>;
  }>('/api/template', { method: 'POST', body: JSON.stringify({ template: template(floorId) }) });
  const ids = [...new Set(Object.values(raw.a).flat())];
  const conn = await getConnection();
  const reg = ids.length
    ? await conn.sendMessagePromise<Record<string, RegEntry | null>>({
        type: 'config/entity_registry/get_entries',
        entity_ids: ids,
      })
    : {};
  const deviceOf: Record<string, string> = {};
  for (const [did, [, ents]] of Object.entries(raw.d)) for (const e of ents) deviceOf[e] = did;
  sigFor(floorId).value = { areas: raw.a, devices: raw.d, reg, deviceOf, loadedAt: Date.now() };
}

function sigFor(floorId: string): Signal<FloorContents | null> {
  let s = contentsCache.get(floorId);
  if (!s) {
    s = signal<FloorContents | null>(null);
    contentsCache.set(floorId, s);
  }
  return s;
}

export function loadFloorContents(floorId: string, force = false): Promise<void> {
  const cur = sigFor(floorId).peek();
  if (!force && cur) return Promise.resolve();
  let p = inflight.get(floorId);
  if (!p) {
    p = fetchContents(floorId).finally(() => inflight.delete(floorId));
    inflight.set(floorId, p);
  }
  return p;
}

/**
 * Floor contents for a page; refetched each time the page opens (the cached
 * copy shows meanwhile) and, debounced, while it is open when HA's
 * area/device/entity registries change.
 */
export function useFloorContents(floorId: string): {
  data: FloorContents | null;
  error: boolean;
} {
  const sig = sigFor(floorId);
  const err = errorSig(floorId);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubs: (() => unknown)[] = [];
    const load = (force: boolean) =>
      loadFloorContents(floorId, force)
        .then(() => {
          err.value = false;
        })
        .catch(() => {
          if (alive) err.value = true;
        });
    // Show any cached copy at once, but always refetch on open: registry
    // changes made while this tab was closed (a device moved here) were missed.
    load(true);
    getConnection()
      .then((conn) => {
        const refetch = () => {
          clearTimeout(timer);
          timer = setTimeout(() => load(true), 4000);
        };
        for (const ev of [
          'area_registry_updated',
          'device_registry_updated',
          'entity_registry_updated',
        ])
          conn
            .subscribeEvents(refetch, ev)
            .then((u) => {
              if (alive) unsubs.push(u);
              else u();
            })
            .catch(() => {});
      })
      .catch(() => {});
    return () => {
      alive = false;
      clearTimeout(timer);
      unsubs.forEach((u) => void u());
    };
  }, [floorId]);
  return { data: sig.value, error: err.value };
}

const errorSigs = new Map<string, Signal<boolean>>();
function errorSig(floorId: string): Signal<boolean> {
  let s = errorSigs.get(floorId);
  if (!s) {
    s = signal(false);
    errorSigs.set(floorId, s);
  }
  return s;
}
