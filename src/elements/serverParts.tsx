import { useId } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { HassEntity } from 'home-assistant-js-websocket';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { MdiIcon } from '../components/MdiIcon';
import { fmtDate, fmtTime } from '../lib/datetime';
import { minuteTick } from '../lib/clock';
import type { HistoryPoint } from './useHistory';
import { useServerTrend } from './useServerTrend';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import {
  defaults,
  isTemp,
  MANY_NAMES,
  metricIcon,
  read,
  SERVER_ICONS,
  serverName,
  shortLabel,
  subText,
  updateFor,
  uptimeText,
  daysAgo,
  isMirror,
  parityIds,
  type DiskDef,
  type Reading,
  type ServerMetric,
  type ServerOptions,
  type Tone,
} from './serverModel';
import s from './serverCard.module.css';

/**
 * What a machine's readings are drawn with, shared by the Server card and its
 * big view (ServerPopup): the parts of a card (Zone), one component per "Show
 * as" kind, and the pill that sums them up.
 */

export type Open = ((entityId: string) => void) | undefined;

export interface Ctx {
  deviceName: string;
  open: Open;
  /** in the big view: a trend under each dial, names next to the dots */
  big?: boolean;
  /** in the big view: how far back the trends go (24 on a card) */
  hours?: number;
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

/** badge, name, how the machine is doing and how long it has been up */
export function Head({
  o,
  metrics,
  children,
}: {
  o: ServerOptions;
  metrics: ServerMetric[];
  children?: ComponentChildren;
}) {
  const icon = SERVER_ICONS.find((i) => i.id === o.icon)?.mdi ?? 'mdi:server';
  const subtitle = o.subtitle === '-' ? '' : o.subtitle?.trim() || o.deviceSub || '';
  const up = o.uptimeEntity ? uptimeText(useEntity(o.uptimeEntity).value) : null;
  const sum = summary(metrics);
  return (
    <div class={s.head}>
      <span class={s.badge} data-tone={sum.tone}>
        <MdiIcon names={[icon]} />
      </span>
      <span class={s.names}>
        <span class={`${s.name} card-title`}>{serverName(o)}</span>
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
      {children}
    </div>
  );
}

export function Zone({ metrics, ctx, cls }: { metrics: ServerMetric[]; ctx: Ctx; cls: string }) {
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

export function summary(metrics: ServerMetric[]): { tone: Tone; text: string } {
  let bad = 0;
  let warn = 0;
  let live = 0;
  let total = 0;
  for (const m of metrics) {
    if (m.show === 'bays') {
      for (const d of m.disks ?? []) {
        const h = d.health ? useEntity(d.health).value : undefined;
        if (h?.state === 'on' || parityState(d)?.bad) bad++;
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

/** the trend line; in the big view also the highest reading and when that was */
function Trend({ m, e, id, ctx }: { m: ServerMetric; e: HassEntity | undefined; id: string; ctx: Ctx }) {
  const hours = ctx.hours ?? 24;
  const { points, peak, loading } = useServerTrend(id, hours);
  const svg = <Spark points={points} minSpan={spanFor(m, e)} />;
  if (!ctx.big) return <>{svg}</>;
  return (
    <>
      {m.show === 'dial' ? <span class={s.dialTrend}>{svg}</span> : svg}
      {/* the line keeps its place while another period loads */}
      <span class={s.peak}>{peak && e && !loading ? <Peak m={m} e={e} at={peak} hours={hours} /> : '\u00a0'}</span>
    </>
  );
}

function Peak({ m, e, at, hours }: { m: ServerMetric; e: HassEntity; at: HistoryPoint; hours: number }) {
  const r = read(m, { ...e, state: String(at.v) });
  const d = new Date(at.t);
  const time = fmtTime(d, { hour: 'numeric', minute: hours > 24 ? undefined : '2-digit' });
  const when = hours > 24 ? `${fmtDate(d, { weekday: 'short' })} ${time}` : time;
  const unit = shortUnit(r);
  return (
    <>
      Peak <b>{`${r.text}${unit === '°' || unit === '%' ? '' : ' '}${unit}`.trim()}</b> <i>{when}</i>
    </>
  );
}

function Spark({ points, minSpan }: { points: HistoryPoint[]; minSpan: number }) {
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
      {ctx.big && r.value !== null && (
        <Trend m={m} e={v.e} id={v.id} ctx={ctx} />
      )}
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
      {v.r.value !== null && <Trend m={m} e={v.e} id={v.id} ctx={ctx} />}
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
      {(!bar || ctx.big) && r.value !== null && <Trend m={m} e={v.e} id={v.id} ctx={ctx} />}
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
          {r.value !== null && <Trend m={m} e={v.e} id={v.id} ctx={{ ...ctx, big: false }} />}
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

interface ParityState {
  bad: boolean;
  /** "Valid", "Invalid" or how far a running check is, "42%" */
  text: string;
  /** the age of the last finished check, "75 d ago"; or "check" while one runs */
  note: string;
  tip: string;
  /** what a tap opens */
  target?: string;
}

/** how the array's parity is doing, for the parity drive's bay */
function parityState(d: DiskDef): ParityState | null {
  const ids = parityIds(d);
  if (!ids) return null;
  const pick = (list: string[]) => list.map((id) => useEntity(id).value).find((e) => !dead(e));
  const invalid = pick(ids.invalid);
  const running = pick(ids.running);
  const last = pick(ids.last);
  if (!invalid && !running) return null;
  const bad = invalid?.state === 'on';
  if (running?.state === 'on') {
    const n = Number(pick(ids.progress)?.state);
    const text = Number.isFinite(n) ? `${Math.round(n)}%` : '…';
    return { bad, text, note: 'check', tip: `parity check running, ${text}${bad ? ', parity not valid' : ''}`, target: running.entity_id };
  }
  const ended = last ? new Date(last.state) : null;
  const status = String(last?.attributes.status ?? 'completed').toLowerCase();
  const done = !!ended && !Number.isNaN(ended.getTime()) && status === 'completed';
  const note = done ? daysAgo(Math.floor((minuteTick.value - ended.getTime()) / 86_400_000)) : '';
  const errors = Number(last?.attributes.errors ?? NaN);
  const when = !ended || Number.isNaN(ended.getTime())
    ? ''
    : done
      ? `checked ${fmtDate(ended, { month: 'short', day: 'numeric', year: 'numeric' })} (${note})${Number.isFinite(errors) ? `, ${errors || 'no'} error${errors === 1 ? '' : 's'}` : ''}`
      : `last check ${status}`;
  return {
    bad,
    text: bad ? 'Invalid' : 'Valid',
    note,
    tip: [bad ? 'parity not valid' : 'parity valid', when].filter(Boolean).join(' · '),
    target: last?.entity_id ?? invalid?.entity_id,
  };
}

function Bays({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const warn = m.warn ?? 85;
  const bad = m.bad ?? 95;
  const bays = (m.disks ?? []).map((d) => bayState(d, warn, bad));
  const asleep = bays.filter((b) => b.asleep).length;
  // a healthy mirror drive has nothing of its own to say; one with a problem does
  const shown = bays.filter((b) => b.problem || !isMirror(b.d, m.disks ?? [], (d) => d === b.d && b.usage !== null));
  const spinning = bays.filter((b) => b.spinning).length;
  const parity = new Map(shown.map((b) => [b, parityState(b.d)] as const));
  const problems = bays.filter((b) => b.problem || parity.get(b)?.bad).length;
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
        {shown.map((b) => {
          const par = parity.get(b) ?? null;
          const led = b.problem || par?.bad ? 'bad' : b.asleep ? 'sleep' : b.spinning ? 'ok' : 'idle';
          const tip = [
            b.d.name,
            par?.tip ?? '',
            b.usage !== null ? `${Math.round(b.usage)}% full` : '',
            b.problem ? 'problem' : b.asleep ? 'asleep' : b.spinning ? 'spinning' : '',
            b.temp,
          ]
            .filter(Boolean)
            .join(' · ');
          const target = (b.problem ? b.d.health : par?.target) ?? b.d.usage ?? b.d.health ?? b.d.spin;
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
              <span class={s.slot} data-empty={(b.usage === null && !par) || undefined}>
                {b.usage !== null && <i style={{ height: `${Math.max(b.usage, 3)}%` }} />}
                <b class={s.led} data-led={led} />
                <span
                  class={s.bayText}
                  data-sleep={(b.asleep && !b.problem && !par) || undefined}
                  data-parity={par && !b.problem ? (par.bad ? 'bad' : 'ok') : undefined}
                >
                  {b.problem ? '!' : par ? par.text : b.asleep ? 'zz' : b.usage !== null ? `${Math.round(b.usage)}%` : ''}
                </span>
                {par?.note && <span class={s.bayNote}>{par.note}</span>}
              </span>
              <span class={s.bayName}>{b.d.name}</span>
              {ctx.big && b.temp && <span class={s.sub}>{b.temp}</span>}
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

const stateOfDot = (d: DotState) => (d.gone ? 'gone' : d.on ? 'on' : 'off');
const dotTip = (d: DotState) =>
  `${d.name}: ${d.gone ? 'not reporting' : d.on ? 'running' : 'stopped'}${d.update ? ' · update available' : ''}`;

function Dots({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  const dots = dotStates(m, ctx.deviceName);
  const on = dots.filter((d) => d.on).length;
  const updates = dots.filter((d) => d.update).length;
  const label = m.label?.trim() || 'Running';
  const icon = /vm/i.test(label) ? 'mdi:monitor' : 'mdi:docker';
  const named = ctx.big && m.names !== false;
  // a group with many names takes a full row of the big view
  const many = dots.length > (named ? MANY_NAMES : 24);
  return (
    <div class={`${s.group} ${s.dotGroup}`} data-many={many || undefined}>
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
      {named ? (
        <ul class={s.dotNames}>
          {[...dots]
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
            .map((d) => (
              <li key={d.id} data-state={stateOfDot(d)} title={dotTip(d)}>
                <i data-state={stateOfDot(d)} data-update={d.update || undefined} />
                <span>{d.name}</span>
              </li>
            ))}
        </ul>
      ) : (
        <div class={s.dots}>
          {dots.map((d) => (
            <i key={d.id} data-state={stateOfDot(d)} data-update={d.update || undefined} title={dotTip(d)} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- the small card ---------- */

export function Mini({ m, ctx }: { m: ServerMetric; ctx: Ctx }) {
  if (m.show === 'dial') return <Dial m={m} ctx={ctx} />;
  if (m.show === 'bays') {
    const bays = (m.disks ?? []).map((d) => bayState(d, m.warn ?? 85, m.bad ?? 95));
    const problems = bays.filter((b) => b.problem || parityState(b.d)?.bad).length;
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
