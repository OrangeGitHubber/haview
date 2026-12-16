import { openSettings } from '../views/settings/openSettings';
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { Modal } from '../components/Modal';
import { fmtDateTime } from '../lib/datetime';
import styles from './recentlyAdded.module.css';
import el from './elements.module.css';
import { TitleIcon } from './TitleIcon';

/**
 * "Recently added": movies and episodes Plex added in the last N hours (24 by
 * default), as posters, newest first. Several new episodes of one show are one
 * poster ("3 new episodes"). Hidden when nothing is new, like the alert
 * ribbon; tap a poster for details. Data comes from the haview server
 * (server/plex.mjs), which holds the Plex token.
 */
export interface RecentlyAddedOptions {
  title?: string;
  /** how long something stays on the widget after Plex added it */
  hours?: number;
  show?: 'all' | 'movies' | 'episodes';
  /** keep the widget (with "Nothing new") when nothing was added */
  showWhenEmpty?: boolean;
}

export const DEFAULT_HOURS = 24;
const POLL_MS = 5 * 60 * 1000;

export interface PlexItem {
  id: string;
  type: 'movie' | 'episode';
  library: string;
  addedAt: number;
  poster: string | null;
  summary: string;
  duration: number | null;
  rating: string;
  title: string;
  year: number | null;
  episodeTitle?: string;
  season?: number | null;
  episode?: number | null;
}

/** one poster: a movie, or one show's new episodes */
interface Group {
  key: string;
  title: string;
  latest: PlexItem;
  items: PlexItem[];
}

type Load =
  | { state: 'loading' }
  | { state: 'off' }
  | { state: 'error'; message: string }
  | { state: 'ok'; items: PlexItem[] };

export function hoursOf(o: RecentlyAddedOptions): number {
  const h = Number(o.hours);
  return Number.isFinite(h) && h >= 1 ? Math.min(h, 24 * 14) : DEFAULT_HOURS;
}

/** the last list per window, kept across page switches so a page comes back
    filled in while it refreshes */
const lastGood = new Map<number, PlexItem[]>();

