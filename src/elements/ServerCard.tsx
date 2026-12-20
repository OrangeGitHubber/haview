import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { fontScaleOf } from '../lib/fontSizePresets';
import { useElementSize } from '../lib/useElementSize';
import { PopupFor } from './PopupFor';
import { ServerPopup } from './ServerPopup';
import { Head, Mini, Zone, type Ctx, type Open } from './serverParts';
import { cleanMetrics, serverName, ZONE_OF, type ServerMetric, type ServerOptions } from './serverModel';
import el from './elements.module.css';
import s from './serverCard.module.css';

/**
 * Server card: one card per machine with the metrics picked for it, each
 * shown the way it was set to (dial, number with a 24 h trend, tile, meter,
 * drive bays, container dots, chip, status light). Dials, numbers and tiles
 * sit side by side at the top, meters and groups run full width in the
 * middle, chips and lights wrap along the bottom. When the card is too small
 * for all of it, only the starred metrics show.
 *
 * A tap opens the machine's big view (ServerPopup), which has its own list of
 * metrics, or the details of the reading that was tapped: see `whole` below.
 */

/* ---------- the card ---------- */

export default function ServerCard({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as ServerOptions & { fontScale?: number };
  const tile = useTile();
  const metrics = cleanMetrics(o.metrics);
  const [popup, setPopup] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  // When everything doesn't fit, the card gives up detail a step at a time:
  // first drive bays and dots get smaller, then metrics go one by one (status
  // lights first, then chips, numbers, meters, groups; starred ones stay).
  // Once it fits, the ones that went before the last are tried again, most
  // important first, and kept when there is room. If even the starred ones
  // don't fit, only they show, big. All of it starts again whenever the
  // card's size or metrics change.
  const { ref, size } = useElementSize<HTMLDivElement>();
  const bodyRef = useRef<HTMLDivElement>(null);
  const key = metrics.map((m) => `${m.id}:${m.show}:${m.star ? 1 : 0}`).join(',');
  const fitKey = `${size.width}x${size.height}|${key}`;
  const [fitState, setFit] = useState<Fit>(FIT0);

  const starred = metrics.filter((m) => m.star);
  const small = starred.length
    ? starred
    : [...new Set([...metrics.filter((m) => ZONE_OF[m.show] === 'top'), ...metrics])].slice(0, 3);
  // the two-column layout of serverCard.module.css (@container)
  const wide = size.width >= 640 && size.width >= 2 * size.height;
  const order = dropOrder(metrics, new Set(small.map((m) => m.id)), wide);
  const tiny = size.width > 0 && (size.width < 210 || size.height < 150);
  const fit = fitState.key === fitKey ? fitState : { ...FIT0, key: fitKey };
  const level = fit.level;
  const minis = tiny || level > order.length + 1;
  const trying = fit.settled && fit.next >= 0 ? order[fit.next] : null;
  const hidden = new Set(
    order.slice(0, Math.max(0, level - 1)).filter((id) => id !== trying && !fit.back.includes(id)),
  );
  const shown = metrics.filter((m) => !hidden.has(m.id));

  // Tapping: the whole card opens the big view when it is set to, or when the
  // card is small; a larger card opens the reading that was tapped, and its
  // name the big view.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const compact = minis || size.width < 20 * rem || size.height < 14 * rem;
  const hasBig = !editing && (metrics.length > 0 || !!o.deviceId);
  const whole = hasBig && (o.tap ? o.tap === 'detail' : compact);
  const open: Open = editing || whole ? undefined : (id) => setPopup(id);
  const ctx: Ctx = { deviceName: o.deviceName ?? '', open };
  const opener = hasBig && (
    <button
      type="button"
      class={s.cover}
      aria-label={`Open the big view of ${serverName(o)}`}
      onClick={() => setBig(true)}
    />
  );

  const inZone = (z: string) => shown.filter((m) => ZONE_OF[m.show] === z);
  const latest = useRef({ fit, trying, minis });
  latest.current = { fit, trying, minis };
  const check = () => {
    const b = bodyRef.current;
    const { fit: f, trying: t, minis: mini } = latest.current;
    if (mini || !b || b.clientWidth === 0) return;
    const over = b.scrollHeight - b.clientHeight > 2;
    if (!f.settled) {
      if (over) setFit({ ...f, level: f.level + 1 });
      // fits: try what went before the last one, most important first
      else setFit({ ...f, settled: true, next: f.level - 3 });
    } else if (t) {
      setFit({ ...f, back: over ? f.back : [...f.back, t], next: f.next - 1 });
    } else if (over) {
      // something grew later (an icon or a longer value): the last one that
      // came back goes again, or one more is dropped
      if (f.back.length) setFit({ ...f, back: f.back.slice(0, -1) });
      else setFit({ ...f, level: f.level + 1, settled: false, next: -1 });
    }
  };
  useLayoutEffect(check);
  // icons and trend lines arrive a moment later and can make a part taller
  useEffect(() => {
    const b = bodyRef.current;
    if (!b) return;
    const ro = new ResizeObserver(check);
    for (const c of Array.from(b.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [minis, shown.map((m) => m.id).join(',')]);

  const style = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;

  return (
    <div
      ref={ref}
      class={`${el.card} ${s.server}`}
      data-tile={tile ?? undefined}
      data-level={level || undefined}
      data-minis={minis || undefined}
      style={style}
    >
      <Head o={o} metrics={metrics}>
        {!whole && opener}
      </Head>
      {metrics.length === 0 ? (
        <p class={s.note}>Pick a machine in this card's settings (the pencil) to fill it in.</p>
      ) : minis ? (
        <div class={s.minis} data-count={Math.min(small.length, 4)}>
          {small.map((m) => (
            <Mini key={m.id} m={m} ctx={ctx} />
          ))}
        </div>
      ) : (
        <div class={s.body} ref={bodyRef}>
          <Zone metrics={inZone('top')} ctx={ctx} cls={s.top} />
          <Zone metrics={inZone('middle')} ctx={ctx} cls={s.middle} />
          <Zone metrics={inZone('bottom')} ctx={ctx} cls={s.bottom} />
        </div>
      )}
      {whole && opener}
      {big && <ServerPopup options={o} onClose={() => setBig(false)} />}
      {popup && <PopupFor entityId={popup} onClose={() => setPopup(null)} />}
    </div>
  );
}

/** how far the card had to cut down to fit (see ServerCard) */
interface Fit {
  key: string;
  /** 0 everything, 1 smaller groups, n ≥ 2 the first n − 1 of dropOrder gone */
  level: number;
  /** it fits: now trying the dropped ones again */
  settled: boolean;
  /** index in dropOrder being tried next (−1 = done) */
  next: number;
  /** dropped ones that came back */
  back: string[];
}
const FIT0: Fit = { key: '', level: 0, settled: false, next: -1, back: [] };

/** which metrics go first when the card is short of room (starred ones never) */
const DROP_RANK: Record<string, number> = { light: 0, chip: 1, number: 2, tile: 2, meter: 3, bays: 4, dots: 4, dial: 5 };

function dropOrder(metrics: ServerMetric[], keep: Set<string>, wide: boolean): string[] {
  // a wide card has its chips and lights on one line under both columns, so
  // losing them one by one frees nothing: there a meter's line goes first
  const rank = (m: ServerMetric) => (wide && m.show === 'meter' ? -1 : DROP_RANK[m.show]);
  return metrics
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => !keep.has(m.id))
    .sort((a, b) => rank(a.m) - rank(b.m) || b.i - a.i)
    .map(({ m }) => m.id);
}

