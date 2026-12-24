import { at } from './base';
import { useEffect, useState } from 'preact/hooks';
import { currentProfileName } from './profiles';

/**
 * The System alerts feed (Slack and Discord channels, haview's incoming
 * webhooks; Settings → Connections), shared by the System alerts card and
 * the header's alert pill. The haview server (server/alerts.mjs) holds the
 * tokens and the read state, per profile; marking read never touches Slack.
 */

export interface AlertItem {
  id: string;
  at: number;
  text: string;
  /** the text with its chat formatting (*bold* _italic_ …), when it has any */
  md?: string;
  title?: string;
  author?: string;
  level: 'bad' | 'warn' | 'ok' | 'info';
  source: string;
  sourceName?: string;
  unread: boolean;
}

export type AlertsLoad =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; items: AlertItem[]; unread: number; configured: boolean; missing: string[] };

const POLL_MS = 15 * 1000;
/** fired after something was marked read, so every card and pill catches up */
export const READ_EVENT = 'haview:alerts-read';
const HEADERS = { 'Content-Type': 'application/json', 'X-Haview': '1' };

/**
 * Poll the feed: newest `limit` alerts of these sources (none = all).
 * `unreadOnly` leaves read ones out (the header pill).
 */
export function useAlerts(sources: string[], limit: number, opts: { unreadOnly?: boolean } = {}) {
  const [load, setLoad] = useState<AlertsLoad>({ state: 'loading' });
  const key = sources.join(',');
  const unreadOnly = !!opts.unreadOnly;
  useEffect(() => {
    let stop = false;
    const run = async () => {
      try {
        const q = new URLSearchParams({
          sources: key,
          limit: String(limit),
          profile: currentProfileName(),
        });
        if (unreadOnly) q.set('unread', '1');
        const r = await fetch(at(`/alerts/feed?${q}`), { cache: 'no-store' });
        const body = await r.json().catch(() => ({}));
        if (stop) return;
        if (!r.ok) setLoad({ state: 'error', message: body.error || `HTTP ${r.status}` });
        else
          setLoad({
            state: 'ok',
            items: Array.isArray(body.items) ? body.items : [],
            unread: Number(body.unread) || 0,
            configured: body.configured !== false,
            missing: Array.isArray(body.missing) ? body.missing : [],
          });
      } catch (e) {
        if (!stop) setLoad({ state: 'error', message: (e as Error).message });
      }
    };
    void run();
    const t = setInterval(run, POLL_MS);
    const onShow = () => document.visibilityState === 'visible' && void run();
    document.addEventListener('visibilitychange', onShow);
    // another alert card or the pill marked something read: catch up now
    window.addEventListener(READ_EVENT, run);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(READ_EVENT, run);
    };
  }, [key, limit, unreadOnly]);
  return { load, setLoad };
}

/** { items: [{ source, id }] } marks those; { sources: [...] | '*' } marks everything in them */
export async function markRead(body: object): Promise<boolean> {
  try {
    const r = await fetch(at('/alerts/read'), {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ profile: currentProfileName(), ...body }),
    });
    if (r.ok) window.dispatchEvent(new Event(READ_EVENT));
    return r.ok;
  } catch {
    return false;
  }
}

export const LEVEL_LABEL: Record<AlertItem['level'], string> = {
  bad: 'Problem',
  warn: 'Warning',
  ok: 'Resolved',
  info: 'Notice',
};

const RANK: Record<AlertItem['level'], number> = { bad: 3, warn: 2, info: 1, ok: 0 };

/** the worst level among these alerts */
export function worstLevel(items: AlertItem[]): AlertItem['level'] {
  let w: AlertItem['level'] = 'ok';
  for (const i of items) if (RANK[i.level] > RANK[w]) w = i.level;
  return w;
}

/** "5 min ago" */
export function ago(ms: number, now: number): string {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** re-render every minute so "5 min ago" stays true */
export function useMinuteTick(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}