function useRecent(hours: number): Load {
  const [load, setLoad] = useState<Load>(() => {
    const items = lastGood.get(hours);
    return items ? { state: 'ok', items } : { state: 'loading' };
  });
  useEffect(() => {
    let stop = false;
    const run = async () => {
      try {
        const r = await fetch(`/plex/recent?hours=${hours}`, { cache: 'no-store' });
        const body = await r.json().catch(() => ({}));
        if (stop) return;
        if (r.status === 503) setLoad({ state: 'off' });
        else if (!r.ok) setLoad({ state: 'error', message: body.error || `HTTP ${r.status}` });
        else {
          const items: PlexItem[] = Array.isArray(body.items) ? body.items : [];
          lastGood.set(hours, items);
          setLoad({ state: 'ok', items });
        }
      } catch (e) {
        if (!stop) setLoad({ state: 'error', message: (e as Error).message });
      }
    };
    run();
    const t = setInterval(run, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [hours]);
  return load;
}

/** re-render every minute so "2 h ago" stays true and old items drop off */
function useMinuteTick(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function ago(ms: number, now: number): string {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function epLabel(i: PlexItem): string {
  if (i.type !== 'episode') return i.year ? String(i.year) : 'Movie';
  const s = i.season != null ? `S${i.season}` : '';
  const e = i.episode != null ? ` E${i.episode}` : '';
  return `${s}${e}`.trim() || 'Episode';
}

function groupItems(items: PlexItem[]): Group[] {
  const out: Group[] = [];
  const shows = new Map<string, Group>();
  for (const i of items) {
    if (i.type === 'episode') {
      const key = `show:${i.library}:${i.title}`;
      const g = shows.get(key);
      if (g) {
        g.items.push(i);
        continue;
      }
      const ng = { key, title: i.title, latest: i, items: [i] };
      shows.set(key, ng);
      out.push(ng);
    } else {
      out.push({ key: `movie:${i.id}`, title: i.title, latest: i, items: [i] });
    }
  }
  return out;
}

function subLine(g: Group): string {
  if (g.items.length === 1) return epLabel(g.latest);
  return `${g.items.length} new episodes`;
}

export default function RecentlyAdded({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as RecentlyAddedOptions;
  const hours = hoursOf(o);
  const title = o.title?.trim() || 'Recently added';
  const tile = useTile();
  const load = useRecent(hours);
  const now = useMinuteTick();
  const [open, setOpen] = useState<Group | null>(null);

  const head = (
    <div class={el.graphHead}>
      <span class={el.titleRow}>
          <TitleIcon name="movie" />
          <span class={`${el.name} card-title`}>{title}</span>
        </span>
    </div>
  );
  const shell = (body: ComponentChildren) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      {head}
      {body}
    </div>
  );

  if (load.state === 'off') {
    return shell(
      <p class={styles.note}>
        Plex is not connected.{' '}
        <button type="button" class={styles.linkBtn} onClick={() => openSettings('connections')}>
          Connect it in Settings → Connections
        </button>
        .
      </p>,
    );
  }
  if (load.state === 'error') {
    return shell(<p class={styles.note}>Can't reach Plex: {load.message}</p>);
  }
  // holds its place while loading, so the cards after it don't jump
  if (load.state === 'loading') return shell(<p class={styles.note}>Loading…</p>);

  const since = now - hours * 3600 * 1000;
  const items = load.items.filter(
    (i) =>
      i.addedAt >= since &&
      (o.show === 'movies' ? i.type === 'movie' : o.show === 'episodes' ? i.type === 'episode' : true),
  );
  const groups = groupItems(items);

  if (groups.length === 0) {
    if (!editing && !o.showWhenEmpty) return null;
    return shell(
      <p class={styles.note}>
        Nothing new in the last {hours === 24 ? '24 hours' : `${hours} h`}.
      </p>,
    );
  }

  return (
    <>
      {shell(
        <div class={styles.row}>
          {groups.map((g) => (
            <button key={g.key} class={styles.item} onClick={() => setOpen(g)}>
              <div class={styles.poster}>
                {g.latest.poster ? (
                  <img src={`${g.latest.poster}&w=300`} alt="" loading="lazy" />
                ) : (
                  <span class={styles.noPoster}>{g.title.slice(0, 1)}</span>
                )}
                {g.items.length > 1 && <span class={styles.badge}>{g.items.length}</span>}
              </div>
              <span class={styles.text}>
                <span class={styles.title}>{g.title}</span>
                <span class={styles.sub}>
                  {subLine(g)} · {ago(g.latest.addedAt, now)}
                </span>
              </span>
            </button>
          ))}
        </div>,
      )}
      {open && <Details group={open} now={now} onClose={() => setOpen(null)} />}
    </>
  );
}

function Details({ group, now, onClose }: { group: Group; now: number; onClose: () => void }) {
  const i = group.latest;
  const mins = i.duration ? Math.round(i.duration / 60000) : 0;
  return (
    <Modal onClose={onClose} maxWidth={620} label={group.title}>
      <div class={styles.detail}>
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
        {i.poster && <img class={styles.detailPoster} src={`${i.poster}&w=400`} alt="" />}
        <div class={styles.detailText}>
          <h2 class={styles.detailTitle}>{group.title}</h2>
          <p class={styles.detailMeta}>
            {[
              i.type === 'movie' ? (i.year ?? '') : i.library,
              i.type === 'movie' ? i.library : '',
              i.rating,
              i.type === 'movie' && mins ? `${mins} min` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {group.items.length === 1 ? (
            <>
              {i.type === 'episode' && (
                <p class={styles.detailEp}>
                  {epLabel(i)}
                  {i.episodeTitle ? ` · ${i.episodeTitle}` : ''}
                </p>
              )}
              <p class={styles.detailMeta}>
                Added {ago(i.addedAt, now)} ({fmtDateTime(new Date(i.addedAt))})
              </p>
              {i.summary && <p class={styles.summary}>{i.summary}</p>}
            </>
          ) : (
            <ul class={styles.epList}>
              {group.items.map((e) => (
                <li key={e.id}>
                  <strong>{epLabel(e)}</strong>
                  {e.episodeTitle ? ` · ${e.episodeTitle}` : ''}
                  <small> · {ago(e.addedAt, now)}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
