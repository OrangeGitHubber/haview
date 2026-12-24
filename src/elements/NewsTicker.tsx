import { at } from '../lib/base';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { encode } from 'uqr';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { Modal } from '../components/Modal';
import { Spinner } from '../components/Spinner';
import { fmtDateTime } from '../lib/datetime';
import { fontScaleOf } from '../lib/fontSizePresets';
import { TitleIcon } from './TitleIcon';
import el from './elements.module.css';
import styles from './newsTicker.module.css';
import {
  categoriesOf,
  clampNum,
  sourcesOf,
  sourcePath,
  DEFAULT_MAX_AGE,
  DEFAULT_PER_SOURCE,
  DEFAULT_REFRESH,
  DEFAULT_SPEED,
  type NewsCategory,
  type NewsSource,
  type NewsTickerOptions,
} from './newsCatalog';

/**
 * News ticker: headlines from the sources set on the tile, scrolling sideways
 * in one line. The haview server fetches and caches the feeds
 * (server/news.mjs); this only asks it every few minutes. Tap a headline to
 * pause and read it, with a QR code to open the story on a phone.
 */

export interface FeedItem {
  id: string;
  title: string;
  link: string;
  time: number | null;
  summary: string;
  from: string;
  /** the publisher's site (Google News stories), for its logo */
  site?: string;
  quote?: boolean;
  severity?: string;
}

export interface FeedResult {
  title?: string;
  /** the feed's own site, for its logo */
  site?: string;
  items: FeedItem[];
  error?: string;
  stale?: boolean;
  at: number;
}

export interface TickItem extends FeedItem {
  key: string;
  source: NewsSource;
  category: NewsCategory;
  /** whose logo shows on the chip: an https origin, or '' for none */
  logo: string;
}

/** last answer per server address, shared by every ticker and the settings dialog */
export const feedResults = new Map<string, FeedResult>();
const listeners = new Set<() => void>();

export async function loadFeed(path: string): Promise<FeedResult> {
  let res: FeedResult;
  try {
    const r = await fetch(at(path), { cache: 'no-store' });
    const body = await r.json().catch(() => ({}));
    if (!r.ok)
      res = {
        items: feedResults.get(path)?.items ?? [],
        error: body.error || `HTTP ${r.status}`,
        at: Date.now(),
      };
    else
      res = {
        title: body.title,
        site: typeof body.site === 'string' ? body.site : undefined,
        items: Array.isArray(body.items) ? body.items : [],
        error: body.error,
        stale: !!body.stale,
        at: Date.now(),
      };
  } catch (e) {
    res = {
      items: feedResults.get(path)?.items ?? [],
      error: (e as Error).message,
      at: Date.now(),
    };
  }
  feedResults.set(path, res);
  listeners.forEach((fn) => fn());
  return res;
}

