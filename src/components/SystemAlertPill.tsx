import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { Markup } from '../elements/Markup';
import { fmtDateTime } from '../lib/datetime';
import {
  ago,
  LEVEL_LABEL,
  markRead,
  useAlerts,
  useMinuteTick,
  worstLevel,
  type AlertItem,
} from '../lib/alertsFeed';
import { useAutoClose } from '../lib/useAutoClose';
import { settings } from '../lib/settings';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

/** the most unread alerts the pill fetches (the server keeps 200 per source) */
const LIMIT = 50;
const NO_SOURCES: string[] = [];

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * The header's alarm bell: a pill while any System alert (Slack, Discord,
 * webhooks; Settings → Connections) is unread on this profile. Red for a
 * problem, yellow for a warning, the accent for a notice. The bell rings
 * when a new one comes in. Tap it for the unread alerts in full; they stay
 * until marked read there (or in a System alerts card). Read state is the
 * profile's and stays in haview: Slack and Discord are never touched.
 */
export function SystemAlertPill() {
  const { load, setLoad } = useAlerts(NO_SOURCES, LIMIT, { unreadOnly: true });
  const [open, setOpen] = useState(false);
  const items = load.state === 'ok' ? load.items.filter((i) => i.unread) : [];
  const count = load.state === 'ok' ? load.unread : 0;

  // ring the bell for a few seconds whenever a newer alert arrives (not on
  // the first load, and not when marking one read uncovers an older one)
  const newestAt = items.reduce((m, i) => Math.max(m, i.at), 0);
  const seenAt = useRef<number | null>(null);
  const [ring, setRing] = useState(false);
  const loaded = load.state === 'ok';
  useEffect(() => {
    if (!loaded) return;
    const before = seenAt.current;
    seenAt.current = Math.max(before ?? 0, newestAt);
    if (before === null || newestAt <= before) return;
    setRing(true);
    const t = setTimeout(() => setRing(false), 6000);
    return () => clearTimeout(t);
  }, [newestAt, loaded]);

  /** hide these at once, then tell the server */
  const readLocally = (pick: (i: AlertItem) => boolean) => {
    if (load.state !== 'ok') return;
    const hit = load.items.filter((i) => i.unread && pick(i)).length;
    setLoad({
      ...load,
      items: load.items.filter((i) => !(i.unread && pick(i))),
      unread: Math.max(0, load.unread - hit),
    });
  };
  const readOne = (a: AlertItem) => {
    readLocally((i) => i.source === a.source && i.id === a.id);
    void markRead({ items: [{ source: a.source, id: a.id }] });
  };
  const readAll = () => {
    readLocally(() => true);
    void markRead({ sources: '*' });
    setOpen(false);
  };

  if (!count && !open) return null;
  const level = worstLevel(items);
  const first = items[0];
  const text =
    count === 1 && first
      ? short(first.title || first.text || 'New alert', 42)
      : `${count > 99 ? '99+' : count} new alerts`;
  const hint =
    count === 1 && first
      ? `${first.sourceName ?? 'System alert'}: ${short(first.text, 140)}`
      : `${count} unread system alerts. Tap to read them.`;

  return (
    <>
      {count > 0 && (
        <button
          type="button"
          class={`${styles.chip} ${styles.tap} ${styles.sysAlert}`}
          data-level={level}
          data-ring={ring ? '' : undefined}
          onClick={() => setOpen(true)}
          title={hint}
          aria-label={`${count} unread system alert${count === 1 ? '' : 's'}`}
        >
          <MdiIcon
            names={[level === 'bad' ? 'mdi:bell-alert' : 'mdi:bell-ring-outline']}
            class={`${styles.chipIcon} ${styles.bell}`}
          />
          {text}
        </button>
      )}
      {open && (
        <SystemAlertsDialog
          items={items}
          more={Math.max(0, count - items.length)}
          onRead={readOne}
          onReadAll={readAll}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function SystemAlertsDialog({
  items,
  more,
  onRead,
  onReadAll,
  onClose,
}: {
  items: AlertItem[];
  more: number;
  onRead: (a: AlertItem) => void;
  onReadAll: () => void;
  onClose: () => void;
}) {
  const now = useMinuteTick();
  // closes by itself like the other pill lists; the alerts stay unread
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  // everything read one by one: nothing left to show
  useEffect(() => {
    if (items.length === 0 && more === 0) onClose();
  }, [items.length, more]);

  return (
    <Modal onClose={onClose} maxWidth={620} label="New system alerts">
      <header class={opt.header}>
        <span class={styles.sysDlgTitle}>
          <MdiIcon names={['mdi:bell-ring-outline']} class={styles.sysDlgBell} />
          {items.length + more} new system alert{items.length + more === 1 ? '' : 's'}
        </span>
        <span class={styles.sysDlgActs}>
          <button type="button" class={`${styles.allOff} ${styles.sysRead}`} onClick={onReadAll}>
            <MdiIcon names={['mdi:check-all']} />
            Mark all read
          </button>
          <button class={opt.close} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </span>
      </header>
      <div class={opt.form}>
        <ul class={styles.sysList}>
          {items.map((a) => (
            <li key={`${a.source}#${a.id}`} class={styles.sysRow} data-level={a.level}>
              <span class={styles.sysHead}>
                <span class={styles.sysLevel}>{LEVEL_LABEL[a.level]}</span>
                <span class={styles.sysMeta} title={fmtDateTime(new Date(a.at))}>
                  {[a.sourceName, a.author, ago(a.at, now)].filter(Boolean).join(' · ')}
                </span>
                <button
                  type="button"
                  class={`${styles.allOff} ${styles.sysRead} ${styles.sysReadOne}`}
                  onClick={() => onRead(a)}
                  title="Mark this alert read"
                >
                  <MdiIcon names={['mdi:check']} />
                  Read
                </button>
              </span>
              {a.title && <strong class={styles.sysTitle}>{a.title}</strong>}
              <div class={styles.sysText}>
                <Markup md={a.md} text={a.text} block />
              </div>
            </li>
          ))}
        </ul>
        {more > 0 && <p class={opt.dim}>…and {more} older unread.</p>}
        <p class={opt.dim}>
          Each alert stays on the bell until it is marked read. Close to keep them for later.
          Marking read stays in haview: Slack isn’t changed.
        </p>
      </div>
      {secs > 0 && (
        <div
          key={round}
          class={`${styles.wxTimer} ${styles.listTimer}`}
          style={{ animationDuration: `${secs}s` }}
          aria-hidden="true"
        />
      )}
    </Modal>
  );
}
