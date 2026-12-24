/** Client for the server's /unifi/* endpoints (see server/unifi.mjs). */

export interface TrafficApp {
  /** compound DPI id = category * 65536 + application */
  id: number;
  cat: number;
  app: number;
  name: string | null;
  catName: string | null;
  total: number;
}

export interface TrafficClient {
  mac: string;
  name: string;
  wired: boolean;
  total: number;
  /** bytes downloaded / uploaded in the window, all apps */
  down: number;
  up: number;
  /** [appId, downBytes, upBytes] */
  usage: [number, number, number][];
}

export interface HaviewBlock {
  policyId: string;
  mac: string;
  appId: number;
  enabled: boolean;
}

/** when a timed UniFi rule runs (the gateway's local time) */
export interface RuleWindow {
  allDay: boolean;
  /** "HH:MM"; an end before the start runs past midnight */
  start?: string;
  end?: string;
  /** 'mon'…'sun'; missing = every day */
  days?: string[];
  /** one-off date, or a date range (YYYY-MM-DD) */
  on?: string;
  from?: string;
  to?: string;
}

export interface OtherRule {
  name: string;
  action: 'block' | 'allow';
  index: number;
  scheduled: boolean;
  when?: RuleWindow;
}

export interface DeviceBlock {
  policyId: string;
  mac: string;
  enabled: boolean;
}

export interface DeviceSeen {
  first: number;
  last: number;
  online: boolean;
  /** UniFi fingerprint: device family / category ids (0 = unknown) */
  fam?: number;
  cat?: number;
}

export interface TrafficData {
  ok: true;
  canBlock: boolean;
  /** changes need a PIN unlock first */
  pinRequired?: boolean;
  start: number;
  end: number;
  clients: TrafficClient[];
  apps: TrafficApp[];
  blocks: HaviewBlock[];
  /** haview "block all internet" rules */
  deviceBlocks: DeviceBlock[];
  /** hand-made rules that block a whole device, key = MAC */
  otherDeviceRules: Record<string, OtherRule[]>;
  /** key `${mac}|${appId}` */
  otherRules: Record<string, OtherRule[]>;
  namesFromApiKey: boolean;
  /** names of every client UniFi knows (mac → name), also the ones with no traffic in the window */
  deviceNames?: Record<string, string>;
  /** picture from UniFi's device catalogue, per MAC, where one fits */
  pictures?: Record<string, string>;
  /** UniFi first / last seen (unix seconds) and whether it is connected now */
  seen?: Record<string, DeviceSeen>;
}

export const WINDOWS: { seconds: number; label: string }[] = [
  { seconds: 300, label: '5 min' },
  { seconds: 900, label: '15 min' },
  { seconds: 1800, label: '30 min' },
  { seconds: 3600, label: '1 h' },
  { seconds: 86400, label: '24 h' },
  { seconds: 604800, label: '7 d' },
];

export const UNIDENTIFIED_APP = 255 * 65536 + 65535;

async function readError(r: Response): Promise<string> {
  try {
    const b = await r.json();
    if (b && typeof b.error === 'string') return b.error;
  } catch {
    /* not JSON */
  }
  return r.status === 503 ? 'UniFi is not set up for haview yet.' : `Server returned ${r.status}.`;
}

/** `names`: MACs to get UniFi names for even when they had no traffic in the window */
export async function fetchTraffic(seconds: number, names: string[] = []): Promise<TrafficData> {
  const q = names.length ? `&names=${encodeURIComponent(names.join(','))}` : '';
  const r = await fetch(at(`/unifi/traffic?window=${seconds}${q}`), { cache: 'no-store' });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as TrafficData;
}

export async function fetchLive(): Promise<Record<string, { down: number; up: number }>> {
  const r = await fetch(at('/unifi/live'), { cache: 'no-store' });
  if (!r.ok) throw new Error(await readError(r));
  return ((await r.json()) as { rates: Record<string, { down: number; up: number }> }).rates;
}

/** Plex streams inside the house (UniFi only counts internet traffic) */
export interface PlexHome {
  ok: true;
  /** bytes Plex sent to each player in the window, by the player's MAC */
  byMac: Record<string, number>;
  /** MAC of the Plex server, if UniFi knows it: its row shows everything it sent */
  server?: string;
  /** all in-house Plex traffic in the window */
  total: number;
  /** players haview can't tie to a MAC yet (never seen playing while haview watched) */
  unmatched: { name: string; bytes: number }[];
  /** streams to players outside the house, by the player's MAC where known */
  awayByMac: Record<string, number>;
  /** all streams to players outside the house */
  away: number;
  /** who streamed from outside: player, Plex account, bytes */
  awayList: { player: string; account: string; bytes: number; mac?: string }[];
  /** whole hours from Plex's hourly history, so a little more than the window */
  approx?: boolean;
  /** short window not collected yet: minutes until it is */
  pending?: number;
}

