import type { HassEntity } from '../lib/types';
import type { EntityEntry } from '../lib/ha/registries';

/**
 * Server card model: one card per machine (an HA device), holding the
 * metrics you pick. Each metric has a "Show as" kind, and the kind decides
 * which part of the card it goes in: dials, numbers and tiles side by side
 * at the top, meters and groups (drive bays, dots) full width in the middle,
 * chips and status lights at the bottom. Inside a part, metrics keep the
 * order of the list.
 */

export type ShowAs = 'dial' | 'number' | 'tile' | 'meter' | 'bays' | 'dots' | 'chip' | 'light';
export type Zone = 'top' | 'middle' | 'bottom';

export const ZONE_OF: Record<ShowAs, Zone> = {
  dial: 'top',
  number: 'top',
  tile: 'top',
  meter: 'middle',
  bays: 'middle',
  dots: 'middle',
  chip: 'bottom',
  light: 'bottom',
};

export const ZONES: { id: Zone; name: string }[] = [
  { id: 'top', name: 'Top · dials, numbers and tiles' },
  { id: 'middle', name: 'Middle · meters and groups' },
  { id: 'bottom', name: 'Bottom · chips and lights' },
];

export const SHOW_LABEL: Record<ShowAs, string> = {
  dial: 'Dial',
  number: 'Number + trend',
  tile: 'Tile',
  meter: 'Meter',
  bays: 'Drive bays',
  dots: 'Dots',
  chip: 'Chip',
  light: 'Status light',
};

/** the kinds one entity can be shown as (groups are made from several) */
export const SINGLE_KINDS: ShowAs[] = ['dial', 'number', 'tile', 'meter', 'chip', 'light'];

export interface DiskDef {
  /** shown under the bay, e.g. "Disk 1" */
  name: string;
  /** % used */
  usage?: string;
  /** on = spinning (Unraid "spin status") */
  spin?: string;
  /** on = a problem (Unraid "health", device_class problem) */
  health?: string;
  temp?: string;
}

export interface ServerMetric {
  /** stable key, for the list and reordering */
  id: string;
  show: ShowAs;
  /** the entity, for every kind but the groups */
  entity?: string;
  /** dots: one dot per entity (on = running) */
  entities?: string[];
  /** drive bays */
  disks?: DiskDef[];
  /** name on the card; empty = from Home Assistant */
  label?: string;
  /** small second line, read from another entity (e.g. "31 GB" used) */
  sub?: string;
  /** scale for dials, meters and fill bars; default 0–100 for %, a
      sensible range for temperatures, none otherwise */
  min?: number;
  max?: number;
  /** amber from / red from (same unit as the entity) */
  warn?: number;
  bad?: number;
  /** a full reading is normal (a camera disk that loops): no amber/red */
  fullOk?: boolean;
  /** also shown when the card is small */
  star?: boolean;
  /** dots in the big view: false = just the dots, without names */
  names?: boolean;
}

export type ServerIcon = 'server' | 'router' | 'pi' | 'vm' | 'nas' | 'desktop' | 'ha';

export const SERVER_ICONS: { id: ServerIcon; name: string; mdi: string }[] = [
  { id: 'server', name: 'Server', mdi: 'mdi:server' },
  { id: 'nas', name: 'NAS', mdi: 'mdi:nas' },
  { id: 'router', name: 'Router', mdi: 'mdi:router-network' },
  { id: 'pi', name: 'Raspberry Pi', mdi: 'mdi:raspberry-pi' },
  { id: 'vm', name: 'Virtual machine', mdi: 'mdi:monitor-shimmer' },
  { id: 'desktop', name: 'Computer', mdi: 'mdi:desktop-tower-monitor' },
  { id: 'ha', name: 'Home Assistant', mdi: 'mdi:home-assistant' },
];

export interface ServerOptions {
  /** card name; empty = the device's name */
  title?: string;
  /** the HA device the card is about (name, subtitle, suggestions) */
  deviceId?: string;
  /** second line under the name; empty = the device's model and version, '-' = none */
  subtitle?: string;
  icon?: ServerIcon;
  /** "up 56 d" in the corner: a timestamp ("up since") or a duration sensor */
  uptimeEntity?: string;
  metrics?: ServerMetric[];
  /** the device's name and model line when it was picked, so a wall screen
      needn't load the device registry just to print them */
  deviceName?: string;
  deviceSub?: string;
  /** what a tap on the card opens; unset = the big view from a small card,
      the reading that was tapped from a larger one */
  tap?: 'detail' | 'reading';
  /** the big view (ServerPopup). No list of its own = everything on the card
      plus whatever else the machine has (autoDetail) */
  detail?: { metrics?: ServerMetric[]; fontScale?: number };
}

