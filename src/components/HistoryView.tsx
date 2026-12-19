import { Fragment } from 'preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { fmtDate, fmtTime } from '../lib/datetime';
import {
  fetchHistory,
  screenName,
  type HistoryFilter,
  type HistoryItem,
  type HistoryPage,
} from '../lib/history';
import styles from './history.module.css';

const FILTERS: { id: HistoryFilter; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'firewall', label: 'Firewall' },
  { id: 'settings', label: 'Cards & settings' },
  { id: 'pin', label: 'Wrong PINs' },
];

const PAGE = 60;

function dayLabel(at: number): string {
  const key = (d: Date) => fmtDate(d, { year: 'numeric', month: 'numeric', day: 'numeric' });
  const d = new Date(at);
  const now = new Date();
  if (key(d) === key(now)) return 'Today';
  if (key(d) === key(new Date(now.getTime() - 86400000))) return 'Yesterday';
  return fmtDate(d, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

const clock = (at: number) => fmtTime(new Date(at), { hour: 'numeric', minute: '2-digit' });

/** red = something got blocked or refused, green = opened up, grey = the rest */
function toneOf(i: HistoryItem): 'bad' | 'ok' | 'warn' | 'key' | 'edit' {
  if (i.kind === 'app' || i.kind === 'device') return i.on ? 'bad' : 'ok';
  if (i.kind === 'wrong' || i.kind === 'lockout') return 'warn';
  return i.kind === 'unlock' || i.kind === 'pin' ? 'key' : 'edit';
}

/* MDI: cancel, check-circle-outline, alert-outline, lock-open-variant-outline, pencil-outline */
const ICON = {
  bad: 'M12 2C17.5 2 22 6.5 22 12S17.5 22 12 22 2 17.5 2 12 6.5 2 12 2M12 4C10.1 4 8.4 4.6 7.1 5.7L18.3 16.9C19.3 15.5 20 13.8 20 12C20 7.6 16.4 4 12 4M16.9 18.3L5.7 7.1C4.6 8.4 4 10.1 4 12C4 16.4 7.6 20 12 20C13.9 20 15.6 19.4 16.9 18.3Z',
  ok: 'M12 2C6.5 2 2 6.5 2 12S6.5 22 12 22 22 17.5 22 12 17.5 2 12 2M12 20C7.59 20 4 16.41 4 12S7.59 4 12 4 20 7.59 20 12 16.41 20 12 20M16.59 7.58L10 14.17L7.41 11.59L6 13L10 17L18 9L16.59 7.58Z',
  warn: 'M12,2L1,21H23M12,6L19.53,19H4.47M11,10V14H13V10M11,16V18H13V16',
  key: 'M18 8H17V6A5 5 0 0 0 7.17 4.67L8.92 5.63A3 3 0 0 1 15 6V8H6A2 2 0 0 0 4 10V20A2 2 0 0 0 6 22H18A2 2 0 0 0 20 20V10A2 2 0 0 0 18 8M18 20H6V10H18M12 17A2 2 0 1 0 10 15A2 2 0 0 0 12 17Z',
  edit: 'M14.06,9L15,9.94L5.92,19H5V18.08L14.06,9M17.66,3C17.41,3 17.15,3.1 16.96,3.29L15.13,5.12L18.88,8.87L20.71,7.04C21.1,6.65 21.1,6 20.71,5.63L18.37,3.29C18.17,3.09 17.92,3 17.66,3M14.06,6.19L3,17.25V21H6.75L17.81,9.94L14.06,6.19Z',
};

/**
 * The change history: every PIN entry and everything changed with it, newest
 * first, on which screen. In Settings → History, and behind the History button
 * of the network traffic tile.
 */
export function HistoryView({
  start = 'all',
  mac,
  app,
}: {
  start?: HistoryFilter;
  /** only this device (and this app) */
  mac?: string;
  app?: number | 'all';
}) {
  const [kind, setKind] = useState<HistoryFilter>(start);
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (before?: number) => {
      setBusy(true);
      try {
        const p = await fetchHistory({ kind: mac ? 'all' : kind, mac, app, before, limit: PAGE });
        setPage((old) => (before && old ? { ...p, items: [...old.items, ...p.items] } : p));
        setError('');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [kind, mac, app],
  );

  useEffect(() => {
    setPage(null);
    void load();
  }, [load]);

  let day = '';
  return (
    <div class={styles.view}>
      {!mac && (
        <div class={styles.filters} role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              class={styles.filter}
              aria-pressed={kind === f.id}
              onClick={() => setKind(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      {error && <p class={styles.note}>Can't load the history: {error}</p>}
      {!page && !error && <p class={styles.note}>Loading…</p>}
      {page && page.items.length === 0 && (
        <p class={styles.note}>
          Nothing here yet. Every PIN entry and every change made from a haview screen is listed from now on.
        </p>
      )}
      {page && page.items.length > 0 && (
        <ol class={styles.list}>
          {page.items.map((i) => {
            const d = dayLabel(i.at);
            const head = d !== day;
            day = d;
            return (
              <Fragment key={i.id}>
                {head && <li class={styles.day}>{d}</li>}
                <Entry i={i} />
              </Fragment>
            );
          })}
        </ol>
      )}
      {page?.more && (
        <button
          type="button"
          class={styles.more}
          disabled={busy}
          onClick={() => void load(page.items[page.items.length - 1].at)}
        >
          {busy ? 'Loading…' : 'Show older'}
        </button>
      )}
      {page && !mac && (
        <p class={styles.note}>
          {page.posting
            ? `Every PIN entry is also posted${page.posting.channel ? ` to ${page.posting.channel}` : ''}.${
                page.posting.waiting ? ` ${page.posting.waiting} waiting to be delivered.` : ''
              }`
            : 'To also get a message for every PIN entry, set up Change messages in Settings → Connections.'}
        </p>
      )}
    </div>
  );
}

/** the lines of one change: six, and the rest behind a button */
function Lines({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  // one line more than fits isn't worth a button
  const cut = !open && lines.length > 7;
  return (
    <>
      <ul class={styles.lines}>
        {(cut ? lines.slice(0, 6) : lines).map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {lines.length > 7 && (
        <button type="button" class={styles.link} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : `${lines.length - 6} more`}
        </button>
      )}
    </>
  );
}

/** what was done after a PIN entry, oldest first */
function Did({ i }: { i: HistoryItem }) {
  const did = i.did ?? [];
  if (!did.length)
    return (
      <div class={styles.nothing}>
        {i.imported ? 'No block was changed (card changes were not kept yet)' : 'Nothing was changed'}
      </div>
    );
  return (
    <ul class={styles.did}>
      {did.map((d) => {
        const tone = toneOf(d);
        return (
          <li key={d.id} data-tone={tone}>
            <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICON[tone]} fill="currentColor" />
            </svg>
            <div class={styles.body}>
              {d.text}
              {clock(d.at) !== clock(i.at) && <span class={styles.at}> {clock(d.at)}</span>}
              {d.lines && d.lines.length > 0 && <Lines lines={d.lines} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Entry({ i }: { i: HistoryItem }) {
  const tone = toneOf(i);
  return (
    <li class={styles.entry} data-tone={tone}>
      <time class={styles.time} dateTime={new Date(i.at).toISOString()}>
        {clock(i.at)}
      </time>
      <svg class={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICON[tone]} fill="currentColor" />
      </svg>
      <div class={styles.body}>
        <div class={styles.text}>
          {i.text}
          {i.why ? ` for ${i.why.charAt(0).toLowerCase()}${i.why.slice(1)}` : ''}
          {i.tries ? `, after ${i.tries} wrong ${i.tries === 1 ? 'try' : 'tries'}` : ''}
        </div>
        {i.lines && i.lines.length > 0 && <Lines lines={i.lines} />}
        {i.kind === 'unlock' && i.did && <Did i={i} />}
        <div class={styles.where}>
          {[
            screenName(i.screen),
            i.screen.name ? i.screen.device : '',
            i.who ? i.who.split('@')[0] : '',
            i.imported ? 'from older logs' : '',
            i.post === 'failed' ? 'message not delivered' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
    </li>
  );
}

/** the same list in a popup; with a mac only that device (and app) */
export function HistoryDialog({
  title,
  start,
  mac,
  app,
  onClose,
}: {
  title: string;
  start?: HistoryFilter;
  mac?: string;
  app?: number | 'all';
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} maxWidth={600} labelledBy="hv-history-title">
      <div class={styles.dialog}>
        <div class={styles.dialogHead}>
          <h2 id="hv-history-title" class={styles.title}>
            {title}
          </h2>
          <button type="button" class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <HistoryView start={start} mac={mac} app={app} />
      </div>
    </Modal>
  );
}

/**
 * One line for a block's dialog: "Switched off Fri 10:29 PM on Kitchen
 * screen", with the rest of its history one tap away. Nothing when haview
 * never changed it.
 */
export function LastChange({ mac, app, title }: { mac: string; app: number | 'all'; title: string }) {
  const [last, setLast] = useState<HistoryItem | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let gone = false;
    fetchHistory({ mac, app, limit: 1 }).then(
      (p) => !gone && setLast(p.items[0] ?? null),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [mac, app]);
  if (!last) return null;
  return (
    <p class={styles.last}>
      Block switched <strong>{last.on ? 'on' : 'off'}</strong> {dayLabel(last.at).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}{' '}
      at <strong>{clock(last.at)}</strong> on <strong>{screenName(last.screen)}</strong>.{' '}
      <button type="button" class={styles.link} onClick={() => setOpen(true)}>
        History
      </button>
      {open && <HistoryDialog title={title} mac={mac} app={app} onClose={() => setOpen(false)} />}
    </p>
  );
}
