import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { HassEntity } from 'home-assistant-js-websocket';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { fontScaleOf } from '../lib/fontSizePresets';
import { useElementSize } from '../lib/useElementSize';
import { MdiIcon } from '../components/MdiIcon';
import { PopupFor } from './PopupFor';
import { useHistory } from './useHistory';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import {
  cleanMetrics,
  defaults,
  isTemp,
  metricIcon,
  read,
  SERVER_ICONS,
  shortLabel,
  subText,
  updateFor,
  uptimeText,
  ZONE_OF,
  type DiskDef,
  type Reading,
  type ServerMetric,
  type ServerOptions,
  type Tone,
} from './serverModel';
import el from './elements.module.css';
import s from './serverCard.module.css';

/**
 * Server card: one card per machine with the metrics picked for it, each
 * shown the way it was set to (dial, number with a 24 h trend, tile, meter,
 * drive bays, container dots, chip, status light). Dials, numbers and tiles
 * sit side by side at the top, meters and groups run full width in the
 * middle, chips and lights wrap along the bottom. When the card is too small
 * for all of it, only the starred metrics show.
 */

type Open = ((entityId: string) => void) | undefined;

interface Ctx {
  deviceName: string;
  open: Open;
}

const dead = (e: HassEntity | undefined) => !e || e.state === 'unavailable' || e.state === 'unknown';

function labelOf(m: ServerMetric, e: HassEntity | undefined, deviceName: string): string {
  const own = m.label?.trim();
  if (own) return own;
  const id = m.entity ?? '';
  return shortLabel(e ? displayName(e, id) : id, deviceName);
}

/** what one single-entity metric shows */
function view(m: ServerMetric, deviceName: string) {
  const id = m.entity ?? '';
  const e = useEntity(id).value;
  const r = read(m, e);
  const sub = m.sub ? subText(useEntity(m.sub).value) : '';
  return { id, e, r, sub, label: labelOf(m, e, deviceName), icon: metricIcon(e, id) };
}

/** a temperature's unit is just ° on the card (the house uses one scale);
    word units ("containers") are left off */
const shortUnit = (r: Reading) =>
  r.unit.startsWith('°') ? '°' : /^[a-z]{4,}$/i.test(r.unit) ? '' : r.unit;

/** least height a trend line stands for, so a flat reading doesn't look jumpy */
function spanFor(m: ServerMetric, e: HassEntity | undefined): number {
  const d = defaults(e);
  const min = m.min ?? d.min;
  const max = m.max ?? d.max;
  return min !== undefined && max !== undefined && max > min ? (max - min) * 0.1 : 0;
}

/* ---------- the card ---------- */

