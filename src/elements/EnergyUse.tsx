import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity } from '../lib/ha/entities';
import { updateElementOptions } from '../lib/settings';
import { GraphPopup } from './GraphPopup';
import { TrafficFlow } from './TrafficFlow';
import type { FlowApp, TrafficGroup } from './trafficGroups';
import {
  shownParent,
  useIntegratedToday,
  useMeters,
  type EnergyUseOptions,
  type Meter,
} from './energyMeters';
import styles from './energyUse.module.css';
import el from './elements.module.css';

/**
 * "Energy use": what every metered device in Home Assistant draws now (W) or
 * used today (kWh), as a tree. Devices plugged into another metered device
 * (set in the widget's options) sit under it; the parent's unmetered rest
 * shows as "Other", and the total adds up the top level only.
 */

type View = 'now' | 'today';

interface Node {
  meter: Meter;
  value: number | null;
  children: Node[];
}

function num(state: string | undefined): number | null {
  if (state === undefined) return null;
  const v = Number(state);
  return state.trim() !== '' && Number.isFinite(v) ? v : null;
}

/** energy sensors may report Wh; the tile works in kWh */
function kwh(state: string | undefined, unit: unknown): number | null {
  const v = num(state);
  if (v === null) return null;
  return unit === 'Wh' ? v / 1000 : unit === 'MWh' ? v * 1000 : v;
}

const fmtNow = (v: number) => fmt(v, 'now');
const fmtToday = (v: number) => fmt(v, 'today');

/* MDI "chart-sankey", inlined (importing '@mdi/js' pulls the whole set in) */
const mdiFlow =
  'M3 3V21H21V19H5V3H3M19 5C16.4 5 14.6 6.4 13.3 8.1 12.1 9.8 11.3 11.6 10.4 12.9 9.5 14.2 8.6 15 7 15V17C9.4 17 10.9 15.6 12 14 13.1 12.4 13.9 10.6 14.9 9.2 15.9 7.9 17 7 19 7V5Z';

/**
 * The tree as the traffic tile's flow diagram: total → top-level device →
 * what is plugged into it (plus its unmetered "Other"). A device with nothing
 * under it flows straight through to itself.
 */
function flowOf(
  tree: Node[],
  minOther: number,
): { apps: FlowApp[]; groups: TrafficGroup[]; appGroups: Record<string, string> } {
  const apps: FlowApp[] = [];
  const groups: TrafficGroup[] = [];
  const appGroups: Record<string, string> = {};
  const add = (label: string, v: number, gid: string) => {
    if (!(v > 0)) return;
    const id = apps.length + 1;
    apps.push({ id, label, down: v, up: 0 });
    appGroups[String(id)] = gid;
  };
  tree.forEach((r, i) => {
    if (!(r.value && r.value > 0) && !r.children.some((c) => (c.value ?? 0) > 0)) return;
    const gid = `m${i}`;
    groups.push({ id: gid, name: r.meter.name, color: i % 8 });
    if (!r.children.length) {
      add(r.meter.name, r.value ?? 0, gid);
      return;
    }
    let used = 0;
    for (const c of r.children) {
      add(c.meter.name, c.value ?? 0, gid);
      used += c.value ?? 0;
    }
    const rest = (r.value ?? 0) - used;
    if (rest >= minOther) add('Other (not metered)', rest, gid);
  });
  return { apps, groups, appGroups };
}

function fmt(v: number, view: View): string {
  if (view === 'now') {
    if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kW`;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1)} W`;
  }
  return `${v >= 10 ? v.toFixed(1) : v.toFixed(2)} kWh`;
}

type Ent = ReturnType<typeof useEntity>['value'];

/** the device is off the network: its sensors read unavailable */
function offlineOf(p: Ent, t: Ent): boolean {
  const s = p?.state ?? t?.state;
  return s === undefined || s === 'unavailable';
}

/** reads one meter's number; subscribes the tile to that sensor */
function useValue(m: Meter, view: View, integrated: Map<string, number>): number | null {
  const p = useEntity(m.power ?? '').value;
  const t = useEntity(m.today ?? '').value;
  if (offlineOf(p, t)) return null;
  if (view === 'now') {
    if (!m.power || !p) return null;
    const v = num(p.state);
    if (v === null) return null;
    return p.attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
  }
  if (m.today) return t ? kwh(t.state, t.attributes.unit_of_measurement) : null;
  return m.power ? (integrated.get(m.power) ?? null) : null;
}

