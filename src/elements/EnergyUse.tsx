import { useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity } from '../lib/ha/entities';
import { GraphPopup } from './GraphPopup';
import { GRAPH_WINDOWS } from './GraphCard';
import { EnergyGraph } from './EnergyGraph';
import { Modal } from '../components/Modal';
import { TrafficFlow } from './TrafficFlow';
import type { FlowApp, FlowLevels, TrafficGroup } from './trafficGroups';
import {
  REST,
  last24Hours,
  shownParent,
  useLast24h,
  useMeters,
  type EnergyNode,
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

type Node = EnergyNode;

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

/* two bands running apart, like the flow */
const mdiFlow =
  'M3 4H8C14 4 12 9.5 21 9.5V13C10 13 12 7.5 8 7.5H3V4M3 11H8C12 11 13 16.5 21 16.5V20C11 20 12 14.5 8 14.5H3V11Z';

/* MDI "table" */
const mdiTable =
  'M5 4H19A2 2 0 0 1 21 6V18A2 2 0 0 1 19 20H5A2 2 0 0 1 3 18V6A2 2 0 0 1 5 4M5 8V12H11V8H5M13 8V12H19V8H13M5 14V18H11V14H5M13 14V18H19V14H13Z';

/* MDI "chart-areaspline" */
const mdiGraph =
  'M17.45,15.18L22,7.31V19L22,21H2V3H4V15.54L9.5,6L16,9.78L20.24,2.45L21.97,3.45L16.74,12.5L10.23,8.75L4.31,19H6.57L10.96,11.44L17.45,15.18Z';

type Body = 'flow' | 'table' | 'graph';
const BODIES: { id: Body; label: string; icon: string }[] = [
  { id: 'flow', label: 'Show as a flow', icon: mdiFlow },
  { id: 'table', label: 'Show as a table', icon: mdiTable },
  { id: 'graph', label: 'Show as a graph over time', icon: mdiGraph },
];

/** the numbers come in over a moment; after that the order stays as it is */
const SETTLE_MS = 1500;

/** under this many hours with readings, a meter only saw part of the 24 */
const WHOLE_DAY = 22;

/**
 * What a device uses as far as the drawing goes: its own reading, or what the
 * devices under it add up to while it has none (offline, or not measured yet).
 */
function drawn(n: Node): number {
  return n.value ?? n.children.reduce((s, c) => s + drawn(c), 0);
}

/**
 * The tree as the traffic tile's flow diagram: total → top-level device →
 * what is plugged into it (plus its unmetered "Other"). A device with nothing
 * under it flows straight through to itself. A plugged-in device with devices
 * of its own becomes a level that opens with a tap.
 */
function flowOf(
  tree: Node[],
  minOther: number,
  /** the meters in a fixed order: ids must not change when values do, or the
   *  open level and the picked item would jump to another device */
  order: Map<string, number>,
): {
  apps: FlowApp[];
  groups: TrafficGroup[];
  appGroups: Record<string, string>;
  levels: FlowLevels;
  /** flow item id or level key → the sensor its History button opens */
  targets: Map<number | string, string>;
} {
  const targets = new Map<number | string, string>();
  const groups: TrafficGroup[] = [];
  const apps: FlowApp[] = [];
  const appGroups: Record<string, string> = {};
  const levels: FlowLevels = {};
  const idOf = (n: Node) => (order.get(n.meter.key) ?? 0) + 1;
  const gidOf = (n: Node) => `m${idOf(n)}`;
  const item = (n: Node): FlowApp => {
    const target = n.meter.power ?? n.meter.today;
    if (target) targets.set(idOf(n), target).set(gidOf(n), target);
    return { id: idOf(n), label: n.meter.name, down: drawn(n), up: 0 };
  };
  /** the devices under `n` and its unmetered rest */
  const under = (n: Node, color: number): FlowApp[] => {
    const out: FlowApp[] = [];
    for (const c of n.children) {
      // listed even at 0: "Devices using nothing" already took them out if so set
      const a: FlowApp = { ...item(c), keep: true };
      if (c.children.length) {
        a.opens = gidOf(c);
        levels[a.opens] = {
          group: { id: a.opens, name: c.meter.name, color },
          apps: under(c, color),
          up: gidOf(n),
        };
      }
      out.push(a);
    }
    const rest = drawn(n) - n.children.reduce((s, c) => s + drawn(c), 0);
    if (rest >= minOther) out.push({ id: -idOf(n), label: 'Other (not metered)', down: rest, up: 0 });
    return out;
  };
  tree.forEach((r, i) => {
    const self = item(r);
    if (!(self.down > 0) && !r.children.some((c) => drawn(c) > 0)) return;
    const gid = gidOf(r);
    groups.push({ id: gid, name: r.meter.name, color: i % 8 });
    for (const a of r.children.length ? under(r, i % 8) : [self]) {
      apps.push(a);
      appGroups[String(a.id)] = gid;
    }
  });
  return { apps, groups, appGroups, levels, targets };
}

function fmt(v: number, view: View): string {
  if (v === 0) return view === 'now' ? '0 W' : '0 kWh';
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

/** more than this below zero is no noise: the clamp faces the wrong way */
const BACKWARDS = -50;

/** the watts of a sensor that reads clearly below zero, else null */
function backwards(p: Ent): number | null {
  const v = num(p?.state);
  if (v === null) return null;
  const w = p?.attributes.unit_of_measurement === 'kW' ? v * 1000 : v;
  return w < BACKWARDS ? w : null;
}

/** reads one meter's number; never below zero (a meter with nothing on it can
 *  read a few watts under); subscribes the tile to that sensor */
function useValue(m: Meter, view: View, day: Map<string, number>): number | null {
  const p = useEntity(m.power ?? '').value;
  const t = useEntity(m.today ?? '').value;
  if (view === 'now') {
    if (offlineOf(p, t)) return null;
    if (!m.power || !p) return null;
    const v = num(p.state);
    if (v === null) return null;
    return Math.max(p.attributes.unit_of_measurement === 'kW' ? v * 1000 : v, 0);
  }
  // last 24 hours: the energy counter's rise when there is one, else the
  // power sensor's history added up. A device that is offline now still used
  // what it used before that
  if (m.today) {
    const v = day.get(m.today);
    // offline all day: no reading at all, so a parent counts its devices instead
    return v === undefined || !t || (!v && offlineOf(p, t)) ? null : kwh(String(v), t.attributes.unit_of_measurement);
  }
  if (!m.power || !p) return null;
  const v = day.get(m.power);
  if (v === undefined || (!v && offlineOf(p, t))) return null;
  return Math.max(p.attributes.unit_of_measurement === 'kW' ? v * 1000 : v, 0);
}

export default function EnergyUse({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as EnergyUseOptions;
  // Now / 24 h is picked per screen (no settings write, so no PIN); the card
  // settings set the view a screen opens on
  const [viewPick, setView] = useState<View | null>(null);
  const tile = useTile();
  const { meters, error } = useMeters();
  const [graph, setGraph] = useState<string | null>(null);
  const [flowOpen, setFlowOpen] = useState(false);
  // what the tile body shows: the flow (default) or the table. The button in
  // the header switches it on this screen only; the card settings set the default
  const [bodyPick, setBodyPick] = useState<Body | null>(null);
  const small = tile === 's' || tile === 'm';
  const shows: Body = bodyPick ?? (small ? 'table' : (o.body ?? 'flow'));
  // the graph is about watts: its numbers next to it are the live ones
  const view: View = shows === 'graph' ? 'now' : (viewPick ?? (o.view === 'now' ? 'now' : 'today'));
  const [hoursPick, setHours] = useState<number | null>(null);
  const hours = hoursPick ?? (GRAPH_WINDOWS.some((w) => w.hours === o.graphHours) ? o.graphHours! : 24);

  // the order the devices got when this view opened: from then on only the
  // numbers change. Now / 24 h and the card settings sort again
  const orderKey = JSON.stringify([
    view, o.parents, o.hidden, o.totalFrom, o.restKey, o.hideIdle, o.showOther,
  ]);
  const order = useRef({ key: '', since: 0, rank: new Map<string, number>() });
  if (order.current.key !== orderKey) order.current = { key: orderKey, since: 0, rank: new Map() };

  const hidden = new Set(o.hidden ?? []);
  // the meters on the incoming cables. One of them missing: no total from them
  const mainKeys = [...new Set(o.totalFrom ?? [])];
  const mains = mainKeys.flatMap((k) => meters?.find((m) => m.key === k) ?? []);
  const metered = mains.length > 0 && mains.length === mainKeys.length;
  const shown = (meters ?? []).filter((m) => !hidden.has(m.key) && !mainKeys.includes(m.key));
  const read = [...shown, ...mains];
  const day = useLast24h(
    read.filter((m) => m.today).map((m) => m.today as string),
    read.filter((m) => !m.today && m.power).map((m) => m.power as string),
    view === 'today',
  );

  // one value per meter, in a stable hook order (meters only change on a re-read)
  const values = new Map<string, number | null>();
  const offline = new Set<string>();
  const negative: string[] = [];
  for (const m of read) {
    values.set(m.key, useValue(m, view, day));
    if (offlineOf(useEntity(m.power ?? '').value, useEntity(m.today ?? '').value))
      offline.add(m.key);
    const w = backwards(useEntity(m.power ?? '').value);
    if (w !== null) negative.push(`${m.name} (${Math.round(w)} W)`);
  }

  const title = o.title?.trim() || 'Energy use';

  const windows = (
    <div class={el.seg} role="group" aria-label="Time">
      {GRAPH_WINDOWS.map((w) => (
        <button
          key={w.hours}
          class={`${el.segBtn}${hours === w.hours ? ` ${el.segOn}` : ''}`}
          aria-pressed={hours === w.hours}
          onClick={(e) => {
            e.stopPropagation();
            setHours(w.hours);
          }}
        >
          {w.label}
        </button>
      ))}
    </div>
  );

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
            title={shows === 'graph' ? 'Open the graph full size' : 'Open the flow full size'}
          >
            {fmt(total, view)}
          </button>
        )}
        {total != null && (
          <div class={el.seg} role="group" aria-label="Show as">
            {BODIES.map((b) => (
              <button
                key={b.id}
                class={`${el.segBtn} ${styles.bodyBtn}${shows === b.id ? ` ${el.segOn}` : ''}`}
                disabled={editing}
                aria-label={b.label}
                aria-pressed={shows === b.id}
                title={b.label}
                onClick={(e) => {
                  e.stopPropagation();
                  setBodyPick(b.id);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={b.icon} />
                </svg>
              </button>
            ))}
          </div>
        )}
        {shows === 'graph' ? (
          windows
        ) : (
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
        )}
      </div>
      {body}
    </div>
  );

  if (error && !meters) return shell(<p class={styles.note}>Can't read Home Assistant: {error}</p>);
  if (!meters) return shell(<p class={styles.note}>Loading…</p>);
  if (read.length === 0)
    return shell(<p class={styles.note}>No devices with power or energy sensors.</p>);

  // build the tree
  const keys = new Set(shown.map((m) => m.key));
  const nodes = new Map<string, Node>();
  for (const m of shown)
    nodes.set(m.key, { meter: m, value: values.get(m.key) ?? null, children: [] });
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const p = metered && n.meter.key === o.restKey ? null : shownParent(n.meter.key, o.parents ?? {}, keys);
    if (p) nodes.get(p)!.children.push(n);
    else roots.push(n);
  }
  // a meter added today only saw part of the 24 hours: it used at least what
  // the devices under it did, and that is no reason to warn
  const partly: string[] = [];
  const settle = (n: Node) => {
    n.children.forEach(settle);
    const id = n.meter.today ?? n.meter.power;
    if (view !== 'today' || n.value === null || !n.children.length || !id) return;
    const read = last24Hours.get(id) ?? 24;
    const kids = n.children.reduce((s, c) => s + drawn(c), 0);
    if (read >= WHOLE_DAY || kids <= n.value) return;
    n.value = kids;
    partly.push(`${n.meter.name} (${Math.max(Math.round(read), 1)} h)`);
  };
  const restKey = metered ? (o.restKey && nodes.has(o.restKey) ? o.restKey : REST) : undefined;
  roots.filter((n) => n.meter.key !== restKey).forEach(settle);

  // the main meters are the total; what the other devices don't explain of it
  // is the rest
  const sumOf = (list: Node[]) => list.reduce((s, n) => s + drawn(n), 0);
  const mainVals = mains.map((m) => values.get(m.key) ?? null);
  let whole = metered && !mainVals.includes(null) ? mainVals.reduce<number>((s, v) => s + (v ?? 0), 0) : null;
  // fitted today: they can't speak for the whole 24 hours yet
  let mainHours: number | null = null;
  if (whole !== null && view === 'today') {
    const h = Math.min(...mains.map((m) => last24Hours.get(m.today ?? m.power ?? '') ?? 24));
    if (h < WHOLE_DAY && whole < sumOf(roots)) {
      whole = null;
      mainHours = Math.max(Math.round(h), 1);
    }
  }
  const restNode = roots.find((n) => n.meter.key === restKey);
  if (whole !== null) {
    const rest = Math.max(whole - sumOf(roots.filter((n) => n !== restNode)), 0);
    if (restNode) restNode.value = rest;
    else
      roots.push({
        meter: { key: REST, name: 'Unmeasured', area: null, power: null, today: null },
        value: rest,
        children: [],
      });
  } else if (restNode) settle(restNode);

  const { rank } = order.current;
  const fixed = order.current.since > 0 && Date.now() - order.current.since >= SETTLE_MS;
  const byValue = (a: Node, b: Node) =>
    (fixed ? (rank.get(a.meter.key) ?? Infinity) - (rank.get(b.meter.key) ?? Infinity) || 0 : 0) ||
    (b.value ?? (drawn(b) || -1)) - (a.value ?? (drawn(a) || -1)) || a.meter.name.localeCompare(b.meter.name);
  const prune = (list: Node[]): Node[] =>
    list
      .map((n) => ({ ...n, children: prune(n.children) }))
      .filter((n) => !o.hideIdle || n.children.length > 0 || (n.value ?? 0) > 0 || (fixed && rank.has(n.meter.key)))
      .sort(byValue);
  const tree = prune(roots);

  const total = whole ?? sumOf(roots);
  if (total > 0 && !order.current.since) order.current.since = Date.now();
  if (!fixed) rank.clear();
  const keep = (list: Node[]) => {
    for (const n of list) {
      if (!rank.has(n.meter.key)) rank.set(n.meter.key, rank.size);
      keep(n.children);
    }
  };
  keep(tree);
  const scale = Math.max(...tree.map(drawn), ...mainVals.map((v) => v ?? 0), 0) || 1;
  const showOther = o.showOther !== false;
  const minOther = view === 'now' ? 1 : 0.01;

  const rows: ComponentChildren[] = [];
  /** parents whose children use more than they measure (shown under the flow too) */
  const overdrawn: string[] = [];
  const walk = (list: Node[], depth: number) => {
    for (const n of list) {
      const target = n.meter.power ?? n.meter.today;
      rows.push(
        <Row
          key={n.meter.key}
          name={n.meter.name}
          value={n.children.length ? drawn(n) : n.value}
          offline={offline.has(n.meter.key)}
          view={view}
          depth={depth}
          scale={scale}
          onClick={!editing && target ? () => setGraph(target) : undefined}
        />,
      );
      walk(n.children, depth + 1);
      if (n.children.length && n.value !== null) {
        const rest = n.value - n.children.reduce((s, c) => s + drawn(c), 0);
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
  mains.forEach((m, i) => {
    const target = m.power ?? m.today;
    rows.push(
      <Row
        key={m.key}
        name={m.name}
        value={mainVals[i]}
        offline={offline.has(m.key)}
        view={view}
        depth={0}
        scale={scale}
        main={i === mains.length - 1 ? 'last' : 'more'}
        onClick={!editing && target ? () => setGraph(target) : undefined}
      />,
    );
  });
  walk(tree, 0);

  const flow = flowOf(tree, minOther, new Map([...meters.map((m) => m.key), REST].map((k, i) => [k, i])));
  const history = (id: number | string) => {
    const target = flow.targets.get(id);
    return target && !editing ? (
      <button class={styles.histBtn} onClick={() => setGraph(target)}>
        History
      </button>
    ) : null;
  };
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
    actions: (a: FlowApp) => history(a.id),
    groupActions: history,
    levels: flow.levels,
    total: whole ?? undefined,
    hold: { key: orderKey, fixed },
    parts: mains.map((m, i) => {
      const target = m.power ?? m.today;
      return {
        key: m.key,
        label: m.name,
        value: mainVals[i],
        onClick: target && !editing ? () => setGraph(target) : undefined,
      };
    }),
  };

  const negativeNote = negative.length > 0 && (
    <p class={styles.warn} style={{ '--depth': '0' } as Record<string, string>}>
      Reads below zero, so it counts as nothing here: {negative.join(', ')}. A clamp that faces the
      wrong way does that.
    </p>
  );
  const mainsNote = mains.length < mainKeys.length ? (
    <p class={styles.partly}>
      A meter the total comes from isn't in Home Assistant, so this total is the devices added up.
    </p>
  ) : mainHours !== null ? (
    <p class={styles.partly}>
      {mains.map((m) => m.name).join(' and ')} measured only {mainHours} h of the last 24, so until then this
      total is the devices added up.
    </p>
  ) : null;
  const partlyNote = partly.length > 0 && (
    <p class={styles.partly}>
      Measured for only part of the last 24 hours, so shown as what the devices under it used:{' '}
      {partly.join(', ')}.
    </p>
  );

  return (
    <>
      {shell(
        shows === 'graph' ? (
          <div class={styles.flowBody} style={editing ? { pointerEvents: 'none' } : undefined}>
            <EnergyGraph tree={roots} hours={hours} mains={metered ? mains : undefined} restKey={restKey} />
            {negativeNote}
          </div>
        ) : shows === 'flow' ? (
          <div class={styles.flowBody} style={editing ? { pointerEvents: 'none' } : undefined}>
            <TrafficFlow {...flowProps} inline onClose={() => {}} />
            {overdrawn.length > 0 && (
              <p class={styles.warn} style={{ '--depth': '0' } as Record<string, string>}>
                The devices under {overdrawn.join(', ')} use more than {overdrawn.length > 1 ? 'they measure' : 'it measures'}.
                Check what they're plugged into (card settings).
              </p>
            )}
            {mainsNote}
            {partlyNote}
            {negativeNote}
          </div>
        ) : (
          <div class={styles.list}>
            {rows}
            {mainsNote}
            {partlyNote}
            {negativeNote}
          </div>
        ),
        total,
      )}
      {graph && <GraphPopup entityId={graph} onClose={() => setGraph(null)} />}
      {flowOpen && shows !== 'graph' && <TrafficFlow {...flowProps} onClose={() => setFlowOpen(false)} />}
      {flowOpen && shows === 'graph' && (
        <Modal onClose={() => setFlowOpen(false)} maxWidth={1100} label={`${title}: graph`}>
          <div class={styles.big}>
            <div class={styles.head}>
              <h2>{title}</h2>
              {windows}
              <button class={el.closeBtn} onClick={() => setFlowOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <EnergyGraph tree={roots} hours={hours} mains={metered ? mains : undefined} restKey={restKey} full />
          </div>
        </Modal>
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
  /** a meter the total comes from; a line under the last one */
  main?: 'more' | 'last';
  /** no reading because it is off the network: shown as 0 */
  offline?: boolean;
  onClick?: () => void;
}) {
  const { name, value, view, depth, scale, other, main, offline, onClick } = props;
  const pct = value !== null ? Math.min(Math.max((value / scale) * 100, 0), 100) : 0;
  const cls = [
    styles.row,
    depth > 0 ? styles.child : '',
    other ? styles.other : '',
    main ? styles.main : '',
    main === 'last' ? styles.mainLast : '',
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
        {value === null && !offline ? '—' : fmt(value ?? 0, view)}
      </span>
    </div>
  );
}
