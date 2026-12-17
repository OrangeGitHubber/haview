import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { Modal } from '../components/Modal';
import { fmtDateTime } from '../lib/datetime';
import { currentProfileName } from '../lib/profiles';
import { openSettings } from '../views/settings/openSettings';
import { ago } from './RecentlyAdded';
import { Markup } from './Markup';
import { TitleIcon } from './TitleIcon';
import el from './elements.module.css';
import styles from './systemAlerts.module.css';

/**
 * "System alerts": the newest N messages of the chosen alert sources (Slack
 * and Discord channels, haview's incoming webhooks; Settings → Connections),
 * newest first. Unread ones stand out until they are opened or "Mark all
 * read" is pressed. Read state belongs to the profile (every screen on the
 * profile agrees) and stays in haview: Slack and Discord are never touched.
 * Data from the haview server (server/alerts.mjs), which holds the tokens.
 */
export interface SystemAlertsOptions {
  title?: string;
  /** source keys ('slack/<id>', …); empty or missing = every source */
  sources?: string[];
  /** how many alerts the card shows */
  limit?: number;
  /** one line per alert instead of up to three */
  compact?: boolean;
  /** show which channel an alert came from */
  showSource?: boolean;
}

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
const POLL_MS = 15 * 1000;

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

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; items: AlertItem[]; unread: number; configured: boolean; missing: string[] };

export function limitOf(o: SystemAlertsOptions): number {
  const n = Math.round(Number(o.limit));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
}

const READ_EVENT = 'haview:alerts-read';
const HEADERS = { 'Content-Type': 'application/json', 'X-Haview': '1' };

function useAlerts(sources: string[], limit: number) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const key = sources.join(',');
  useEffect(() => {
    let stop = false;
    const run = async () => {
      try {
        const q = new URLSearchParams({
          sources: key,
          limit: String(limit),
          profile: currentProfileName(),
        });
        const r = await fetch(`/alerts/feed?${q}`, { cache: 'no-store' });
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
    // another alert card marked something read: catch up now
    window.addEventListener(READ_EVENT, run);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener(READ_EVENT, run);
    };
  }, [key, limit]);
  return { load, setLoad };
}

/** re-render every minute so "5 min ago" stays true */
function useMinuteTick(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

async function markRead(body: object): Promise<boolean> {
  try {
    const r = await fetch('/alerts/read', {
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

const LEVEL_LABEL: Record<AlertItem['level'], string> = {
  bad: 'Problem',
  warn: 'Warning',
  ok: 'Resolved',
  info: 'Notice',
};

export default function SystemAlerts({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as SystemAlertsOptions;
  const limit = limitOf(o);
  const sources = Array.isArray(o.sources) ? o.sources : [];
  const title = o.title?.trim() || 'System alerts';
  const showSource = o.showSource !== false;
  const tile = useTile();
  const now = useMinuteTick();
  const { load, setLoad } = useAlerts(sources, limit);
  const [open, setOpen] = useState<AlertItem | null>(null);
  const [busy, setBusy] = useState(false);

  /** mark some alerts read on screen at once, then on the server */
  const readLocally = (pick: (i: AlertItem) => boolean) => {
    if (load.state !== 'ok') return;
    const hit = load.items.filter((i) => i.unread && pick(i)).length;
    setLoad({
      ...load,
      items: load.items.map((i) => (i.unread && pick(i) ? { ...i, unread: false } : i)),
      unread: Math.max(0, load.unread - hit),
    });
  };

  const openAlert = (a: AlertItem) => {
    setOpen(a);
    if (a.unread && !editing) {
      readLocally((i) => i.source === a.source && i.id === a.id);
      void markRead({ items: [{ source: a.source, id: a.id }] });
    }
  };

  const readAll = async () => {
    setBusy(true);
    readLocally(() => true);
    // '*' = every source (a card with none chosen shows them all)
    await markRead({ sources: sources.length ? sources : '*' });
    setBusy(false);
  };

  const unread = load.state === 'ok' ? load.unread : 0;
  const head = (
    <div class={`${el.graphHead} ${styles.head}`}>
      <span class={el.titleRow}>
        <TitleIcon name="bell" />
        <span class={`${el.name} card-title`}>{title}</span>
        {unread > 0 && (
          <span class={styles.newBadge} aria-label={`${unread} unread`}>
            {unread > 99 ? '99+' : unread} new
          </span>
        )}
      </span>
      {unread > 0 && (
        <button
          type="button"
          class={styles.readAll}
          disabled={busy || editing}
          onClick={() => void readAll()}
        >
          Mark all read
        </button>
      )}
    </div>
  );
  const shell = (body: ComponentChildren) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      {head}
      {body}
    </div>
  );

  if (load.state === 'loading') return shell(<p class={styles.note}>Loading…</p>);
  if (load.state === 'error') return shell(<p class={styles.note}>Can't reach haview: {load.message}</p>);
  if (!load.configured)
    return shell(
      <p class={styles.note}>
        No alert sources yet.{' '}
        <button type="button" class={styles.linkBtn} onClick={() => openSettings('connections')}>
          Connect Slack, Discord or a webhook in Settings → Connections
        </button>
        .
      </p>,
    );
  if (load.items.length === 0)
    return shell(
      <p class={styles.note}>
        {load.missing.length && load.missing.length === sources.length
          ? 'The sources this card shows were removed. Pick others in the card settings.'
          : 'No alerts.'}
      </p>,
    );

  return (
    <>
      {shell(
        <ul class={styles.list} data-compact={o.compact ? '' : undefined}>
          {load.items.map((a) => (
            <li key={`${a.source}#${a.id}`}>
              <button
                type="button"
                class={styles.item}
                data-level={a.level}
                data-unread={a.unread ? '' : undefined}
                onClick={() => openAlert(a)}
              >
                <span class={styles.bar} aria-hidden="true" />
                <span class={styles.body}>
                  <span class={styles.text}>
                    {a.unread && <span class={styles.dot} aria-label="Unread" />}
                    {a.title && <strong class={styles.title}>{a.title} </strong>}
                    <Markup md={o.compact ? undefined : a.md} text={a.text} />
                  </span>
                  <span class={styles.meta}>
                    {[showSource ? a.sourceName : '', a.author, ago(a.at, now)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>,
      )}
      {open && <Details a={open} now={now} onClose={() => setOpen(null)} />}
    </>
  );
}

function Details({ a, now, onClose }: { a: AlertItem; now: number; onClose: () => void }) {
  return (
    <Modal onClose={onClose} maxWidth={620} label={a.title || 'Alert'}>
      <div class={styles.detail} data-level={a.level}>
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <p class={styles.detailLevel}>{LEVEL_LABEL[a.level]}</p>
        {a.title && <h2 class={styles.detailTitle}>{a.title}</h2>}
        <div class={styles.detailText}>
          <Markup md={a.md} text={a.text} block />
        </div>
        <p class={styles.meta}>
          {[a.sourceName, a.author].filter(Boolean).join(' · ')}
          {' · '}
          {ago(a.at, now)} ({fmtDateTime(new Date(a.at))})
        </p>
      </div>
    </Modal>
  );
}