export default function EnergyUse({ pageId, element, editing }: ElementProps) {
  const o = (element.options ?? {}) as EnergyUseOptions;
  const view: View = o.view === 'today' ? 'today' : 'now';
  const tile = useTile();
  const { meters, error } = useMeters();
  const [graph, setGraph] = useState<string | null>(null);
  const [flowOpen, setFlowOpen] = useState(false);

  const hidden = new Set(o.hidden ?? []);
  const shown = (meters ?? []).filter((m) => !hidden.has(m.key));
  const needIntegrate = shown.filter((m) => !m.today && m.power).map((m) => m.power as string);
  const integrated = useIntegratedToday(needIntegrate, view === 'today');

  // one value per meter, in a stable hook order (meters only change on a re-read)
  const values = new Map<string, number | null>();
  const offline = new Set<string>();
  for (const m of shown) {
    values.set(m.key, useValue(m, view, integrated));
    if (offlineOf(useEntity(m.power ?? '').value, useEntity(m.today ?? '').value))
      offline.add(m.key);
  }

  const title = o.title?.trim() || 'Energy use';
  const setView = (v: View) => updateElementOptions(pageId, element.id, { view: v });

  const shell = (body: ComponentChildren, total?: number | null) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={styles.head}>
        <span class={`${el.name} card-title`}>{title}</span>
        {total != null && (
          <button
            class={styles.total}
            disabled={editing}
            onClick={(e) => {
              e.stopPropagation();
              setFlowOpen(true);
            }}
            title="Show as a flow"
          >
            {fmt(total, view)}
          </button>
        )}
        {total != null && (
          <button
            class={styles.flowBtn}
            disabled={editing}
            aria-label="Show as a flow"
            title="Show as a flow"
            onClick={(e) => {
              e.stopPropagation();
              setFlowOpen(true);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={mdiFlow} />
            </svg>
          </button>
        )}
        <div class={styles.seg} role="group" aria-label="Show">
          {(['now', 'today'] as View[]).map((v) => (
            <button
              key={v}
              class={`${styles.segBtn}${view === v ? ` ${styles.segActive}` : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setView(v);
              }}
            >
              {v === 'now' ? 'Now' : 'Today'}
            </button>
          ))}
        </div>
      </div>
      {body}
    </div>
  );

  if (error && !meters) return shell(<p class={styles.note}>Can't read Home Assistant: {error}</p>);
  if (!meters) return shell(<p class={styles.note}>Loading…</p>);
  if (shown.length === 0)
    return shell(<p class={styles.note}>No devices with power or energy sensors.</p>);

  // build the tree
  const keys = new Set(shown.map((m) => m.key));
  const nodes = new Map<string, Node>();
  for (const m of shown)
    nodes.set(m.key, { meter: m, value: values.get(m.key) ?? null, children: [] });
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const p = shownParent(n.meter.key, o.parents ?? {}, keys);
    if (p) nodes.get(p)!.children.push(n);
    else roots.push(n);
  }
  const byValue = (a: Node, b: Node) =>
    (b.value ?? -1) - (a.value ?? -1) || a.meter.name.localeCompare(b.meter.name);
  const prune = (list: Node[]): Node[] =>
    list
      .map((n) => ({ ...n, children: prune(n.children) }))
      .filter((n) => !o.hideIdle || n.children.length > 0 || (n.value ?? 0) > 0)
      .sort(byValue);
  const tree = prune(roots);

  const total = roots.reduce((s, n) => s + (n.value ?? 0), 0);
  const scale = Math.max(...tree.map((n) => n.value ?? 0), 0) || 1;
  const showOther = o.showOther !== false;
  const minOther = view === 'now' ? 1 : 0.01;

  const rows: ComponentChildren[] = [];
  const walk = (list: Node[], depth: number) => {
    for (const n of list) {
      const target = view === 'today' && n.meter.today ? n.meter.today : n.meter.power;
      rows.push(
        <Row
          key={n.meter.key}
          name={n.meter.name}
          value={n.value}
          offline={offline.has(n.meter.key)}
          view={view}
          depth={depth}
          scale={scale}
          onClick={!editing && target ? () => setGraph(target) : undefined}
        />,
      );
      walk(n.children, depth + 1);
      if (n.children.length && n.value !== null) {
        const rest = n.value - n.children.reduce((s, c) => s + (c.value ?? 0), 0);
        // children using clearly more than the parent measures: the
        // "plugged into" setting is probably wrong
        if (-rest > Math.max(n.value * 0.1, minOther * 3))
          rows.push(
            <p
              key={`${n.meter.key}:warn`}
              class={styles.warn}
              style={{ '--depth': String(depth + 1) } as Record<string, string>}
            >
              The devices under {n.meter.name} use more than it measures. Check what they're plugged
              into (card settings).
            </p>,
          );
        else if (showOther && rest >= minOther)
          rows.push(
            <Row
              key={`${n.meter.key}:other`}
              name="Other (not metered)"
              value={rest}
              view={view}
              depth={depth + 1}
              scale={scale}
              other
            />,
          );
      }
    }
  };
  walk(tree, 0);

  return (
    <>
      {shell(<div class={styles.list}>{rows}</div>, total)}
      {graph && <GraphPopup entityId={graph} onClose={() => setGraph(null)} />}
      {flowOpen && (
        <TrafficFlow
          device={title}
          windowLabel=""
          subtitle={view === 'now' ? 'using power right now' : 'used today, since midnight'}
          {...(() => {
            const f = flowOf(tree, minOther);
            return { apps: f.apps, options: { groups: f.groups, appGroups: f.appGroups } };
          })()}
          look={o.flowStyle}
          fmt={view === 'now' ? fmtNow : fmtToday}
          noun="devices"
          emptyText="Nothing is using power right now."
          detail={(a) => (view === 'now' ? fmtNow(a.down) : fmtToday(a.down))}
          onClose={() => setFlowOpen(false)}
        />
      )}
    </>
  );
}

function Row(props: {
  name: string;
  value: number | null;
  view: View;
  depth: number;
  scale: number;
  other?: boolean;
  offline?: boolean;
  onClick?: () => void;
}) {
  const { name, value, view, depth, scale, other, offline, onClick } = props;
  const pct = value !== null ? Math.min(Math.max((value / scale) * 100, 0), 100) : 0;
  const cls = [
    styles.row,
    depth > 0 ? styles.child : '',
    other ? styles.other : '',
    offline ? styles.dead : '',
    onClick ? styles.tap : '',
  ].join(' ');
  return (
    <div
      class={cls}
      style={{ '--depth': String(depth) } as Record<string, string>}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <span class={styles.rowName}>{name}</span>
      <span class={styles.bar}>
        <span class={styles.fill} style={{ width: `${pct}%` }} />
      </span>
      <span class={styles.val}>
        {offline ? 'offline' : value === null ? '—' : fmt(value, view)}
      </span>
    </div>
  );
}
