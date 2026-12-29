import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { GROUP_COLORS } from './trafficGroups';
import { timeTicks, valueTicks, when } from './RoomGraph';
import { shortNumber } from './roomFace';
import type { EnergyNode, Meter } from './energyMeters';
import { bandsOf, kwhOf, mainsOf, usePowerHistory, valuesOf, withRest, type Band } from './energySeries';
import styles from './energyGraph.module.css';

const watts = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kW` : `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)} W`;
const kwh = (v: number) => `${v >= 10 ? v.toFixed(1) : v.toFixed(2)} kWh`;

const NEUTRAL = [GROUP_COLORS[8], '#5f646d'];

interface Level {
  id: string;
  name: string;
  nodes: EnergyNode[];
  parent?: EnergyNode;
}

const powerIds = (list: EnergyNode[]): string[] =>
  list.flatMap((n) => [...(n.meter.power ? [n.meter.power] : []), ...powerIds(n.children)]);

/** find the level again in the current tree (its nodes are new every render) */
function find(list: EnergyNode[], key: string): EnergyNode | undefined {
  for (const n of list) {
    const hit = n.meter.key === key ? n : find(n.children, key);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Power over time as stacked bands: the top edge is the total, each band what
 * one device drew. Point at a moment to read every band there; the list hides
 * a band (the square), shows it alone (the name) or opens it (the arrow).
 */
export function EnergyGraph({
  tree,
  hours,
  mains = [],
  restKey,
  full = false,
}: {
  tree: EnergyNode[];
  /** the meters the total comes from */
  mains?: Meter[];
  /** the top-level device that is the rest of that total */
  restKey?: string;
  hours: number;
  /** in the big window instead of on the tile */
  full?: boolean;
}) {
  const ids = useMemo(
    () => [...new Set([...powerIds(tree), ...mains.flatMap((m) => m.power ?? [])])].sort(),
    [tree, mains],
  );
  const { data: read, loading, error } = usePowerHistory(ids, hours);
  /** opened devices, from the top: meter keys, or '~small' with its members */
  const [path, setPath] = useState<{ key: string; members?: string[] }[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [solo, setSolo] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const ranks = useRef(new Map<string, Map<string, number>>());
  const slots = useRef(new Map<string, Map<string, number>>());
  const touchTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(touchTimer.current), []);
  useEffect(() => setAt(null), [hours]);

  let level: Level = { id: '', name: '', nodes: tree };
  for (const step of path) {
    if (step.members) {
      const nodes = step.members.map((k) => find(tree, k)).filter((n): n is EnergyNode => !!n);
      level = { id: `${level.id}/small`, name: 'Smaller ones', nodes };
    } else {
      const n = find(tree, step.key);
      if (!n) break;
      level = { id: `${level.id}/${step.key}`, name: n.meter.name, nodes: n.children, parent: n };
    }
  }
  const go = (next: typeof path) => {
    setPath(next);
    setHidden(new Set());
    setSolo(null);
    setAt(null);
  };

  if (!read || (!read.n && !loading))
    return (
      <div class={styles.empty}>
        {loading ? 'Loading history…' : error ? `No history (${error})` : 'Not enough history yet.'}
      </div>
    );

  const mainIds = mains.flatMap((m) => m.power ?? []);
  const whole = mainIds.length && mainIds.length === mains.length ? mainsOf(mainIds, read) : null;
  const data = whole && restKey ? withRest(tree, restKey, whole, read) : read;

  const rankId = `${data.hours}${level.id}`;
  const rank = ranks.current.get(rankId) ?? new Map<string, number>();
  ranks.current.set(rankId, rank);
  const bands = bandsOf(level.nodes, data, level.parent, rank);

  // a device keeps its colour while it is on the graph, whatever its rank
  const mine = slots.current.get(level.id) ?? new Map<string, number>();
  slots.current.set(level.id, mine);
  const colored = bands.filter((b) => !b.neutral);
  for (const k of [...mine.keys()]) if (!colored.some((b) => b.key === k)) mine.delete(k);
  for (const b of colored) {
    if (mine.has(b.key)) continue;
    const used = new Set(mine.values());
    mine.set(b.key, [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !used.has(i)) ?? 0);
  }
  const neutrals = bands.filter((b) => b.neutral);
  const colorOf = (b: Band) =>
    b.neutral ? NEUTRAL[neutrals.indexOf(b) % 2] : GROUP_COLORS[mine.get(b.key) ?? 0];

  const soloOn = solo !== null && bands.some((b) => b.key === solo);
  const isOn = (b: Band) => (soloOn ? b.key === solo : !hidden.has(b.key));
  const on = bands.filter(isOn);

  const { n, t0, step } = data;
  const span = hours * 3_600_000;
  const end = t0 + Math.max(span, n * step);
  const xOf = (t: number) => ((t - t0) / (end - t0)) * 100;
  const mid = (i: number) => t0 + (i + 0.5) * step;

  // running totals, bottom to top
  const tops: number[][] = [];
  const known: boolean[] = [];
  let below = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) known[i] = on.some((b) => b.vals[i] !== null);
  for (const b of on) {
    below = below.map((v, i) => v + (b.vals[i] ?? 0));
    tops.push(below);
  }
  const total = tops[tops.length - 1] ?? below;
  // with everything on, the total is what the main meters read
  const exact = whole && !path.length && on.length === bands.length ? whole : null;
  const said = total.map((v, i) => exact?.[i] ?? v);
  if (exact) for (let i = 0; i < n; i++) known[i] = known[i] || exact[i] !== null;
  let peak = -1;
  for (let i = 0; i < n; i++) if (known[i] && (peak < 0 || said[i] > said[peak])) peak = i;

  const max = Math.max(peak >= 0 ? said[peak] : 0, ...total, 1);
  const ticks = valueTicks(0, max, 0);
  const high = ticks[ticks.length - 1] || 1;
  const yOf = (v: number) => 100 - (v / high) * 100;
  const kilo = high >= 1000;

  /** stretches with readings, as [first, last] slot */
  const runs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (!known[i]) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  }
  /** along a running total, edge to edge of a stretch */
  const pts = (v: number[], [a, z]: [number, number]): [number, number][] => {
    const out: [number, number][] = [[xOf(t0 + a * step), yOf(v[a])]];
    for (let i = a; i <= z; i++) out.push([xOf(mid(i)), yOf(v[i])]);
    out.push([xOf(t0 + (z + 1) * step), yOf(v[z])]);
    return out;
  };
  const d = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L');
  const zero = new Array<number>(n).fill(0);
  const area = (i: number) =>
    runs
      .map((r) => `M${d(pts(tops[i], r))} L${d(pts(i ? tops[i - 1] : zero, r).reverse())} Z`)
      .join(' ');

  const cur = at !== null && at < n ? at : null;
  const point = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box || !n) return;
    const t = t0 + ((e.clientX - box.left) / box.width) * (end - t0);
    setAt(Math.min(Math.max(Math.floor((t - t0) / step), 0), n - 1));
    clearTimeout(touchTimer.current);
    // a finger leaves nothing behind to hover with: keep the reading a while
    if (e.pointerType !== 'mouse') touchTimer.current = setTimeout(() => setAt(null), 15_000);
  };
  const onKey = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!by || !n) return;
    e.preventDefault();
    setAt(Math.min(Math.max((cur ?? (by < 0 ? n : -1)) + by, 0), n - 1));
  };

  const sum = kwhOf(said, step);
  const windowText = hours > 24 ? `${hours / 24} days` : `${hours} hours`;
  // in use right now but without any averages: say so instead of leaving it out silently
  const missing = level.nodes
    .filter((x) => (x.value ?? 0) >= 1 && valuesOf(x, data).every((v) => v === null))
    .map((x) => x.meter.name);

  return (
    <div class={styles.wrap} data-full={full || undefined} data-stale={loading || undefined}>
      <div class={styles.top}>
        {path.length > 0 && (
          <button class={styles.back} onClick={() => go(path.slice(0, -1))} aria-label="Back one level">
            ← {level.name}
          </button>
        )}
        <span class={styles.read} aria-live="polite">
          {cur !== null ? (
            <>
              <b>{known[cur] ? watts(said[cur]) : 'No reading'}</b> {when(mid(cur), hours)}
            </>
          ) : (
            <>
              <b>{kwh(sum)}</b> in {windowText}
              {peak >= 0 && ` · most ${watts(said[peak])}, ${when(mid(peak), hours)}`}
            </>
          )}
        </span>
        {whole && !path.length && (
          <span class={styles.mains}>
            {mains.map((m) => {
              const v = data.byId.get(m.power!) ?? [];
              const x = cur === null ? kwh(kwhOf(v, step)) : v[cur] == null ? '–' : watts(v[cur] as number);
              return (
                <span key={m.key}>
                  {m.name} <b>{x}</b>
                </span>
              );
            })}
          </span>
        )}
      </div>

      <div class={styles.body}>
        <div class={styles.graph}>
          <div class={styles.yAxis} aria-hidden="true">
            {ticks.map((v) => (
              <span key={v} style={{ top: `${yOf(v)}%` }}>
                {kilo ? shortNumber(v / 1000) : shortNumber(v)}
                {v === high ? (kilo ? ' kW' : ' W') : ''}
              </span>
            ))}
          </div>
          <div
            ref={plot}
            class={styles.plot}
            role="group"
            tabIndex={0}
            aria-label={`Power over the last ${windowText}. Left and right arrows read a moment.`}
            onPointerDown={point}
            onPointerMove={point}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
            onKeyDown={onKey}
          >
            {ticks.map((v) => (
              <span key={v} class={styles.gridLine} style={{ top: `${yOf(v)}%` }} />
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {on.map((b, i) => (
                <path key={b.key} d={area(i)} fill={colorOf(b)} data-band={b.key} />
              ))}
            </svg>
            {cur !== null && <span class={styles.cross} style={{ left: `${xOf(mid(cur))}%` }} />}
            {!on.length && <span class={styles.none}>{bands.length ? 'Everything is hidden' : 'Nothing used'}</span>}
          </div>
          <div class={styles.xAxis} aria-hidden="true">
            {timeTicks(t0, end, hours)
              .filter(({ t }) => xOf(t) > 3 && xOf(t) < 97)
              .map(({ t, text }) => (
                <span key={t} style={{ left: `${xOf(t)}%` }}>
                  {text}
                </span>
              ))}
          </div>
        </div>

        <ul class={styles.legend}>
          {bands.map((b) => {
            const shown = isOn(b);
            const v = b.vals[cur ?? 0];
            return (
              <li key={b.key} class={styles.item} data-off={!shown || undefined}>
                <button
                  class={styles.swatch}
                  style={{ '--c': colorOf(b) } as Record<string, string>}
                  aria-pressed={shown}
                  aria-label={`${shown ? 'Hide' : 'Show'} ${b.name}`}
                  title={shown ? 'Hide' : 'Show'}
                  onClick={() => {
                    const next = new Set(soloOn ? bands.filter((x) => x.key !== solo).map((x) => x.key) : hidden);
                    if (next.has(b.key)) next.delete(b.key);
                    else next.add(b.key);
                    setSolo(null);
                    setHidden(next);
                  }}
                />
                <button
                  class={styles.name}
                  aria-pressed={soloOn && b.key === solo}
                  title={soloOn && b.key === solo ? 'Show all' : `Show only ${b.name}`}
                  onClick={() => {
                    setHidden(new Set());
                    setSolo(soloOn && b.key === solo ? null : b.key);
                  }}
                >
                  <span>{b.name}</span>
                  <b>{cur === null ? kwh(b.kwh) : v === null ? '–' : watts(v)}</b>
                </button>
                {b.opens && (
                  <button
                    class={styles.open}
                    aria-label={`Open ${b.name}`}
                    title="See what is behind it"
                    onClick={() =>
                      go([
                        ...path,
                        b.parent ? { key: b.key } : { key: b.key, members: b.opens!.map((x) => x.meter.key) },
                      ])
                    }
                  >
                    ›
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {missing.length > 0 && (
        <p class={styles.missing}>Home Assistant keeps no averages for {missing.join(', ')}, so it isn't in the graph.</p>
      )}
    </div>
  );
}