function useFeeds(paths: string[], refreshMin: number): number {
  const [ver, setVer] = useState(0);
  const key = paths.join('\n');
  useEffect(() => {
    const bump = () => setVer((v) => v + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);
  useEffect(() => {
    if (!paths.length) return;
    let stop = false;
    const run = () => {
      if (stop) return;
      // a few at a time, so a long list doesn't open 30 requests at once
      let i = 0;
      const next = (): Promise<void> | undefined => {
        const p = paths[i++];
        return p ? loadFeed(p).then(() => next()) : undefined;
      };
      for (let n = 0; n < 4; n++) next();
    };
    // fresh enough from another ticker or the settings dialog? use it
    const stale = paths.some((p) => {
      const r = feedResults.get(p);
      return !r || Date.now() - r.at > refreshMin * 60e3;
    });
    if (stale) run();
    const t = setInterval(run, refreshMin * 60e3);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [key, refreshMin]);
  return ver;
}

function words(s: string | undefined): string[] {
  return (s ?? '')
    .split(',')
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
}

/** the line of headlines, in the tile's order and within its limits */
export function buildLine(o: NewsTickerOptions, now: number): TickItem[] {
  const cats = categoriesOf(o);
  const hidden = new Set(o.hiddenCategories ?? []);
  const refresh = clampNum(o.refreshMin, 5, 180, DEFAULT_REFRESH);
  const per = clampNum(o.perSource, 1, 30, DEFAULT_PER_SOURCE);
  const tileAge = clampNum(o.maxAgeHours, 0, 24 * 30, DEFAULT_MAX_AGE);
  const hide = words(o.hideWords);

  const lists: TickItem[][] = [];
  for (const s of sourcesOf(o)) {
    if (s.enabled === false) continue;
    const cat = cats.find((c) => c.id === s.category) ?? cats[0];
    if (!cat || hidden.has(cat.id)) continue;
    const path = sourcePath(s, refresh);
    const r = path ? feedResults.get(path) : undefined;
    if (!r) continue;
    const age = s.maxAgeHours != null ? clampNum(s.maxAgeHours, 0, 24 * 365, tileAge) : tileAge;
    const items = r.items
      .filter((i) => i.quote || !age || i.time == null || now - i.time <= age * 3600e3)
      .filter((i) => {
        const t = `${i.title} ${i.from}`.toLowerCase();
        return !hide.some((w) => t.includes(w));
      })
      .slice(0, s.maxItems ? clampNum(s.maxItems, 1, 30, per) : per)
      .map((i) => ({
        ...i,
        key: `${s.id}:${i.id}`,
        source: s,
        category: cat,
        logo: logoSite(i, r, s),
      }));
    if (items.length) lists.push(items);
  }

  const roundRobin = (ls: TickItem[][]) => {
    const out: TickItem[] = [];
    for (let i = 0; ls.some((l) => i < l.length); i++)
      for (const l of ls) if (i < l.length) out.push(l[i]);
    return out;
  };

  const order = o.order ?? 'mix';
  let line: TickItem[];
  if (order === 'newest') line = lists.flat().sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
  else if (order === 'category')
    line = cats.flatMap((c) => roundRobin(lists.filter((l) => l[0].category.id === c.id)));
  else line = roundRobin(lists);
  return line.slice(0, 120);
}

export function ago(ms: number | null, now: number): string {
  if (ms == null) return '';
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

function useMinuteTick(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60e3);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** "USD/ZAR 17.67 ▲ 0.51%": the change part coloured */
function Headline({ item }: { item: TickItem }) {
  const m = item.quote ? item.title.match(/^(.*?) ([▲▼■]) ([\d.]+%)$/) : null;
  if (!m) return <span class={styles.headline}>{item.title}</span>;
  const tone = m[2] === '▲' ? styles.up : m[2] === '▼' ? styles.down : '';
  return (
    <span class={styles.headline}>
      {m[1]}{' '}
      <span class={tone}>
        {m[2]} {m[3]}
      </span>
    </span>
  );
}

function origin(u: string | undefined): string {
  try {
    const x = new URL(u ?? '');
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.origin : '';
  } catch {
    return '';
  }
}

/** a story's publisher (Google News), else the feed's site, else where the story lives */
function logoSite(i: FeedItem, r: FeedResult, s: NewsSource): string {
  if (i.site) return origin(i.site);
  if (s.kind === 'youtube') return 'https://www.youtube.com';
  if (s.kind === 'github') return 'https://github.com';
  if (s.kind === 'nws') return 'https://www.weather.gov';
  if (s.kind === 'fx') return 'https://www.ecb.europa.eu';
  const feed = origin(r.site);
  const own = feed && !/news\.google\.com$/.test(new URL(feed).hostname) ? feed : '';
  return own || origin(i.link) || origin(s.url);
}

/** sites whose logo didn't load: show the letter instead, and don't ask again */
const noLogo = new Set<string>();

/** the source's own logo, or its first letter on the category colour */
export function SourceLogo({ site, name, class: cls }: { site: string; name: string; class?: string }) {
  const [failed, setFailed] = useState(() => !site || noLogo.has(site));
  useEffect(() => setFailed(!site || noLogo.has(site)), [site]);
  if (failed)
    return (
      <span class={`${styles.logo} ${styles.monogram}${cls ? ` ${cls}` : ''}`} aria-hidden="true">
        {(name.match(/[A-Za-z0-9]/)?.[0] ?? '•').toUpperCase()}
      </span>
    );
  return (
    <img
      class={`${styles.logo}${cls ? ` ${cls}` : ''}`}
      src={at(`/news/icon?site=${encodeURIComponent(site)}`)}
      alt=""
      decoding="async"
      onError={() => {
        noLogo.add(site);
        setFailed(true);
      }}
    />
  );
}

function labelOf(item: TickItem, label: NonNullable<NewsTickerOptions['label']>): string {
  const src = item.from || item.source.name;
  if (label === 'category') return item.category.name;
  if (label === 'logo') return '';
  if (label === 'both') return `${item.category.name} · ${src}`;
  return src;
}

function Item({
  item,
  o,
  now,
  onOpen,
}: {
  item: TickItem;
  o: NewsTickerOptions;
  now: number;
  onOpen: (i: TickItem) => void;
}) {
  const label = o.label ?? 'source';
  const severe = /^(severe|extreme)$/i.test(item.severity ?? '');
  return (
    <button
      type="button"
      class={`${styles.item}${severe ? ` ${styles.severe}` : ''}`}
      style={{ '--nc': item.category.color } as Record<string, string>}
      onClick={() => onOpen(item)}
    >
      {label !== 'none' && (
        <span class={`${styles.chip}${label === 'logo' ? ` ${styles.chipLogo}` : ''}`}>
          {o.logos !== false && label !== 'category' && (
            <SourceLogo site={item.logo} name={item.from || item.source.name} />
          )}
          {label !== 'logo' && labelOf(item, label)}
        </span>
      )}
      <Headline item={item} />
      {o.showTime !== false && !item.quote && item.time != null && (
        <span class={styles.age}>{ago(item.time, now)}</span>
      )}
    </button>
  );
}

/** the moving line: two copies side by side, slid left by one copy's width
    and started over; new headlines are swapped in when a loop ends, so the
    line never jumps */
function Marquee({
  items,
  o,
  now,
  paused,
  onOpen,
}: {
  items: TickItem[];
  o: NewsTickerOptions;
  now: number;
  paused: boolean;
  onOpen: (i: TickItem) => void;
}) {
  const [shown, setShown] = useState(items);
  const pending = useRef<TickItem[] | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const [copyW, setCopyW] = useState(0);
  const [viewW, setViewW] = useState(0);

  const sig = (l: TickItem[]) => l.map((i) => i.key + i.title).join('|');
  useEffect(() => {
    if (sig(items) === sig(shown)) pending.current = null;
    else if (!shown.length || !copyW) setShown(items);
    else pending.current = items;
  }, [items]);

  useLayoutEffect(() => {
    const v = viewRef.current;
    const c = copyRef.current;
    if (!v || !c) return;
    const ro = new ResizeObserver(() => {
      setViewW(v.clientWidth);
      setCopyW(c.offsetWidth);
    });
    ro.observe(v);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);

  const speed = clampNum(o.speed, 10, 400, DEFAULT_SPEED);
  const dur = copyW > 0 ? copyW / speed : 0;
  const swap = () => {
    if (pending.current) {
      setShown(pending.current);
      pending.current = null;
    }
  };

  const copy = (hidden: boolean) => (
    <div
      ref={hidden ? undefined : copyRef}
      class={styles.copy}
      style={{ minWidth: viewW ? `${viewW}px` : undefined }}
      aria-hidden={hidden ? 'true' : undefined}
      inert={hidden}
    >
      {shown.map((i) => (
        <Item key={i.key} item={i} o={o} now={now} onOpen={onOpen} />
      ))}
    </div>
  );

  return (
    <div
      ref={viewRef}
      class={`${styles.view}${o.pauseOnHover !== false ? ` ${styles.hoverPause}` : ''}`}
    >
      <div
        class={styles.track}
        style={{
          animationDuration: dur ? `${dur.toFixed(2)}s` : undefined,
          animationDirection: o.direction === 'right' ? 'reverse' : 'normal',
          animationPlayState: paused || !dur ? 'paused' : undefined,
        }}
        onAnimationIteration={swap}
      >
        {copy(false)}
        {copy(true)}
      </div>
    </div>
  );
}

export default function NewsTicker({ element }: ElementProps) {
  const o = (element.options ?? {}) as NewsTickerOptions;
  const tile = useTile();
  const refresh = clampNum(o.refreshMin, 5, 180, DEFAULT_REFRESH);
  const sources = sourcesOf(o);
  const paths = useMemo(
    () =>
      sources
        .filter((s) => s.enabled !== false)
        .map((s) => sourcePath(s, refresh))
        .filter((p): p is string => !!p),
    [JSON.stringify(sources), refresh],
  );
  const ver = useFeeds(paths, refresh);
  const now = useMinuteTick();
  const line = useMemo(() => buildLine(o, now), [ver, now, JSON.stringify(o)]);
  const [open, setOpen] = useState<TickItem | null>(null);
  const title = o.title?.trim() || 'News';

  const loaded = paths.filter((p) => feedResults.has(p));
  // start the line once every source answered (or after 6 s), not with the first
  // one: later ones would otherwise wait a whole loop to join
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 6000);
    return () => clearTimeout(t);
  }, []);
  const ready = waited || loaded.length >= paths.length;
  const errors = loaded.map((p) => feedResults.get(p)!).filter((r) => r.error && !r.items.length);

  let body;
  if (!sources.some((s) => s.enabled !== false))
    body = <p class={styles.note}>No sources on. Add some in this tile's settings (✎).</p>;
  else if (!paths.length)
    body = <p class={styles.note}>The sources need setting up: open this tile's settings (✎).</p>;
  else if (!ready) body = <p class={styles.note}>Loading headlines…</p>;
  else if (line.length)
    body = <Marquee items={line} o={o} now={now} paused={!!open} onOpen={setOpen} />;
  else if (loaded.length < paths.length) body = <p class={styles.note}>Loading headlines…</p>;
  else if (errors.length === paths.length)
    body = <p class={styles.note}>Can't load the news: {errors[0].error}</p>;
  else body = <p class={styles.note}>No new headlines.</p>;

  return (
    <div
      class={`${el.card} ${styles.card}`}
      data-tile={tile ?? undefined}
      style={{ '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>}
    >
      <span class={`${el.titleRow} ${styles.label}`}>
        <TitleIcon name="news" />
        <span class={`${el.name} card-title`} data-fit-ignore>
          {title}
        </span>
      </span>
      {body}
      {open && <Details item={open} now={now} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Qr({ text }: { text: string }) {
  const qr = useMemo(() => {
    const { data, size } = encode(text, { border: 2 });
    let d = '';
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, size };
  }, [text]);
  return (
    <svg
      class={styles.qr}
      role="img"
      aria-label="QR code for this story"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shape-rendering="crispEdges"
    >
      <rect width={qr.size} height={qr.size} fill="#fff" />
      <path d={qr.d} fill="#000" />
    </svg>
  );
}

interface Article {
  title?: string;
  site?: string;
  image?: string;
  paragraphs: { text?: string; head?: string }[];
}

/** a kiosk screen (Chromium --kiosk, cage): a new tab there can't be closed again */
const onKiosk = () => window.matchMedia('(display-mode: fullscreen)').matches;

/** the story's text, read by the haview server (null while loading) */
function useArticle(link: string | undefined): Article | { error: string } | null | undefined {
  const [a, setA] = useState<Article | { error: string } | null | undefined>(link ? null : undefined);
  useEffect(() => {
    if (!link) return setA(undefined);
    let alive = true;
    setA(null);
    fetch(at(`/news/article?url=${encodeURIComponent(link)}`), { cache: 'no-store' })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!alive) return;
        if (r.ok && Array.isArray(body.paragraphs)) setA(body as Article);
        else setA({ error: body.error || `HTTP ${r.status}` });
      })
      .catch((e) => alive && setA({ error: (e as Error).message }));
    return () => {
      alive = false;
    };
  }, [link]);
  return a;
}

/**
 * A story, opened from the ticker: as big as the weather popup, with the
 * story's own text read into it (the kiosk has no way back from a new tab).
 * The QR code takes it to a phone; the new-tab link shows only off the kiosk.
 */
function Details({ item, now, onClose }: { item: TickItem; now: number; onClose: () => void }) {
  const src =
    item.from && item.from !== item.source.name
      ? `${item.from} (${item.source.name})`
      : item.source.name;
  const readable = !!item.link && !item.quote && !['fx', 'crypto', 'nws'].includes(item.source.kind);
  const art = useArticle(readable ? item.link : undefined);
  const kiosk = onKiosk();
  return (
    <Modal onClose={onClose} maxWidth={980} label={item.title} panelClass={styles.storyPanel}>
      <div class={styles.detail}>
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <p class={styles.detailMeta}>
          <span
            class={styles.chip}
            style={{ '--nc': item.category.color } as Record<string, string>}
          >
            {item.category.name}
          </span>
          <span class={styles.detailSrc}>
            <SourceLogo site={item.logo} name={item.from || item.source.name} />
            {src}
          </span>
          {item.time != null && (
            <span>
              {fmtDateTime(new Date(item.time))} · {ago(item.time, now)} ago
            </span>
          )}
        </p>
        <h2 class={styles.detailTitle}>{item.title}</h2>

        <div class={styles.read}>
          {art === null && (
            <div class={styles.readWait}>
              <Spinner />
              <span>Getting the story…</span>
            </div>
          )}
          {art && 'paragraphs' in art ? (
            <>
              {art.image && <img class={styles.readImg} src={art.image} alt="" decoding="async" />}
              {art.paragraphs.map((p, i) =>
                p.head ? <h3 key={i}>{p.head}</h3> : <p key={i}>{p.text}</p>,
              )}
            </>
          ) : (
            art !== null && (
              <>
                {item.summary && <p>{item.summary}</p>}
                {art && 'error' in art && (
                  <p class={styles.readNote}>
                    {art.error}, so only the headline{item.summary ? ' and summary' : ''} can show
                    here. Scan the code to read the whole story on your phone.
                  </p>
                )}
              </>
            )
          )}
        </div>

        {item.link && (
          <div class={styles.linkRow}>
            <Qr text={item.link} />
            <div>
              <p class={styles.dim}>Scan to read it on your phone{kiosk ? '.' : ', or'}</p>
              {!kiosk && (
                <a class={styles.open} href={item.link} target="_blank" rel="noopener noreferrer">
                  Open the story ↗
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