export const serverName = (o: ServerOptions): string => o.title?.trim() || o.deviceName || 'Server';

export type Tone = 'ok' | 'warn' | 'bad' | 'cool' | 'accent' | 'idle';

export const newMetricId = (): string =>
  `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* ---------- reading an entity ---------- */

export interface Reading {
  /** numeric value, when the state is a number */
  value: number | null;
  /** what to print: "22", "Up to date", "connected" */
  text: string;
  /** printed small after the number */
  unit: string;
  /** 0–100 on the metric's scale; null = no scale known */
  pct: number | null;
  /** scale + limits as fractions of the scale (for meters) */
  warnAt: number | null;
  badAt: number | null;
  tone: Tone;
  /** unavailable / unknown */
  dead: boolean;
}

const unitOf = (e: HassEntity | undefined): string =>
  typeof e?.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : '';
const classOf = (e: HassEntity | undefined): string =>
  typeof e?.attributes.device_class === 'string' ? e.attributes.device_class : '';

export function isTemp(e: HassEntity | undefined): boolean {
  const u = unitOf(e);
  return classOf(e) === 'temperature' || u === '°C' || u === '°F';
}

/** default scale and limits for a numeric entity */
export function defaults(e: HassEntity | undefined): {
  min?: number;
  max?: number;
  warn?: number;
  bad?: number;
} {
  const u = unitOf(e);
  if (u === '%') return { min: 0, max: 100, warn: 60, bad: 85 };
  if (isTemp(e)) {
    return u === '°F' ? { min: 68, max: 212, warn: 158, bad: 185 } : { min: 20, max: 100, warn: 70, bad: 85 };
  }
  return {};
}

const RATE_UNITS: Record<string, string> = {
  'Mbit/s': 'Mb/s',
  'kbit/s': 'kb/s',
  'Gbit/s': 'Gb/s',
  'bit/s': 'b/s',
};

/** 4938 MiB → 4.8 GB; bit rates shortened; others as Home Assistant gives them */
export function niceUnit(v: number, unit: string): { v: number; unit: string } {
  if ((unit === 'MiB' || unit === 'MB') && Math.abs(v) >= 1024) return { v: v / 1024, unit: 'GB' };
  if (unit === 'MiB') return { v, unit: 'MB' };
  if (unit === 'GiB') return { v, unit: 'GB' };
  if (unit === 'TiB') return { v, unit: 'TB' };
  return { v, unit: RATE_UNITS[unit] ?? unit };
}

export function fmtNum(v: number, unit: string): string {
  const a = Math.abs(v);
  if (unit === '%' || unit === '°C' || unit === '°F' || a >= 100) return String(Math.round(v));
  if (a >= 10) return (Math.round(v * 10) / 10).toString();
  if (a >= 1) return (Math.round(v * 10) / 10).toString();
  if (a === 0) return '0';
  return (Math.round(v * 100) / 100).toString();
}

/** "56 d", "5 h", "12 min" since a time */
export function ageText(ms: number): string {
  const s = Math.max(0, ms / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`;
  if (s < 48 * 3600) return `${Math.round(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

const DURATION_S: Record<string, number> = { s: 1, min: 60, h: 3600, d: 86400 };

/** how long a machine has been up, from a timestamp or a duration sensor */
export function uptimeText(e: HassEntity | undefined, now = Date.now()): string | null {
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return null;
  const n = Number(e.state);
  const mult = DURATION_S[unitOf(e)];
  if (Number.isFinite(n) && mult) return ageText(n * mult * 1000);
  const t = Date.parse(e.state);
  return Number.isFinite(t) ? ageText(now - t) : null;
}

const GOOD_WORDS = /^(connected|started|online|ok|healthy|running|home|on|up|idle|ready|normal)$/i;
const BAD_WORDS = /^(disconnected|offline|error|failed|failure|problem|stopped|down|degraded|critical)$/i;

function binaryReading(e: HassEntity, on: boolean): { text: string; tone: Tone } {
  const dc = classOf(e);
  if (e.entity_id.startsWith('update.') || dc === 'update' || dc === 'firmware')
    return on ? { text: 'Update', tone: 'cool' } : { text: 'Up to date', tone: 'ok' };
  if (['problem', 'safety', 'smoke', 'gas', 'moisture', 'tamper', 'carbon_monoxide'].includes(dc))
    return on ? { text: 'Problem', tone: 'bad' } : { text: 'OK', tone: 'ok' };
  if (dc === 'connectivity') return on ? { text: 'Connected', tone: 'ok' } : { text: 'Offline', tone: 'bad' };
  if (dc === 'running') return on ? { text: 'Running', tone: 'accent' } : { text: 'Idle', tone: 'ok' };
  return on ? { text: 'On', tone: 'ok' } : { text: 'Off', tone: 'idle' };
}

/** everything a metric needs to draw one entity */
export function read(m: ServerMetric, e: HassEntity | undefined): Reading {
  const blank: Reading = {
    value: null,
    text: '—',
    unit: '',
    pct: null,
    warnAt: null,
    badAt: null,
    tone: 'idle',
    dead: true,
  };
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return blank;
  const id = e.entity_id;
  const domain = id.slice(0, id.indexOf('.'));
  if (['binary_sensor', 'switch', 'input_boolean', 'update', 'light', 'fan'].includes(domain)) {
    const r = binaryReading(e, e.state === 'on');
    return { ...blank, dead: false, ...r };
  }
  const dc = classOf(e);
  if (dc === 'timestamp' || dc === 'uptime') {
    const t = Date.parse(e.state);
    return { ...blank, dead: false, text: Number.isFinite(t) ? ageText(Date.now() - t) : e.state, tone: 'idle' };
  }
  const n = Number(e.state);
  if (e.state.trim() === '' || !Number.isFinite(n)) {
    const tone: Tone = GOOD_WORDS.test(e.state) ? 'ok' : BAD_WORDS.test(e.state) ? 'bad' : 'idle';
    const text = e.state.charAt(0).toUpperCase() + e.state.slice(1).replace(/_/g, ' ');
    return { ...blank, dead: false, text, tone };
  }
  const raw = unitOf(e);
  const d = defaults(e);
  const min = m.min ?? d.min;
  const max = m.max ?? d.max;
  const warn = m.fullOk ? undefined : (m.warn ?? d.warn);
  const bad = m.fullOk ? undefined : (m.bad ?? d.bad);
  const scaled = min !== undefined && max !== undefined && max > min;
  const frac = (x: number | undefined) =>
    scaled && x !== undefined ? Math.max(0, Math.min(1, (x - min!) / (max! - min!))) : null;
  let tone: Tone;
  if (m.fullOk) tone = 'accent';
  else if (bad !== undefined && n >= bad) tone = 'bad';
  else if (warn !== undefined && n >= warn) tone = 'warn';
  else if (warn !== undefined || bad !== undefined) tone = 'ok';
  else tone = /\/s$/.test(raw) ? 'cool' : 'idle';
  const nice = niceUnit(n, raw);
  return {
    value: n,
    text: fmtNum(nice.v, nice.unit),
    unit: nice.unit,
    pct: scaled ? frac(n)! * 100 : null,
    warnAt: frac(warn),
    badAt: frac(bad),
    tone,
    dead: false,
  };
}

/** a short second line from another entity: "31.5 GB", "connected" */
export function subText(e: HassEntity | undefined): string {
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return '';
  const n = Number(e.state);
  if (e.state.trim() !== '' && Number.isFinite(n)) {
    const nice = niceUnit(n, unitOf(e));
    return `${fmtNum(nice.v, nice.unit)} ${nice.unit}`.trim();
  }
  return e.state;
}

/* ---------- names and icons ---------- */

const LABELS: [RegExp, string][] = [
  [/^(cpu|processor) (usage|use|utili[sz]ation|load %)$/i, 'CPU'],
  [/^(ram|memory) (usage|utili[sz]ation)$/i, 'Memory'],
  [/^(cpu|processor) temperature$/i, 'CPU temp'],
  [/^cpu_thermal \d+ temperature$/i, 'CPU temp'],
  [/^tctl temperature$/i, 'CPU temp'],
  [/^\/ disk usage$|^disk usage \/$/i, 'Disk'],
  [/^array usage$/i, 'Array'],
  [/^storage utili[sz]ation$/i, 'Storage'],
  [/^container updates available$/i, 'Updates'],
  [/^cpu power$/i, 'CPU power'],
  [/^parity check running$/i, 'Parity check'],
  [/^state$/i, 'State'],
];

/** "Tower CPU usage" → "CPU" */
export function shortLabel(full: string, deviceName = ''): string {
  let s = full.trim();
  if (deviceName && s.toLowerCase().startsWith(deviceName.toLowerCase() + ' '))
    s = s.slice(deviceName.length + 1);
  for (const [re, name] of LABELS) if (re.test(s)) return name;
  s = s.replace(/ temperature$/i, ' temp');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : full;
}

/** an MDI icon name for a metric (HA's own icon wins) */
export function metricIcon(e: HassEntity | undefined, entityId: string): string {
  const own = e?.attributes.icon;
  if (typeof own === 'string' && own.startsWith('mdi:')) return own;
  const id = entityId.toLowerCase();
  const dc = classOf(e);
  if (/cpu|processor/.test(id) && !/temp|thermal|power/.test(id)) return 'mdi:cpu-64-bit';
  if (/ram|memory/.test(id)) return 'mdi:memory';
  if (dc === 'temperature' || /temp|thermal/.test(id)) return 'mdi:thermometer';
  if (dc === 'power' || /power/.test(id)) return 'mdi:flash';
  if (/parity/.test(id)) return 'mdi:shield-check';
  if (/update/.test(id) || dc === 'firmware') return 'mdi:package-up';
  if (/container|docker/.test(id)) return 'mdi:docker';
  // a VM's own on/off switch (not every entity of a machine called "… VM")
  if (id.startsWith('switch.') && /_vm_/.test(id)) return 'mdi:monitor';
  if (/storage|recording/.test(id)) return 'mdi:cctv';
  if (/disk|array|usage|_fs_|cache/.test(id)) return 'mdi:harddisk';
  if (/_rx$|inbound|_in_|throughput_in|download/.test(id)) return 'mdi:download';
  if (/_tx$|outbound|_out_|throughput_out|upload/.test(id)) return 'mdi:upload';
  if (/uptime|up_since|last_boot/.test(id) || dc === 'timestamp') return 'mdi:clock-outline';
  if (/fan/.test(id)) return 'mdi:fan';
  if (/load/.test(id)) return 'mdi:speedometer';
  if (/state|status|connect/.test(id)) return 'mdi:lan-connect';
  return 'mdi:gauge';
}

/** the kind a newly added entity starts as */
export function guessShow(e: HassEntity | undefined, entityId: string): ShowAs {
  const domain = entityId.slice(0, entityId.indexOf('.'));
  if (domain !== 'sensor' && domain !== 'number' && domain !== 'input_number') return 'light';
  const dc = classOf(e);
  if (dc === 'timestamp' || dc === 'uptime') return 'chip';
  if (!e || !Number.isFinite(Number(e.state))) return 'chip';
  if (isTemp(e)) return 'dial';
  if (unitOf(e) === '%') return 'meter';
  return 'number';
}

/** the kind a metric starts as when it is added to one part of the card */
export function showIn(zone: Zone, e: HassEntity | undefined, entityId: string): ShowAs {
  const guess = guessShow(e, entityId);
  if (ZONE_OF[guess] === zone) return guess;
  if (zone === 'bottom') return 'chip';
  if (zone === 'middle') return 'meter';
  return unitOf(e) === '%' ? 'dial' : 'tile';
}

/* ---------- suggestions from a device ---------- */

export interface DeviceLike {
  id: string;
  name: string;
  manufacturer?: string | null;
  model?: string | null;
  sw_version?: string | null;
}

export function guessIcon(d: DeviceLike): ServerIcon {
  const s = `${d.name} ${d.manufacturer ?? ''} ${d.model ?? ''}`.toLowerCase();
  if (/raspberry|\bpi\b/.test(s)) return 'pi';
  if (/udm|unifi|gateway|router|ubiquiti/.test(s)) return 'router';
  if (/system monitor|home assistant/.test(s)) return 'ha';
  if (/\bvm\b|virtual|qemu|kvm/.test(s)) return 'vm';
  if (/synology|qnap|\bnas\b|truenas/.test(s)) return 'nas';
  return 'server';
}

/** "Unraid 7.3.4", "UDM SE · 7.4.118" */
export function autoSubtitle(d: DeviceLike | undefined): string {
  if (!d) return '';
  const model = (d.model ?? '').trim();
  const ver = (d.sw_version ?? '').trim();
  if (model && ver && model.includes(ver)) return model;
  return [model, ver].filter(Boolean).join(' · ');
}

const DISK_RE = /_disk_([a-z0-9]+)_(usage|health|spin_status|temperature|temp)$/;
const SKIP_DISKS = new Set(['flash', 'boot']);
const NET_SKIP = /(^|_)(lo|docker\d*|tunl\d*|tailscale\d*|hassio|veth\w*|br-\w+|virbr\d*|vnet\d*|wg\d*)(_|$)/;

export function diskName(key: string): string {
  const m = /^([a-z]+)(\d*)$/.exec(key);
  if (!m) return key;
  const word = m[1].charAt(0).toUpperCase() + m[1].slice(1);
  return m[2] ? `${word} ${m[2]}` : word;
}

function diskOrder(key: string): number {
  if (key.startsWith('parity')) return 0;
  if (/^disk\d/.test(key)) return 100 + Number(key.slice(4));
  if (key.startsWith('cache')) return 300 + (Number(key.slice(5)) || 0);
  return 500;
}

/** the disks a device reports (Unraid: …_disk_<name>_usage/health/spin_status) */
export function findDisks(entityIds: string[]): { key: string; disk: DiskDef }[] {
  const by = new Map<string, DiskDef>();
  for (const id of entityIds) {
    const m = DISK_RE.exec(id);
    if (!m) continue;
    const [, key, what] = m;
    const d = by.get(key) ?? { name: diskName(key) };
    if (what === 'usage' && id.startsWith('sensor.')) d.usage = id;
    else if (what === 'health') d.health = id;
    else if (what === 'spin_status') d.spin = id;
    else if (id.startsWith('sensor.')) d.temp = id;
    by.set(key, d);
  }
  return [...by.entries()]
    .sort((a, b) => diskOrder(a[0]) - diskOrder(b[0]) || a[0].localeCompare(b[0]))
    .map(([key, disk]) => ({ key, disk }));
}

/**
 * A pool's second drive (cache2 next to cache): Unraid reports the pool's use
 * on the first one only. `hasUse` says whether a disk shows a fill level now.
 */
export function isMirror(d: DiskDef, all: DiskDef[], hasUse: (d: DiskDef) => boolean): boolean {
  if (hasUse(d)) return false;
  const pool = /^([a-z]+)\d+$/.exec(diskKey(d))?.[1];
  if (!pool || pool === 'disk' || pool === 'parity') return false;
  return all.some((x) => diskKey(x) === pool && !!x.usage);
}

export interface ParityIds {
  /** on = parity is not valid */
  invalid: string[];
  running: string[];
  progress: string[];
  /** when the last check ended (switched off in HA until someone wants it) */
  last: string[];
}

/** the array's parity entities that go with a parity drive, by the names Unraid gives them */
export function parityIds(d: DiskDef): ParityIds | null {
  if (!/^parity\d*$/.test(diskKey(d))) return null;
  const pre = new Set<string>();
  for (const id of [d.health, d.spin, d.usage, d.temp]) {
    const m = id ? /^[a-z_]+\.(.+)_disk_parity\d*_[a-z_]+$/.exec(id) : null;
    if (m) pre.add(m[1]);
  }
  const ids = (domain: string, name: string) => [...pre].map((x) => `${domain}.${x}_${name}`);
  return {
    invalid: ids('binary_sensor', 'parity_valid'),
    running: ids('binary_sensor', 'parity_check_running'),
    progress: ids('sensor', 'parity_progress'),
    last: ids('sensor', 'last_parity_check'),
  };
}

/** "today", "75 d ago", "3 y ago" */
export function daysAgo(days: number): string {
  if (days < 1) return 'today';
  return days < 730 ? `${days} d ago` : `${Math.floor(days / 365)} y ago`;
}

/** "cache2" from any of the disk's entities; the shown name can be changed */
function diskKey(d: DiskDef): string {
  for (const id of [d.usage, d.health, d.spin, d.temp]) {
    const m = id ? DISK_RE.exec(id) : null;
    if (m) return m[1];
  }
  return '';
}

export const isSkippedDisk = (key: string) => SKIP_DISKS.has(key);

/** the dot groups a device offers: its containers and its VMs */
export function findDotGroups(entityIds: string[]): { label: string; entities: string[] }[] {
  const out: { label: string; entities: string[] }[] = [];
  const cont = entityIds.filter((id) => id.startsWith('switch.') && /_container_/.test(id)).sort();
  if (cont.length) out.push({ label: 'Containers', entities: cont });
  const vms = entityIds.filter((id) => id.startsWith('switch.') && /_vm_/.test(id)).sort();
  if (vms.length) out.push({ label: 'VMs', entities: vms });
  return out;
}

/** the update entity for a container switch, when HA has one */
export function updateFor(entityId: string): string[] {
  const m = /^switch\.(.+)$/.exec(entityId);
  if (!m) return [];
  return [`update.${m[1]}_update`, `binary_sensor.${m[1]}_update`];
}

export interface Suggestion {
  metrics: ServerMetric[];
  uptimeEntity?: string;
  icon: ServerIcon;
}

/**
 * A good first card for a device: CPU, memory and the CPU temperature as
 * dials, disk/array use as a meter, drive bays and container dots when the
 * device has them, network as numbers, a few chips (power, updates,
 * firmware, parity). Everything stays editable.
 */
export function suggest(
  device: DeviceLike,
  entries: EntityEntry[],
  stateOf: (id: string) => HassEntity | undefined,
): Suggestion {
  const live = entries.filter((en) => en.disabled_by === null && en.device_id === device.id);
  const ids = live.map((en) => en.entity_id);
  // an entity HA knows, even while the machine is offline (HA keeps its unit
  // and device class), so a card can be set up for a machine that is down
  const has = (id: string) => !!stateOf(id);
  const sensors = ids.filter((id) => id.startsWith('sensor.') && has(id));
  const pct = (id: string) => unitOf(stateOf(id)) === '%';
  const first = (re: RegExp, extra: (id: string) => boolean = () => true) =>
    sensors.find((id) => re.test(id) && extra(id));

  const metrics: ServerMetric[] = [];
  const add = (show: ShowAs, entity: string | undefined, more: Partial<ServerMetric> = {}) => {
    if (!entity || metrics.some((m) => m.entity === entity)) return;
    metrics.push({ id: newMetricId(), show, entity, ...more });
  };

  // top: CPU, memory, temperature
  // busy CPU: amber from 75 %, red from 90 %; memory is mostly cache on a
  // healthy machine: amber from 80 %, red from 92 %
  add('dial', first(/(cpu|processor)_(usage|use|utili[sz]ation)(_\d+)?$/, pct), {
    star: true,
    warn: 75,
    bad: 90,
  });
  const memUsed = first(/(ram|memory)_(used|use)(_\d+)?$/, (id) => !pct(id));
  add('dial', first(/(ram|memory)_(usage|utili[sz]ation)(_\d+)?$/, pct), {
    star: true,
    sub: memUsed,
    warn: 80,
    bad: 92,
  });
  const temps = sensors.filter((id) => isTemp(stateOf(id)));
  add(
    'dial',
    temps.find((id) => /cpu_temp|cpu_thermal|tctl|package|soc/.test(id)) ??
      temps.find((id) => !/nvme|composite|disk|acpi|adc|gpu/.test(id)),
    { star: true },
  );

  // middle: drives, storage use, containers
  const disks = findDisks(ids).filter((d) => !isSkippedDisk(d.key));
  if (disks.length >= 2) metrics.push({ id: newMetricId(), show: 'bays', label: 'Drives', disks: disks.map((d) => d.disk) });
  // storage fills up on purpose: amber from 85 %, red from 95 %
  const roomy = { warn: 85, bad: 95 };
  add('meter', first(/array_usage$/, pct), roomy);
  add('meter', first(/(^sensor\.[a-z0-9_]+?_disk_usage|disk_usage)$/, (id) => pct(id) && !DISK_RE.test(id)), roomy);
  // a camera recorder's disk is always full: it records over the oldest video
  add('meter', first(/storage_utili[sz]ation$/, pct), { fullOk: true });
  for (const g of findDotGroups(ids)) {
    metrics.push({ id: newMetricId(), show: 'dots', label: g.label, entities: g.entities });
  }

  // network in/out of the main interface
  const rates = sensors.filter(
    (id) => /\/s$/.test(unitOf(stateOf(id))) && !NET_SKIP.test(id.replace(/^sensor\./, '')) && !/disk_(read|write)/.test(id),
  );
  add('number', rates.find((id) => /(_rx|inbound|throughput_in|_in)(_\w+)?$/.test(id)), { label: 'Network in' });
  add('number', rates.find((id) => /(_tx|outbound|throughput_out|_out)(_\w+)?$/.test(id)), { label: 'Network out' });

  // bottom: chips and lights
  add('chip', first(/cpu_power$/));
  add('chip', first(/container_updates_available$/));
  add('chip', first(/load_1_min$|cpu_load$/));
  const firmware = ids.find((id) => id.startsWith('update.') && !/_container_/.test(id) && has(id));
  add('chip', firmware, { label: 'Firmware' });
  add('light', ids.find((id) => /parity_check_running$/.test(id)), { label: 'Parity check' });
  add('light', ids.find((id) => /mover_active$/.test(id)), { label: 'Mover' });
  add('light', sensors.find((id) => /_state(_\d+)?$/.test(id) && !Number.isFinite(Number(stateOf(id)?.state))), {
    label: 'State',
  });

  const uptimeEntity = sensors.find((id) => {
    const dc = classOf(stateOf(id));
    return (dc === 'timestamp' || dc === 'uptime') && /up_?since|uptime|last_boot/.test(id);
  });
  return { metrics, uptimeEntity, icon: guessIcon(device) };
}

/** a group with more names than this takes a full row of the big view */
export const MANY_NAMES = 6;

/**
 * The big view's metrics while none were picked for it: the suggested set in
 * its usual order, with the card's own version of a metric where it has one
 * (its name, limits, kind), then whatever else is on the card. Containers and
 * VMs come from the machine as it is now, so new ones show up by themselves.
 */
export function autoDetail(card: ServerMetric[], suggested: ServerMetric[]): ServerMetric[] {
  const left = [...card];
  const same = (a: ServerMetric, b: ServerMetric) =>
    a.entity
      ? a.entity === b.entity
      : a.show === b.show && (a.show === 'bays' || (a.label ?? '') === (b.label ?? ''));
  const out = suggested.map((x) => {
    const i = left.findIndex((m) => same(m, x));
    if (i < 0) return x;
    const [own] = left.splice(i, 1);
    if (x.show === 'dots') return { ...own, entities: x.entities };
    if (x.show === 'bays') {
      const key = (d: DiskDef) => d.usage ?? d.health ?? d.spin ?? d.name;
      const have = new Set((own.disks ?? []).map(key));
      return { ...own, disks: [...(own.disks ?? []), ...(x.disks ?? []).filter((d) => !have.has(key(d)))] };
    }
    return own;
  });
  // the containers fill a row of their own: after the smaller parts, so those
  // can sit next to each other
  const long = (m: ServerMetric) => m.show === 'dots' && (m.entities?.length ?? 0) > MANY_NAMES;
  const all = [...out, ...left];
  return [...all.filter((m) => !long(m)), ...all.filter(long)];
}

const KINDS = new Set<string>(Object.keys(ZONE_OF));

/** the saved metric list, minus anything broken (a hand-edited profile) */
export function cleanMetrics(list: unknown): ServerMetric[] {
  if (!Array.isArray(list)) return [];
  return list.filter((m): m is ServerMetric => {
    if (!m || typeof m !== 'object') return false;
    const x = m as ServerMetric;
    if (typeof x.id !== 'string' || !KINDS.has(x.show)) return false;
    if (x.show === 'bays') return Array.isArray(x.disks);
    if (x.show === 'dots') return Array.isArray(x.entities);
    return typeof x.entity === 'string' && x.entity.includes('.');
  });
}
