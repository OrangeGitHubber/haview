import { useMemo, useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useElementSize } from '../lib/useElementSize';
import { fmtBytes } from './trafficApi';
import {
  groupColor,
  groupIdOf,
  groupsOf,
  layoutFlow,
  noise,
  type FlowApp,
  type GroupOptions,
} from './trafficGroups';
import tm from './trafficMatrix.module.css';
import styles from './trafficFlow.module.css';

/**
 * Where one device's download went: the total on the left fans out as strings
 * to the app groups, which split again into their apps. Every string runs
 * unbroken from the total to one app, so the number of strings is its share.
 */
export function TrafficFlow({
  device,
  windowLabel,
  apps,
  options,
  canBlock,
  onMove,
  onBlock,
  onClose,
}: {
  device: string;
  windowLabel: string;
  apps: FlowApp[];
  options: GroupOptions;
  canBlock: (appId: number) => boolean;
  /** put an app in another group (kept in the tile's settings) */
  onMove: (appId: number, groupId: string) => void;
  onBlock: (app: FlowApp) => void;
  onClose: () => void;
}) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const [focus, setFocus] = useState<string | null>(null);
  const [pick, setPick] = useState<number | null>(null);

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const narrow = size.width > 0 && size.width < 38 * rem;
  const groups = groupsOf(options);
  const focusGroup = groups.find((g) => g.id === focus) ?? null;

  const flow = useMemo(
    () =>
      size.height > 0
        ? layoutFlow(apps, options, { height: size.height, slot: 1.75 * rem, gap: 0.25 * rem, focus: focusGroup?.id })
        : null,
    [apps, options.groups, options.appGroups, size.height, focusGroup?.id, rem],
  );

  const total = apps.reduce((s, a) => s + a.down, 0);
  const pct = (v: number) => {
    const p = total > 0 ? (v / total) * 100 : 0;
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };
  const picked = pick === null ? null : apps.find((a) => a.id === pick) ?? null;

  // columns: total · group · app (labels sit right of the last one)
  const w = size.width;
  const bar = Math.max(6, 0.5 * rem);
  const x0 = bar;
  const x1 = w * (narrow ? 0.3 : 0.42);
  const x2 = w - (narrow ? 9.8 : 16) * rem;

  const strings = useMemo(() => {
    if (!flow || w <= 0) return [];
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
  }, [flow, w, x1, x2, focusGroup?.id, rem]);

  const open = (g: string | null) => {
    setFocus(g);
    setPick(null);
  };

  return (
    <Modal onClose={onClose} maxWidth={1080} labelledBy="tm-flow-title" solidOverlay>
      <div class={styles.flow}>
        <div class={styles.head}>
          <h2 id="tm-flow-title" class={tm.dialogTitle}>
            {focusGroup && (
              <button class={styles.back} onClick={() => open(null)} aria-label="Back to all groups">
                ←
              </button>
            )}
            {device}
            {focusGroup && <span class={styles.crumb}> · {focusGroup.name}</span>}
          </h2>
          <span class={styles.sub}>downloaded in the last {windowLabel}</span>
        </div>

        <div class={styles.scroll} ref={ref}>
          <div class={styles.plot} style={flow ? { minHeight: `${flow.height}px` } : undefined}>
            {flow && flow.total === 0 && <p class={styles.empty}>No downloads in this period.</p>}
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
                  <strong>{fmtBytes(flow.total)}</strong>
                  <span>{focusGroup ? pct(flow.total) : 'all'}</span>
                </div>

                {!focusGroup &&
                  flow.groups.map((g) => (
                    <button
                      key={g.group.id}
                      class={styles.group}
                      style={{ left: `${x1}px`, top: `${g.y}px`, '--c': groupColor(g.group) } as Record<string, string>}
                      onClick={() => open(g.group.id)}
                      aria-label={`${g.group.name}: ${fmtBytes(g.value)}, ${pct(g.value)}. Open`}
                    >
                      <span class={styles.groupName}>{g.group.name}</span>
                      <span class={styles.num}>{fmtBytes(g.value)}</span>
                    </button>
                  ))}

                {flow.groups.flatMap((g) =>
                  g.nodes.map((n) => (
                    <button
                      key={n.key}
                      class={`${styles.app}${n.app && n.app.id === pick ? ` ${styles.appOn}` : ''}`}
                      style={{ left: `${x2 + bar + 0.15 * rem}px`, top: `${n.y}px` }}
                      onClick={() => (n.app ? setPick(n.app.id === pick ? null : n.app.id) : open(g.group.id))}
                      aria-pressed={n.app ? n.app.id === pick : undefined}
                      aria-label={`${n.label}: ${fmtBytes(n.value)}, ${pct(n.value)}`}
                      title={n.label}
                    >
                      <span class={n.app ? styles.appName : `${styles.appName} ${styles.more}`}>{n.label}</span>
                      <span class={styles.num}>{fmtBytes(n.value)}</span>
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
                <strong>{picked.label}</strong> {fmtBytes(picked.down)} down, {fmtBytes(picked.up)} up · {pct(picked.down)}
              </span>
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
              {canBlock(picked.id) && (
                <button class={tm.btn} onClick={() => onBlock(picked)}>
                  Block…
                </button>
              )}
            </>
          ) : (
            <span class={styles.hint}>
              {focusGroup ? 'Tap an app for details or to move it.' : 'Tap a group to open it, or an app for details.'}
            </span>
          )}
          <button class={tm.btn} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
