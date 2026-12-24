import { at } from './base';
import { touchUnlock, unlockHeaders } from './pin';

/** Client for the change history (server/history.mjs): who entered the PIN,
    on which screen, and what was changed. Looking needs no PIN. */

export type HistoryKind =
  | 'unlock'
  | 'wrong'
  | 'lockout'
  | 'pin'
  | 'app'
  | 'device'
  | 'profile'
  | 'pills'
  | 'connection'
  | 'action'
  | 'passkey';

export interface HistoryItem {
  id: string;
  /** ms */
  at: number;
  kind: HistoryKind;
  /** the unlock this belongs to */
  group: string;
  text: string;
  /** what is different, for a dashboard */
  lines?: string[];
  who: string;
  screen: { ip: string; name?: string; device: string; away?: boolean };
  /** the dashboard that screen showed */
  profile?: string;
  /** a block went on (true) or off */
  on?: boolean;
  mac?: string;
  device?: string;
  appId?: number;
  app?: string;
  /** wrong PINs before this unlock */
  tries?: number;
  /** what the PIN was asked for */
  why?: string;
  /** what was done with this unlock, oldest first (only in the list of everything) */
  did?: HistoryItem[];
  /** copied from UniFi's own log, from before haview kept a history */
  imported?: boolean;
  post?: 'wait' | 'queued' | 'sent' | 'failed';
}

export interface HistoryPage {
  items: HistoryItem[];
  more: boolean;
  /** null = no messages set up */
  posting: { channel: string; waiting: number } | null;
}

export type HistoryFilter = 'all' | 'firewall' | 'settings' | 'pin';

export async function fetchHistory(q: {
  kind?: HistoryFilter;
  mac?: string;
  /** an app id, or 'all' for the whole-device block */
  app?: number | 'all';
  before?: number;
  limit?: number;
}): Promise<HistoryPage> {
  const p = new URLSearchParams();
  if (q.kind && q.kind !== 'all') p.set('kind', q.kind);
  if (q.mac) p.set('mac', q.mac);
  if (q.app !== undefined) p.set('app', String(q.app));
  if (q.before) p.set('before', String(q.before));
  if (q.limit) p.set('limit', String(q.limit));
  const r = await fetch(at(`/config/history?${p}`), { cache: 'no-store' });
  if (!r.ok) throw new Error(`Server returned ${r.status}.`);
  return (await r.json()) as HistoryPage;
}

/** something done in Home Assistant after the PIN: haview's server doesn't see
    it, so this screen tells it. A history that can't be reached stops nothing. */
export function noteAction(
  a: { what: 'batteryReplaced' | 'batteryNotReplaced'; name: string } | { what: 'usenetBlock'; gb: number },
): void {
  void fetch(at('/config/history'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...unlockHeaders() },
    body: JSON.stringify(a),
  }).then(
    (r) => r.ok && touchUnlock(),
    () => undefined,
  );
}

/** "Kitchen screen", or what is known about a device without a name */
export function screenName(s: HistoryItem['screen']): string {
  if (s.name) return s.name;
  if (s.away) return `${s.device}, outside the house`;
  return s.ip ? `${s.device} (${s.ip})` : s.device;
}