/** null when Plex isn't set up on the container */
export async function fetchPlexHome(window: number): Promise<PlexHome | null> {
  const r = await fetch(at(`/plex/bandwidth?window=${window}`), { cache: 'no-store' });
  if (r.status === 404 || r.status === 503) return null;
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as PlexHome;
}

export interface NameList {
  apps: Record<string, string>;
  cats: Record<string, string>;
}

let namesPromise: Promise<NameList> | null = null;

/** All app/category names, fetched once per page load (they rarely change). */
export function fetchNames(): Promise<NameList> {
  if (!namesPromise) {
    namesPromise = fetch(at('/unifi/names'), { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error(await readError(r));
        return (await r.json()) as NameList;
      })
      .catch((e) => {
        namesPromise = null; // retry next time
        throw e;
      });
  }
  return namesPromise;
}

/* ---------- PIN: one for blocks and settings, see lib/pin.ts ---------- */

export { unlock, lock } from '../lib/pin';
import { at } from '../lib/base';
import { needsPin, touchUnlock, unlockHeaders } from '../lib/pin';

export class PinNeededError extends Error {}

async function postChange(url: string, body: unknown): Promise<Response> {
  const r = await fetch(at(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...unlockHeaders() },
    body: JSON.stringify(body),
  });
  if (await needsPin(r)) throw new PinNeededError('Enter the PIN to change blocks.');
  if (r.ok) touchUnlock();
  return r;
}

/** what happens to the device's connection after a change (see reconnectSoon in server/unifi.mjs) */
export type Reconnect = 'wifi' | 'wired' | 'offline' | 'unknown' | 'unchanged';

/** sentence to add to the "blocked / unblocked" message, with a leading space */
export function reconnectNote(r: Reconnect | undefined): string {
  if (r === 'wifi') return ' Reconnecting its Wi-Fi…';
  if (r === 'wired') return " It's wired, so it can't be reconnected from here; open connections may take a few minutes to follow.";
  if (r === 'unknown') return " Couldn't reconnect it; open connections may take a few minutes to follow.";
  return '';
}

export async function setBlock(
  mac: string,
  appId: number,
  block: boolean,
): Promise<{ blocked: boolean; overriddenBy: OtherRule[]; reconnect?: Reconnect }> {
  const r = await postChange('/unifi/block', { mac, appId, block });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { blocked: boolean; overriddenBy: OtherRule[]; reconnect?: Reconnect };
}

export function appLabel(a: Pick<TrafficApp, 'id' | 'cat' | 'app' | 'name'>, labels?: Record<string, string>): string {
  const custom = labels?.[String(a.id)];
  if (custom && custom.trim()) return custom.trim();
  return a.name || `App ${a.cat}/${a.app}`;
}

export function fmtBytes(n: number): string {
  if (n < 1000) return `${Math.round(n)} B`;
  const units = ['kB', 'MB', 'GB', 'TB'];
  let v = n / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(1)} ${units[i]}`;
}

/** bytes/s → "12 Mbit/s" */
export function fmtRate(bytesPerSec: number): string {
  const bits = bytesPerSec * 8;
  if (bits < 1000) return '0';
  if (bits < 1e6) return `${Math.round(bits / 1e3)} kbit/s`;
  if (bits < 1e9) return `${(bits / 1e6).toFixed(bits < 1e7 ? 1 : 0)} Mbit/s`;
  return `${(bits / 1e9).toFixed(1)} Gbit/s`;
}

export async function setDeviceBlock(mac: string, block: boolean): Promise<{ blocked: boolean; reconnect?: Reconnect }> {
  const r = await postChange('/unifi/block-device', { mac, block });
  if (!r.ok) throw new Error(await readError(r));
  return (await r.json()) as { blocked: boolean; reconnect?: Reconnect };
}

/** "online", "4 min ago", "3 h ago", "2 d ago" */
export function fmtAgo(seen: DeviceSeen | undefined, now = Date.now()): string {
  if (!seen || !seen.last) return '–';
  if (seen.online) return 'online';
  const s = Math.max(0, Math.round(now / 1000 - seen.last));
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/** "online", "today 14:05", "yesterday 22:36", "Dec 2 09:10" (this device's clock) */
export function fmtSeenAt(seen: DeviceSeen | undefined, now = new Date()): string {
  if (!seen || !seen.last) return '–';
  if (seen.online) return 'online';
  return fmtStamp(seen.last, now);
}

export function fmtStamp(unix: number, now = new Date()): string {
  const d = new Date(unix * 1000);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `today ${time}`;
  if (diff === 1) return `yesterday ${time}`;
  const date = d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
  return `${date} ${time}`;
}
