import { isDeviceType, type DeviceType } from './deviceTypes';

/**
 * Device sections of the traffic tile. Each section has a heading and can hold
 * sub headings (groups), e.g. "Personal devices" › "Kid's devices". A device
 * is in at most one place. Devices directly in a section come first, then the
 * groups in order.
 */
export interface DeviceGroup {
  id: string;
  title: string;
  devices: string[];
  /** view only: no blocking from the tile (servers, network gear) */
  viewOnly?: boolean;
}

export interface DeviceSection {
  id: string;
  title: string;
  /** icon in front of the heading; unset = none */
  icon?: DeviceType;
  /** whole section view only (its groups too) */
  viewOnly?: boolean;
  /** devices without a sub heading, in row order */
  devices: string[];
  groups?: DeviceGroup[];
  /** when the section has no devices at all: show this many of the busiest
      devices that are not in another section */
  busiest?: number;
}

/** the parts of the tile options sections are made from */
export interface SectionOptions {
  sections?: DeviceSection[];
  /** before sections existed: top section, second section (servers, view only), media */
  devices?: string[];
  deviceCount?: number;
  infraDevices?: string[];
  mediaDevices?: string[];
}

export interface Place {
  section: string;
  group?: string;
}

const clean = (list: unknown): string[] =>
  Array.isArray(list) ? list.filter((m): m is string => typeof m === 'string') : [];

/** the tile's sections; a tile set up before sections existed gets the old two blocks */
export function sectionsOf(o: SectionOptions): DeviceSection[] {
  if (Array.isArray(o.sections)) {
    return o.sections
      .filter((s) => s && typeof s.id === 'string')
      .map((s) => ({
        ...s,
        title: typeof s.title === 'string' ? s.title : '',
        icon: isDeviceType(s.icon) ? s.icon : undefined,
        devices: clean(s.devices),
        groups: (Array.isArray(s.groups) ? s.groups : [])
          .filter((g) => g && typeof g.id === 'string')
          .map((g) => ({ ...g, title: typeof g.title === 'string' ? g.title : '', devices: clean(g.devices) })),
      }));
  }
  const infra = clean(o.infraDevices);
  const media = clean(o.mediaDevices).filter((m) => !infra.includes(m));
  const lower = new Set([...infra, ...media]);
  const top = clean(o.devices).filter((m) => !lower.has(m));
  const out: DeviceSection[] = [
    {
      id: 'personal',
      title: 'Personal devices',
      icon: 'phone',
      devices: top,
      busiest: top.length ? undefined : Math.max(1, o.deviceCount ?? 8),
    },
  ];
  if (infra.length && media.length) {
    out.push({
      id: 'lower',
      title: 'Network, servers & media',
      icon: 'server',
      devices: [],
      groups: [
        { id: 'servers', title: 'Network & servers', viewOnly: true, devices: infra },
        { id: 'media', title: 'Media', devices: media },
      ],
    });
  } else if (infra.length) {
    out.push({ id: 'servers', title: 'Network & servers', icon: 'server', viewOnly: true, devices: infra });
  } else if (media.length) {
    out.push({ id: 'media', title: 'Media', icon: 'tv', devices: media });
  }
  return out;
}

/** every device placed in a section, in row order */
export function placedMacs(sections: DeviceSection[]): string[] {
  return sections.flatMap((s) => [...s.devices, ...(s.groups ?? []).flatMap((g) => g.devices)]);
}

export function placeOf(sections: DeviceSection[], mac: string): Place | null {
  for (const s of sections) {
    if (s.devices.includes(mac)) return { section: s.id };
    for (const g of s.groups ?? []) if (g.devices.includes(mac)) return { section: s.id, group: g.id };
  }
  return null;
}

export const placeKey = (p: Place | null): string => (p ? (p.group ? `${p.section}/${p.group}` : p.section) : '');

export function parsePlace(key: string): Place | null {
  if (!key) return null;
  const [section, group] = key.split('/');
  return group ? { section, group } : { section };
}

/** take a device out of wherever it is, and (if `to` is set) add it at the end there */
export function moveDevice(sections: DeviceSection[], mac: string, to: Place | null): DeviceSection[] {
  return sections.map((s) => {
    const drop = (l: string[]) => l.filter((m) => m !== mac);
    let devices = drop(s.devices);
    let groups = (s.groups ?? []).map((g) => ({ ...g, devices: drop(g.devices) }));
    if (to && to.section === s.id) {
      if (to.group) groups = groups.map((g) => (g.id === to.group ? { ...g, devices: [...g.devices, mac] } : g));
      else devices = [...devices, mac];
    }
    return { ...s, devices, groups };
  });
}

/** move an item in a list one step up (-1) or down (+1) */
export function shift<T>(list: T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
