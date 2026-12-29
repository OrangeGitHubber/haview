import { useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Modal } from '../components/Modal';
import { useElementSize } from '../lib/useElementSize';
import { fmtBytes } from './trafficApi';
import {
  groupColor,
  groupIdOf,
  groupsOf,
  layoutFlow,
  withValues,
  noise,
  type FlowApp,
  type FlowLevels,
  type GroupOptions,
  type TrafficGroup,
} from './trafficGroups';
import tm from './trafficMatrix.module.css';
import styles from './trafficFlow.module.css';

/**
 * Where one device's download went: the total on the left fans out to the app
 * groups, which split again into their apps. Two looks, same layout:
 * - strings: every string runs unbroken from the total to one app, so the
 *   number of strings is its share
 * - sankey: one solid band per group and per app, its thickness is the share
 */
export type FlowStyle = 'strings' | 'sankey';

/** a filled band between two vertical edges, `h` px thick at both ends */
function band(xa: number, ya: number, xb: number, yb: number, h: number): string {
  const m = (xa + xb) / 2;
  const t = h / 2;
  const n = (v: number) => v.toFixed(1);
  return (
    `M${n(xa)} ${n(ya - t)}C${n(m)} ${n(ya - t)} ${n(m)} ${n(yb - t)} ${n(xb)} ${n(yb - t)}` +
    `V${n(yb + t)}C${n(m)} ${n(yb + t)} ${n(m)} ${n(ya + t)} ${n(xa)} ${n(ya + t)}Z`
  );
}

