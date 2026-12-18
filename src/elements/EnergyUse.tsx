import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity } from '../lib/ha/entities';
import { GraphPopup } from './GraphPopup';
import { TrafficFlow } from './TrafficFlow';
import type { FlowApp, TrafficGroup } from './trafficGroups';
import {
  shownParent,
  useLast24h,
  useMeters,
  type EnergyUseOptions,
  type Meter,
} from './energyMeters';
import styles from './energyUse.module.css';
import el from './elements.module.css';
import { TitleIcon } from './TitleIcon';

/**
 * "Energy use": what every metered device in Home Assistant draws now (W) or
 * used over the last 24 hours (kWh), as a tree. Devices plugged into another metered device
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

/* MDI "table" */
const mdiTable =
  'M5 4H19A2 2 0 0 1 21 6V18A2 2 0 0 1 19 20H5A2 2 0 0 1 3 18V6A2 2 0 0 1 5 4M5 8V12H11V8H5M13 8V12H19V8H13M5 14V18H11V14H5M13 14V18H19V14H13Z';

/**
 * The tree as the traffic tile's flow diagram: total → top-level device →
 * what is plugged into it (plus its unmetered "Other"). A device with nothing
 * under it flows straight through to itself.
 */
function flowOf(
  tree: Node[],
  minOther: number,
  view: View,
): {
  apps: FlowApp[];
  groups: TrafficGroup[];
  appGroups: Record<string, string>;
  /** flow item id → the sensor its History button opens */
  targets: Map<number, string>;
} {
  const apps: FlowApp[] = [];
  const targets = new Map<number, string>();
  const groups: TrafficGroup[] = [];
  const appGroups: Record<string, string> = {};
  const add = (label: string, v: number, gid: string, m?: Meter) => {
    if (!(v > 0)) return;
    const id = apps.length + 1;
    apps.push({ id, label, down: v, up: 0 });
    appGroups[String(id)] = gid;
    const target = m && (view === 'today' && m.today ? m.today : m.power);
    if (target) targets.set(id, target);
  };
  tree.forEach((r, i) => {
    if (!(r.value && r.value > 0) && !r.children.some((c) => (c.value ?? 0) > 0)) return;
    const gid = `m${i}`;
    groups.push({ id: gid, name: r.meter.name, color: i % 8 });
    if (!r.children.length) {
      add(r.meter.name, r.value ?? 0, gid, r.meter);
      return;
    }
    let used = 0;
    for (const c of r.children) {
      add(c.meter.name, c.value ?? 0, gid, c.meter);
      used += c.value ?? 0;
    }
    const rest = (r.value ?? 0) - used;
    if (rest >= minOther) add('Other (not metered)', rest, gid);
  });
  return { apps, groups, appGroups, targets };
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
function useValue(m: Meter, view: View, day: Map<string, number>): number | null {
  const p = useEntity(m.power ?? '').value;
  const t = useEntity(m.today ?? '').value;
  if (offlineOf(p, t)) return null;
  if (view === 'now') {
    if (!m.power || !p) return null;
    const v = num(p.state);
    if (v === null) return null;
    return p.attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
  }
  // last 24 hours: the energy counter's rise when there is one, else the
  // power sensor's history added up
  if (m.today) {
    const v = day.get(m.today);
    return v === undefined || !t ? null : kwh(String(v), t.attributes.unit_of_measurement);
  }
  if (!m.power || !p) return null;
  const v = day.get(m.power);
  if (v === undefined) return null;
  return p.attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
}

export default function EnergyUse({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as EnergyUseOptions;
  // Now / 24 h is picked per screen (no settings write, so no PIN); the card
  // settings set the view a screen opens on
  const [viewPick, setView] = useState<View | null>(null);
  const view: View = viewPick ?? (o.view === 'today' ? 'today' : 'now');
  const tile = useTile();
  const { meters, error } = useMeters();
  const [graph, setGraph] = useState<string | null>(null);
  const [flowOpen, setFlowOpen] = useState(false);
  // what the tile body shows: the flow (default) or the table. The button in
  // the header switches it on this screen only; the card settings set the default
  const [bodyPick, setBodyPick] = useState<'flow' | 'table' | null>(null);
  const small = tile === 's' || tile === 'm';
  const shows = bodyPick ?? (o.body === 'table' || small ? 'table' : 'flow');

  const hidden = new Set(o.hidden ?? []);
  const shown = (meters ?? []).filter((m) => !hidden.has(m.key));
  const day = useLast24h(
    shown.filter((m) => m.today).map((m) => m.today as string),
    shown.filter((m) => !m.today && m.power).map((m) => m.power as string),
    view === 'today',
  );

  // one value per meter, in a stable hook order (meters only change on a re-read)
  const values = new Map<string, number | null>();
  const offline = new Set<string>();
  for (const m of shown) {
    values.set(m.key, useValue(m, view, day));
    if (offlineOf(useEntity(m.power ?? '').value, useEntity(m.today ?? '').value))
      offline.add(m.key);
  }

  const title = o.title?.trim() || 'Energy use';

  const shell = (body: ComponentChildren, total?: number | null) => (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={styles.head}>
        <span class={el.titleRow}>
          <TitleIcon name="bolt" />
          <span class={`${el.name} card-title`} data-fit-ignore>
            {title}
          </span>
        </span>
        {total != null && (
          <button
            class={styles.total}
            disabled={editing}
            onClick={(e) => {
              e.stopPropagation();
              setFlowOpen(true);
            }}
            title="Open the flow full size"
          >
            {fmt(total, view)}
          </button>
        )}
        {total != null && (
          <button
            class={styles.flowBtn}
            disabled={editing}
            aria-label={shows === 'flow' ? 'Show as a table' : 'Show as a flow'}
            title={shows === 'flow' ? 'Show as a table' : 'Show as a flow'}
            onClick={(e) => {
              e.stopPropagation();
              setBodyPick(shows === 'flow' ? 'table' : 'flow');
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={shows === 'flow' ? mdiTable : mdiFlow} />
            </svg>
          </button>
        )}
        <div class={el.seg} role="group" aria-label="Show">
          {(['now', 'today'] as View[]).map((v) => (
            <button
              key={v}
              class={`${el.segBtn}${view === v ? ` ${el.segOn}` : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                setView(v);
              }}
            >
              {v === 'now' ? 'Now' : '24 h'}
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
  /** parents whose children use more than they measure (shown under the flow too) */
  const overdrawn: string[] = [];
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
        if (-rest > Math.max(n.value * 0.1, minOther * 3)) {
          overdrawn.push(n.meter.name);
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
        } else if (showOther && rest >= minOther)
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

  const flow = flowOf(tree, minOther, view);
  const flowProps = {
    device: title,
    windowLabel: '',
    subtitle: view === 'now' ? 'using power right now' : 'used over the last 24 hours',
    apps: flow.apps,
    options: { groups: flow.groups, appGroups: flow.appGroups },
    look: o.flowStyle,
    fmt: view === 'now' ? fmtNow : fmtToday,
    noun: 'devices',
    emptyText: view === 'now' ? 'Nothing is using power right now.' : 'Nothing used in the last 24 hours.',
    detail: (a: FlowApp) => (view === 'now' ? fmtNow(a.down) : fmtToday(a.down)),
    actions: (a: FlowApp) => {
      const target = flow.targets.get(a.id);
      return target && !editing ? (
        <button class={styles.histBtn} onClick={() => setGraph(target)}>
          History
        </button>
      ) : null;
    },
  };

  return (
    <>
      {shell(
        shows === 'flow' ? (
          <div class={styles.flowBody} style={editing ? { pointerEvents: 'none' } : undefined}>
            <TrafficFlow {...flowProps} inline onClose={() => {}} />
            {overdrawn.length > 0 && (
              <p class={styles.warn} style={{ '--depth': '0' } as Record<string, string>}>
                The devices under {overdrawn.join(', ')} use more than {overdrawn.length > 1 ? 'they measure' : 'it measures'}.
                Check what they're plugged into (card settings).
              </p>
            )}
          </div>
        ) : (
          <div class={styles.list}>{rows}</div>
        ),
        total,
      )}
      {graph && <GraphPopup entityId={graph} onClose={() => setGraph(null)} />}
      {flowOpen && <TrafficFlow {...flowProps} onClose={() => setFlowOpen(false)} />}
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