export default function ServerCard({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as ServerOptions & { fontScale?: number };
  const tile = useTile();
  const metrics = cleanMetrics(o.metrics);
  const [popup, setPopup] = useState<string | null>(null);
  const open: Open = editing ? undefined : (id) => setPopup(id);
  const ctx: Ctx = { deviceName: o.deviceName ?? '', open };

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

  const icon = SERVER_ICONS.find((i) => i.id === o.icon)?.mdi ?? 'mdi:server';
  const name = o.title?.trim() || o.deviceName || 'Server';
  const subtitle = o.subtitle === '-' ? '' : o.subtitle?.trim() || o.deviceSub || '';
  const up = o.uptimeEntity ? uptimeText(useEntity(o.uptimeEntity).value) : null;
  const sum = summary(metrics);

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
      <div class={s.head}>
        <span class={s.badge} data-tone={sum.tone}>
          <MdiIcon names={[icon]} />
        </span>
        <span class={s.names}>
          <span class={`${s.name} card-title`}>{name}</span>
          {subtitle && <span class={s.subtitle}>{subtitle}</span>}
        </span>
        <span class={s.side}>
          <span class={s.pill} data-tone={sum.tone} title={sum.text}>
            <i />
            <span>{sum.text}</span>
          </span>
          {up && (
            <span class={s.up}>
              <MdiIcon names={['mdi:clock-outline']} />
              up {up}
            </span>
          )}
        </span>
      </div>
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

function Zone({ metrics, ctx, cls }: { metrics: ServerMetric[]; ctx: Ctx; cls: string }) {
  if (!metrics.length) return null;
  return (
    <div class={cls} data-count={metrics.length}>
      {metrics.map((m) => (
        <Metric key={m.id} m={m} ctx={ctx} />
      ))}
    </div>
  );
}

function Metric({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  switch (m.show) {
    case 'dial':
      return <Dial m={m} ctx={ctx} />;
    case 'number':
      return <NumberTrend m={m} ctx={ctx} />;
    case 'tile':
      return <Tile m={m} ctx={ctx} />;
    case 'meter':
      return <Meter m={m} ctx={ctx} />;
    case 'bays':
      return <Bays m={m} ctx={ctx} />;
    case 'dots':
      return <Dots m={m} ctx={ctx} />;
    case 'chip':
      return <Chip m={m} ctx={ctx} />;
    case 'light':
      return <Light m={m} ctx={ctx} />;
  }
}

/* ---------- the pill: how the machine is doing ---------- */

function summary(metrics: ServerMetric[]): { tone: Tone; text: string } {
  let bad = 0;
  let warn = 0;
  let live = 0;
  let total = 0;
  for (const m of metrics) {
    if (m.show === 'bays') {
      for (const d of m.disks ?? []) {
        const h = d.health ? useEntity(d.health).value : undefined;
        if (h?.state === 'on') bad++;
        const u = d.usage ? Number(useEntity(d.usage).value?.state) : NaN;
        if (Number.isFinite(u)) {
          if (u >= (m.bad ?? 95)) bad++;
          else if (u >= (m.warn ?? 85)) warn++;
        }
      }
      continue;
    }
    if (m.show === 'dots' || !m.entity) continue;
    const e = useEntity(m.entity).value;
    total++;
    if (dead(e)) continue;
    live++;
    const t = read(m, e).tone;
    if (t === 'bad') bad++;
    else if (t === 'warn') warn++;
  }
  if (total > 0 && live === 0) return { tone: 'bad', text: 'Offline' };
  if (bad) return { tone: 'bad', text: bad === 1 ? '1 problem' : `${bad} problems` };
  if (warn) return { tone: 'warn', text: `${warn} to watch` };
  return { tone: 'ok', text: 'All good' };
}

/* ---------- pieces ---------- */

function Spark({ entityId, minSpan }: { entityId: string; minSpan: number }) {
  const { points } = useHistory(entityId, 24, true);
  const fill = useId();
  const g = graphPaths(points, { smooth: true, minSpan });
  if (!g) return null;
  return (
    <svg class={s.spark} viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`} preserveAspectRatio="none" aria-hidden="true">
      <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class={s.fillTop} />
        <stop offset="1" class={s.fillEnd} />
      </linearGradient>
      <path d={g.area} fill={`url(#${fill})`} />
      <path d={g.line} class={s.line} />
    </svg>
  );
}

function Value({ r }: { r: Reading }) {
  const unit = shortUnit(r);
  return (
    <span class={s.value}>
      {r.text}
      {unit && !r.dead && <small>{unit}</small>}
    </span>
  );
}

function Label({ icon, text }: { icon: string; text: string }) {
  return (
    <span class={s.label}>
      <MdiIcon names={[icon]} />
      <span>{text}</span>
    </span>
  );
}

/* dial: 240° arc with amber/red marks */
const A0 = 150;
const SWEEP = 240;
const CX = 50;
const CY = 48;
const R = 40;

function pt(deg: number, r = R): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = pt(from);
  const [x2, y2] = pt(to);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function Tick({ at, tone }: { at: number | null; tone: Tone }) {
  if (at === null || at <= 0 || at >= 1) return null;
  const deg = A0 + SWEEP * at;
  const [x1, y1] = pt(deg, R - 6);
  const [x2, y2] = pt(deg, R + 5);
  return <line x1={x1} y1={y1} x2={x2} y2={y2} class={s.tick} data-tone={tone} />;
}

function Dial({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  const { r } = v;
  const unit = shortUnit(r);
  const long = r.text.length + unit.length > 5;
  return (
    <button
      type="button"
      class={s.dial}
      data-tone={r.tone}
      data-dead={r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
      title={`${v.label}: ${r.text}${r.dead ? '' : ` ${r.unit}`}`}
    >
      <svg viewBox="0 0 100 74" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
        <path d={arc(A0, A0 + SWEEP)} class={s.track} />
        {r.pct !== null && !r.dead && (
          <path d={arc(A0, A0 + (SWEEP * Math.max(r.pct, 0.8)) / 100)} class={s.arcValue} />
        )}
        <Tick at={r.warnAt} tone="warn" />
        <Tick at={r.badAt} tone="bad" />
        <text x={CX} y={CY + 8} class={s.dialText} data-long={long || undefined}>
          {r.text}
          {unit && !r.dead && (
            <tspan class={s.dialUnit} dx="1">
              {unit}
            </tspan>
          )}
        </text>
      </svg>
      <span class={s.dialLabel}>{v.label}</span>
      <span class={s.sub}>{v.sub}</span>
    </button>
  );
}

function NumberTrend({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  return (
    <button
      type="button"
      class={s.num}
      data-tone={v.r.tone}
      data-dead={v.r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
    >
      {v.r.value !== null && <Spark entityId={v.id} minSpan={spanFor(m, v.e)} />}
      <Label icon={v.icon} text={v.label} />
      <Value r={v.r} />
      {v.sub && <span class={s.sub}>{v.sub}</span>}
    </button>
  );
}

function Tile({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  const { r } = v;
  const bar = r.pct !== null && !isTemp(v.e);
  return (
    <button
      type="button"
      class={s.tile}
      data-tone={r.tone}
      data-dead={r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
    >
      {!bar && r.value !== null && <Spark entityId={v.id} minSpan={spanFor(m, v.e)} />}
      <Label icon={v.icon} text={v.label} />
      <Value r={r} />
      {v.sub && <span class={s.sub}>{v.sub}</span>}
      {bar && <i class={s.fill} style={{ width: `${r.pct}%` }} />}
    </button>
  );
}

const SEGS = 20;

function Meter({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  const { r } = v;
  const segTone = (f: number): Tone => {
    if (m.fullOk) return 'accent';
    if (r.badAt !== null && f >= r.badAt) return 'bad';
    if (r.warnAt !== null && f >= r.warnAt) return 'warn';
    return r.warnAt !== null || r.badAt !== null ? 'ok' : r.tone;
  };
  return (
    <button
      type="button"
      class={s.meter}
      data-tone={r.tone}
      data-dead={r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
    >
      <MdiIcon names={[v.icon]} class={s.meterIcon} />
      <span class={s.meterName}>
        {v.label}
        {v.sub && <small>{v.sub}</small>}
      </span>
      {r.pct !== null ? (
        <span class={s.vu} aria-hidden="true">
          {Array.from({ length: SEGS }, (_, i) => {
            const f = (i + 0.5) / SEGS;
            const lit = !r.dead && f <= (r.pct ?? 0) / 100;
            return <i key={i} data-tone={lit ? segTone(f) : undefined} />;
          })}
        </span>
      ) : (
        <span class={s.meterSpark}>
          {r.value !== null && <Spark entityId={v.id} minSpan={spanFor(m, v.e)} />}
        </span>
      )}
      <Value r={r} />
    </button>
  );
}

function Chip({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  return (
    <button
      type="button"
      class={s.chip}
      data-tone={v.r.tone}
      data-dead={v.r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
    >
      <MdiIcon names={[v.icon]} />
      <span>{v.label}</span>
      <Value r={v.r} />
    </button>
  );
}

function Light({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const v = view(m, ctx.deviceName);
  return (
    <button
      type="button"
      class={s.light}
      data-tone={v.r.tone}
      data-dead={v.r.dead || undefined}
      disabled={!ctx.open}
      onClick={() => ctx.open?.(v.id)}
    >
      <i class={s.lamp} />
      <span>{v.label}</span>
      <b>{v.r.text}</b>
    </button>
  );
}

/* ---------- groups ---------- */

interface BayState {
  d: DiskDef;
  usage: number | null;
  asleep: boolean;
  spinning: boolean;
  problem: boolean;
  temp: string;
  tone: Tone;
}

function bayState(d: DiskDef, warn: number, bad: number): BayState {
  const ue = d.usage ? useEntity(d.usage).value : undefined;
  const spin = d.spin ? useEntity(d.spin).value : undefined;
  const health = d.health ? useEntity(d.health).value : undefined;
  const te = d.temp ? useEntity(d.temp).value : undefined;
  const n = ue && !dead(ue) ? Number(ue.state) : NaN;
  const usage = Number.isFinite(n) ? n : null;
  const problem = health?.state === 'on';
  const tn = te && !dead(te) ? Number(te.state) : NaN;
  const tone: Tone = problem
    ? 'bad'
    : usage === null
      ? 'idle'
      : usage >= bad
        ? 'bad'
        : usage >= warn
          ? 'warn'
          : 'ok';
  return {
    d,
    usage,
    asleep: spin?.state === 'off',
    spinning: spin?.state === 'on',
    problem,
    temp: Number.isFinite(tn) ? `${Math.round(tn)}°` : '',
    tone,
  };
}

function Bays({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const warn = m.warn ?? 85;
  const bad = m.bad ?? 95;
  const bays = (m.disks ?? []).map((d) => bayState(d, warn, bad));
  const asleep = bays.filter((b) => b.asleep).length;
  const spinning = bays.filter((b) => b.spinning).length;
  const problems = bays.filter((b) => b.problem).length;
  const parts = [
    problems ? `${problems} with a problem` : '',
    spinning ? `${spinning} spinning` : '',
    asleep ? `${asleep} asleep` : '',
  ].filter(Boolean);
  return (
    <div class={s.group}>
      <div class={s.groupHead}>
        <Label icon="mdi:harddisk" text={m.label?.trim() || 'Drives'} />
        <span class={s.groupSum} data-tone={problems ? 'bad' : undefined}>
          {parts.join(' · ')}
        </span>
      </div>
      <div class={s.bays}>
        {bays.map((b) => {
          const led = b.problem ? 'bad' : b.asleep ? 'sleep' : b.spinning ? 'ok' : 'idle';
          const tip = [
            b.d.name,
            b.usage !== null ? `${Math.round(b.usage)}% full` : '',
            b.problem ? 'problem' : b.asleep ? 'asleep' : b.spinning ? 'spinning' : '',
            b.temp,
          ]
            .filter(Boolean)
            .join(' · ');
          const target = b.d.usage ?? b.d.health ?? b.d.spin;
          return (
            <button
              type="button"
              key={b.d.name}
              class={s.bay}
              data-tone={b.tone}
              disabled={!ctx.open || !target}
              onClick={() => target && ctx.open?.(target)}
              title={tip}
            >
              <span class={s.slot} data-empty={b.usage === null || undefined}>
                {b.usage !== null && <i style={{ height: `${Math.max(b.usage, 3)}%` }} />}
                <b class={s.led} data-led={led} />
                <span class={s.bayText} data-sleep={(b.asleep && !b.problem) || undefined}>
                  {b.problem ? '!' : b.asleep ? 'zz' : b.usage !== null ? `${Math.round(b.usage)}%` : ''}
                </span>
              </span>
              <span class={s.bayName}>{b.d.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface DotState {
  id: string;
  name: string;
  on: boolean;
  gone: boolean;
  update: boolean;
}

function dotStates(m: ServerMetric, deviceName: string): DotState[] {
  return (m.entities ?? []).map((id) => {
    const e = useEntity(id).value;
    const update = updateFor(id).some((u) => useEntity(u).value?.state === 'on');
    const name = shortLabel(e ? displayName(e, id) : id, deviceName).replace(/^(container|vm)\s+/i, '');
    return { id, name, on: e?.state === 'on', gone: dead(e), update };
  });
}

function Dots({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const dots = dotStates(m, ctx.deviceName);
  const on = dots.filter((d) => d.on).length;
  const updates = dots.filter((d) => d.update).length;
  const label = m.label?.trim() || 'Running';
  const icon = /vm/i.test(label) ? 'mdi:monitor' : 'mdi:docker';
  return (
    <div class={`${s.group} ${s.dotGroup}`}>
      <div class={s.groupHead}>
        <Label icon={icon} text={label} />
        <span class={s.groupSum}>
          <b>{on}</b>
          <span class={s.long}> of {dots.length} running</span>
          <span class={s.short}>/{dots.length}</span>
          {updates > 0 && (
            <span class={s.upd}> · {updates === 1 ? '1 update' : `${updates} updates`}</span>
          )}
        </span>
      </div>
      <span class={s.dotBar} aria-hidden="true">
        <i style={{ width: `${dots.length ? (on / dots.length) * 100 : 0}%` }} />
      </span>
      <div class={s.dots}>
        {dots.map((d) => (
          <i
            key={d.id}
            data-state={d.gone ? 'gone' : d.on ? 'on' : 'off'}
            data-update={d.update || undefined}
            title={`${d.name}: ${d.gone ? 'not reporting' : d.on ? 'running' : 'stopped'}${d.update ? ' · update available' : ''}`}
          />
        ))}
      </div>
    </div>
  );
}

/* ---------- the small card ---------- */

function Mini({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  if (m.show === 'dial') return <Dial m={m} ctx={ctx} />;
  if (m.show === 'bays') {
    const bays = (m.disks ?? []).map((d) => bayState(d, m.warn ?? 85, m.bad ?? 95));
    const problems = bays.filter((b) => b.problem).length;
    const asleep = bays.filter((b) => b.asleep).length;
    return (
      <div class={s.tile} data-tone={problems ? 'bad' : 'ok'}>
        <Label icon="mdi:harddisk" text={m.label?.trim() || 'Drives'} />
        <span class={s.value}>{problems ? `${problems} !` : bays.length}</span>
        <span class={s.sub}>{asleep ? `${asleep} asleep` : 'all spinning'}</span>
      </div>
    );
  }
  if (m.show === 'dots') {
    const dots = dotStates(m, ctx.deviceName);
    const on = dots.filter((d) => d.on).length;
    return (
      <div class={s.tile} data-tone="accent">
        <Label icon={/vm/i.test(m.label ?? '') ? 'mdi:monitor' : 'mdi:docker'} text={m.label?.trim() || 'Running'} />
        <span class={s.value}>
          {on}
          <small>/{dots.length}</small>
        </span>
      </div>
    );
  }
  return <Tile m={m} ctx={ctx} />;
}