export function TrafficFlow({
  device,
  windowLabel,
  apps: topApps,
  options: topOptions,
  levels,
  look = 'strings',
  canBlock,
  onMove,
  onBlock,
  onClose,
  fmt = fmtBytes,
  subtitle,
  noun = 'apps',
  emptyText = 'No downloads in this period.',
  detail,
  actions,
  groupActions,
  total: totalIs,
  parts,
  hold,
  inline = false,
}: {
  device: string;
  windowLabel: string;
  apps: FlowApp[];
  options: GroupOptions;
  /** deeper levels, opened from an item (energy tile) */
  levels?: FlowLevels;
  look?: FlowStyle;
  canBlock?: (appId: number) => boolean;
  /** put an app in another group (kept in the tile's settings); without it there is no Group picker */
  onMove?: (appId: number, groupId: string) => void;
  onBlock?: (app: FlowApp) => void;
  onClose: () => void;
  /** how a value is written (bytes by default; the energy tile passes W / kWh) */
  fmt?: (v: number) => string;
  /** line under the title; default "downloaded in the last <window>" */
  subtitle?: string;
  /** what the right-hand items are called ("apps", "devices") */
  noun?: string;
  emptyText?: string;
  /** footer text for a picked item; default "<down> down, <up> up" */
  detail?: (app: FlowApp) => string;
  /** extra buttons in the footer for a picked item (the energy tile's History) */
  actions?: (app: FlowApp) => ComponentChildren;
  /** extra buttons in the footer while a group or level is open */
  groupActions?: (id: string) => ComponentChildren;
  /** the total when it is measured by itself; default the items added up */
  total?: number;
  /** what that total is made of, listed under it on the left */
  parts?: { key: string; label: string; value: number | null; onClick?: () => void }[];
  /** live numbers: keep every row in its place once `fixed`. Another `key`
   *  (other numbers, other settings) sorts again */
  hold?: { key: string; fixed: boolean };
  /** drawn inside a tile instead of a dialog: no title row, no Close; onClose unused */
  inline?: boolean;
}) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const [focus, setFocus] = useState<string | null>(null);
  const [pick, setPick] = useState<number | null>(null);

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const narrow = size.width > 0 && size.width < 38 * rem;
  const sankey = look === 'sankey';
  const level = focus ? levels?.[focus] : undefined;
  const apps = level ? level.apps : topApps;
  const liveOptions: GroupOptions = level
    ? { groups: [level.group], appGroups: Object.fromEntries(level.apps.map((a) => [a.id, level.group.id])) }
    : topOptions;

  // what each level looked like when it got its order: the items with their
  // values then. Items that turn up later come after them; ones that drop to
  // nothing stay
  const held = useRef<{ key: string; levels: Map<string, Map<number, { app: FlowApp; group: TrafficGroup }>> }>();
  if (held.current?.key !== hold?.key) held.current = hold && { key: hold.key, levels: new Map() };
  let options = liveOptions;
  let shape: FlowApp[] | null = null;
  if (hold && held.current) {
    const id = level ? (focus as string) : '';
    const byId = new Map(groupsOf(liveOptions).map((g) => [g.id, g]));
    const first = !hold.fixed || !held.current.levels.has(id);
    const items = first ? new Map<number, { app: FlowApp; group: TrafficGroup }>() : held.current.levels.get(id)!;
    for (const a of apps) {
      const group = byId.get(groupIdOf(a.id, liveOptions));
      if (group && !items.has(a.id) && (a.down > 0 || a.keep))
        items.set(a.id, { app: { ...a, down: first ? a.down : 0, keep: true }, group });
    }
    // nothing used yet: no order to keep
    if (apps.some((a) => a.down > 0)) held.current.levels.set(id, items);
    for (const { group } of items.values()) if (!byId.has(group.id)) byId.set(group.id, group);
    shape = [...items.values()].map((x) => x.app);
    options = {
      groups: [...byId.values()],
      appGroups: Object.fromEntries([...items].map(([k, x]) => [k, x.group.id])),
    };
  }
  const groups = groupsOf(options);
  const focusGroup = groups.find((g) => g.id === focus) ?? null;

  const flow = useMemo(
    () => {
      if (size.height <= 0) return null;
      const at = { height: size.height, slot: 1.75 * rem, gap: 0.25 * rem, focus: focusGroup?.id, noun };
      return shape?.length ? withValues(layoutFlow(shape, options, at), apps) : layoutFlow(apps, options, at);
    },
    [apps, options.groups, options.appGroups, size.height, focusGroup?.id, rem, noun],
  );

  // shares are of the whole, on every level
  const total = totalIs ?? topApps.reduce((s, a) => s + a.down, 0);
  const pct = (v: number) => {
    const p = total > 0 ? (v / total) * 100 : 0;
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };
  /** Back: one level up, or to all groups */
  const up = () => open(level?.up ?? null);
  const back = (
    <button class={styles.back} onClick={up} aria-label={level ? 'Back one level' : 'Back to all groups'}>
      ←
    </button>
  );
  const picked = pick === null ? null : apps.find((a) => a.id === pick) ?? null;

  // columns: total · group · app (labels sit right of the last one)
  const w = size.width;
  const bar = Math.max(6, 0.5 * rem);
  const x0 = bar;
  const x1 = w * (narrow ? 0.3 : sankey ? 0.36 : 0.42);
  // room for the item labels on the right: more on a wide tile, so names
  // aren't cut short when there is space for them
  const labelRoom = narrow ? 9.8 : Math.max(16, Math.min(28, (w / rem) * 0.22));
  const x2 = w - labelRoom * rem;
  // group labels may use the space between their column and the item column
  const groupMax = Math.max(10 * rem, Math.min(x2 - x1 - 2 * rem, 26 * rem));

  const strings = useMemo(() => {
    if (!flow || w <= 0 || sankey) return [];
    const out: { key: string; group: string; app: string; d: string; width: number; o: number; i: number }[] = [];
    let rootAt = flow.rootY - flow.rootH / 2;
    for (const g of flow.groups) {
      const gTop = g.y - g.h / 2;
      // one entry per string of this group, top to bottom on the right
      const ends: { key: string; y: number; th: number }[] = [];
      for (const n of g.nodes) {
        const count = Math.max(1, Math.min(16, Math.round(n.h / (0.32 * rem))));
        const th = n.h / count;
        for (let j = 0; j < count; j++) ends.push({ key: n.key, y: n.y - n.h / 2 + th * (j + 0.5), th });
      }
      // inside the group the strings cross over each other a little, like a
      // loosely held bunch; the order is fixed per string, so it never jumps
      const seed = (s: string, i: number) => noise([...s].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9973 + i);
      const order = ends
        .map((e, i) => ({ e, i, at: i + (seed(e.key, i) - 0.5) * Math.min(9, ends.length) }))
        .sort((a, b) => a.at - b.at);
      let mid = gTop;
      const midY = new Map<number, number>();
      for (const s of order) {
        midY.set(s.i, mid + s.e.th / 2);
        mid += s.e.th;
      }
      let root = rootAt;
      ends.forEach((e, i) => {
        const y0 = root + e.th / 2;
        root += e.th;
        const r = seed(e.key, i + 50);
        const r2 = seed(e.key, i + 90);
        const m = midY.get(i) as number;
        // the loops: each string swings a different distance past its straight course
        const loose = focusGroup ? 3 : 1;
        const sway = (r - 0.5) * 3.4 * rem * loose;
        const sway2 = (r2 - 0.5) * 2.2 * rem * loose;
        const a = x1 - x0;
        const b = x2 - x1;
        const d = focusGroup
          ? `M${x0} ${y0}C${x0 + (x2 - x0) * (0.35 + r * 0.2)} ${y0 + sway} ${x2 - (x2 - x0) * (0.35 + r2 * 0.2)} ${e.y - sway2} ${x2} ${e.y}`
          : `M${x0} ${y0}C${x0 + a * (0.4 + r * 0.2)} ${y0 + sway} ${x1 - a * 0.42} ${m} ${x1} ${m}` +
            `C${x1 + b * 0.42} ${m} ${x2 - b * (0.4 + r2 * 0.2)} ${e.y + sway2} ${x2} ${e.y}`;
        out.push({
          key: `${e.key}-${i}`,
          group: g.group.id,
          app: e.key,
          d: d.replace(/(\.\d)\d+/g, '$1'),
          width: Math.max(1, Math.min(e.th * 0.7, 0.3 * rem)),
          o: 0.5 + r * 0.45,
          i: out.length,
        });
      });
      rootAt += g.h;
    }
    return out;
  }, [flow, w, x1, x2, focusGroup?.id, rem, sankey]);

  const bands = useMemo(() => {
    if (!flow || w <= 0 || !sankey) return [];
    // `app` empty: the whole group's band. `part`: one app's share inside that
    // band, only shown while the app is picked
    const out: { key: string; group: string; app: string; part?: boolean; d: string; title: string }[] = [];
    let root = flow.rootY - flow.rootH / 2;
    for (const g of flow.groups) {
      const id = g.group.id;
      if (!focusGroup) {
        out.push({
          key: id,
          group: id,
          app: '',
          d: band(x0, root + g.h / 2, x1, g.y, g.h),
          title: `${g.group.name}: ${fmt(g.value)}`,
        });
      }
      let at = 0;
      for (const n of g.nodes) {
        const yr = root + at + n.h / 2;
        const yg = g.y - g.h / 2 + at + n.h / 2;
        const title = `${n.label}: ${fmt(n.value)}`;
        if (focusGroup) {
          out.push({ key: n.key, group: id, app: n.key, d: band(x0, yr, x2, n.y, n.h), title });
        } else {
          out.push({ key: `${n.key}-in`, group: id, app: n.key, part: true, d: band(x0, yr, x1, yg, n.h), title });
          out.push({ key: n.key, group: id, app: n.key, d: band(x1 + bar, yg, x2, n.y, n.h), title });
        }
        at += n.h;
      }
      root += g.h;
    }
    return out;
  }, [flow, w, x1, x2, bar, focusGroup?.id, sankey, fmt]);

  const open = (g: string | null) => {
    setFocus(g);
    setPick(null);
  };

  const colorOf = (id: string) => {
    const g = groups.find((x) => x.id === id);
    return g ? groupColor(g) : undefined;
  };

  const partList = parts && parts.length > 0 && !focusGroup && (
    <div class={`${styles.parts}${narrow ? ` ${styles.partsRow}` : ''}`}>
      {parts.map((p) => (
        <button key={p.key} disabled={!p.onClick} onClick={p.onClick} title="History">
          <span>{p.label}</span> <b>{p.value === null ? '–' : fmt(p.value)}</b>
        </button>
      ))}
    </div>
  );

  const body = (
      <div class={`${styles.flow}${inline ? ` ${styles.inline}` : ''}`}>
        {!inline && (
        <div class={styles.head}>
          <h2 id="tm-flow-title" class={tm.dialogTitle}>
            {focusGroup && back}
            {device}
            {focusGroup && <span class={styles.crumb}> · {focusGroup.name}</span>}
          </h2>
          <span class={styles.sub}>{subtitle ?? `downloaded in the last ${windowLabel}`}</span>
          <button class={`hv-close ${styles.headClose}`} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        )}

        {inline && focusGroup && (
          <div class={styles.inlineHead}>
            <button class={styles.backPill} onClick={up} aria-label={level ? 'Back one level' : 'Back to all groups'}>
              ← Back
            </button>
            <strong>{focusGroup.name}</strong>
          </div>
        )}

        {narrow && partList}
        <div class={styles.scroll} ref={ref}>
          <div class={styles.plot} style={flow ? { minHeight: `${flow.height}px` } : undefined}>
            {flow && flow.total === 0 && <p class={styles.empty}>{emptyText}</p>}
            {flow && flow.total > 0 && w > 0 && (
              <>
                <svg class={styles.svg} width={w} height={flow.height} aria-hidden="true" key={focus ?? 'all'}>
                  <defs>
                    {flow.groups.map((g) => (
                      <linearGradient
                        key={g.group.id}
                        id={`tmf-${g.group.id}`}
                        gradientUnits="userSpaceOnUse"
                        x1={x0}
                        x2={focusGroup ? x0 + 1 : x1}
                        y1={0}
                        y2={0}
                      >
                        <stop offset="0" stop-color="var(--text-dim)" />
                        <stop offset="0.75" stop-color={groupColor(g.group)} />
                      </linearGradient>
                    ))}
                  </defs>
                  {sankey && (
                    <g class={styles.bands}>
                      {bands
                        .filter((b) => !b.part || (pick !== null && b.app === String(pick)))
                        .map((b) => (
                          <path
                            key={b.key}
                            d={b.d}
                            class={`${styles.band}${
                              pick === null ? '' : b.app === String(pick) ? ` ${styles.bandOn}` : ` ${styles.bandOff}`
                            }`}
                            fill={b.app && !b.part && !focusGroup ? colorOf(b.group) : `url(#tmf-${b.group})`}
                            onClick={() => {
                              const id = Number(b.app);
                              const to = apps.find((a) => a.id === id)?.opens;
                              if (to) open(to);
                              else if (b.app && Number.isFinite(id)) setPick(id === pick ? null : id);
                              else open(b.group);
                            }}
                          >
                            <title>{b.title}</title>
                          </path>
                        ))}
                      {!focusGroup &&
                        flow.groups.map((g) => (
                          <rect
                            key={g.group.id}
                            x={x1}
                            y={g.y - g.h / 2}
                            width={bar}
                            height={g.h}
                            rx={Math.min(3, g.h / 2)}
                            fill={groupColor(g.group)}
                          />
                        ))}
                    </g>
                  )}
                  {strings.map((s) => (
                    <path
                      key={s.key}
                      d={s.d}
                      pathLength={1}
                      class={`${styles.string}${pick !== null && s.app !== String(pick) ? ` ${styles.faded}` : ''}`}
                      stroke={`url(#tmf-${s.group})`}
                      stroke-width={s.width}
                      style={{ '--o': s.o.toFixed(2), '--delay': `${(s.i % 12) * 25}ms` } as Record<string, string>}
                    />
                  ))}
                  <rect
                    class={styles.root}
                    x={0}
                    y={flow.rootY - flow.rootH / 2}
                    width={bar}
                    height={flow.rootH}
                    rx={bar / 2}
                    fill={focusGroup ? groupColor(focusGroup) : undefined}
                  />
                  {flow.groups.flatMap((g) =>
                    g.nodes.map((n) => (
                      <rect
                        key={n.key}
                        x={x2}
                        y={n.y - n.h / 2}
                        width={bar}
                        height={n.h}
                        rx={Math.min(4, n.h / 2)}
                        fill={groupColor(g.group)}
                      />
                    )),
                  )}
                </svg>

                <div class={styles.total} style={{ left: `${bar + 0.5 * rem}px`, top: `${flow.rootY}px` }}>
                  <strong>{fmt(focusGroup ? flow.total : total)}</strong>
                  <span>{focusGroup ? pct(flow.total) : 'all'}</span>
                  {!narrow && partList}
                </div>

                {!focusGroup &&
                  flow.groups.map((g) => (
                    <button
                      key={g.group.id}
                      class={`${styles.group}${sankey && !narrow ? ` ${styles.groupBeside}` : ''}`}
                      style={{ left: `${sankey ? x1 + (narrow ? bar / 2 : bar + 0.4 * rem) : x1}px`, top: `${g.y}px`, '--c': groupColor(g.group), '--gmax': `${Math.round(groupMax)}px` } as Record<string, string>}
                      onClick={() => open(g.group.id)}
                      aria-label={`${g.group.name}: ${fmt(g.value)}, ${pct(g.value)}. Open`}
                    >
                      <span class={styles.groupName}>{g.group.name}</span>
                      <span class={styles.num}>{fmt(g.value)}</span>
                    </button>
                  ))}

                {flow.groups.flatMap((g) =>
                  g.nodes.map((n) => (
                    <button
                      key={n.key}
                      class={`${styles.app}${n.app && n.app.id === pick ? ` ${styles.appOn}` : ''}`}
                      style={{ left: `${x2 + bar + 0.15 * rem}px`, top: `${n.y}px` }}
                      onClick={() =>
                        n.app?.opens
                          ? open(n.app.opens)
                          : n.app
                            ? setPick(n.app.id === pick ? null : n.app.id)
                            : open(g.group.id)
                      }
                      aria-pressed={n.app && !n.app.opens ? n.app.id === pick : undefined}
                      aria-label={`${n.label}: ${fmt(n.value)}, ${pct(n.value)}`}
                      title={n.label}
                    >
                      <span class={n.app ? styles.appName : `${styles.appName} ${styles.more}`}>
                        {n.label}
                        {n.app?.opens && ' ›'}
                      </span>
                      <span class={styles.num}>{fmt(n.value)}</span>
                      {!narrow && <span class={styles.pct}>{pct(n.value)}</span>}
                    </button>
                  )),
                )}
              </>
            )}
          </div>
        </div>

        <div class={styles.foot}>
          {picked ? (
            <>
              <span class={styles.detail}>
                <strong>{picked.label}</strong>{' '}
                {detail ? detail(picked) : `${fmt(picked.down)} down, ${fmt(picked.up)} up`} · {pct(picked.down)}
              </span>
              {onMove && (
              <label class={styles.move}>
                Group
                <select
                  value={groupIdOf(picked.id, options, groups)}
                  onChange={(e) => {
                    const to = (e.target as HTMLSelectElement).value;
                    onMove(picked.id, to);
                    if (focus) open(null);
                  }}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              )}
              {actions?.(picked)}
              {onBlock && canBlock?.(picked.id) && (
                <button class={tm.btn} onClick={() => onBlock(picked)}>
                  Block…
                </button>
              )}
            </>
          ) : (
            <span class={styles.hint}>
              {focusGroup
                ? onMove
                  ? `Tap an ${noun === 'apps' ? 'app' : 'item'} for details or to move it.`
                  : apps.some((a) => a.opens)
                    ? 'Tap an item for details; › opens what is under it.'
                    : 'Tap an item for details.'
                : `Tap a group to open it, or ${noun === 'apps' ? 'an app' : 'an item'} for details.`}
            </span>
          )}
          {!picked && focusGroup && groupActions?.(focusGroup.id)}
        </div>
      </div>
  );
  if (inline) return body;
  return (
    <Modal onClose={onClose} maxWidth={1080} labelledBy="tm-flow-title" solidOverlay>
      {body}
    </Modal>
  );
}
