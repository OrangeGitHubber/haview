/**
 * App groups for the traffic flow diagram: device → group → app.
 *
 * Every app lands in exactly one group: the group picked by hand
 * (`appGroups`), else the built-in group for that app, else the one for its
 * UniFi category, else "Web & encrypted". A group that was deleted hands its
 * apps to that last one too, so nothing ever drops out of the total.
 */
import { UNIDENTIFIED_APP } from './trafficApi';

export interface TrafficGroup {
  id: string;
  name: string;
  /** index into GROUP_COLORS */
  color: number;
}

/** 0–7: hues that stay apart for colour-blind readers; 8: neutral */
export const GROUP_COLORS = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
  '#8b8f96',
];
export const GROUP_COLOR_NAMES = ['Blue', 'Orange', 'Teal', 'Yellow', 'Pink', 'Green', 'Purple', 'Red', 'Grey'];

/** catch-all: always exists, can be renamed but not deleted */
export const REST_GROUP = 'web';

export const DEFAULT_GROUPS: TrafficGroup[] = [
  { id: 'social', name: 'Social', color: 4 },
  { id: 'video', name: 'Video & music', color: 7 },
  { id: 'games', name: 'Games', color: 6 },
  { id: 'calls', name: 'Calls & messages', color: 5 },
  { id: 'apple', name: 'Apple services', color: 2 },
  { id: 'gms', name: 'Google & Microsoft', color: 0 },
  { id: 'work', name: 'Work & tools', color: 3 },
  { id: 'files', name: 'Downloads & VPN', color: 1 },
  { id: REST_GROUP, name: 'Web & encrypted', color: 8 },
  { id: 'unknown', name: 'Unidentified', color: 8 },
];

const id = (cat: number, app: number) => cat * 65536 + app;

const APP_GROUP = new Map<number, string>();
const put = (group: string, ids: number[]) => ids.forEach((i) => APP_GROUP.set(i, group));
put('social', [id(0, 107)]); // Snapchat sits under "messaging" in UniFi
put('calls', [id(17, 62), id(20, 172)]); // Zoom, STUN (call set-up)
// iCloud, App Store, Apple.com, Apple Store, GameCenter
put('apple', [id(3, 150), id(4, 10), id(13, 84), id(13, 160), id(8, 155)]);
// Google: user/static content, APIs, search, Drive, Docs, Play, Translate, Authenticator
put('gms', [id(20, 189), id(20, 195), id(20, 186), id(13, 15), id(3, 15), id(13, 163), id(13, 134), id(13, 10), id(17, 294)]);
// Microsoft: Windows Update, .com, Live, Store, Bing, OneDrive, Edge
put('gms', [id(14, 9), id(13, 69), id(13, 120), id(13, 136), id(13, 250), id(3, 21), id(13, 128)]);
// GitHub, Teams, Slack, Zoho
put('work', [id(3, 41), id(6, 37), id(0, 39), id(13, 237)]);
put('unknown', [UNIDENTIFIED_APP]);

/** UniFi category → group */
const CAT_GROUP: Record<number, string> = {
  0: 'calls',
  1: 'files',
  3: 'files',
  4: 'video',
  5: 'work',
  6: 'calls',
  7: 'work',
  8: 'games',
  11: 'files',
  17: 'work',
  24: 'social',
  28: 'work',
  255: 'unknown',
};

export interface GroupOptions {
  groups?: TrafficGroup[];
  /** app id → group id, only for apps moved by hand */
  appGroups?: Record<string, string>;
}

export function groupsOf(o: GroupOptions): TrafficGroup[] {
  const list = Array.isArray(o.groups) && o.groups.length > 0 ? o.groups : DEFAULT_GROUPS;
  return list.some((g) => g.id === REST_GROUP)
    ? list
    : [...list, DEFAULT_GROUPS.find((g) => g.id === REST_GROUP) as TrafficGroup];
}

export function groupIdOf(appId: number, o: GroupOptions, groups = groupsOf(o)): string {
  const has = (g: string | undefined): g is string => !!g && groups.some((x) => x.id === g);
  const picked = o.appGroups?.[String(appId)];
  if (has(picked)) return picked;
  const auto = APP_GROUP.get(appId) ?? CAT_GROUP[Math.floor(appId / 65536)];
  return has(auto) ? auto : REST_GROUP;
}

export function groupColor(g: TrafficGroup): string {
  return GROUP_COLORS[g.color] ?? GROUP_COLORS[8];
}

/* ---------- the diagram's shape (pure, so it can be tested on its own) ---------- */

export interface FlowApp {
  id: number;
  label: string;
  down: number;
  up: number;
  /** always gets its own row while there is room, also when it used nothing */
  keep?: boolean;
  /** it is a level of its own: a tap opens that one (a key of FlowLevels) */
  opens?: string;
}

/** levels below the groups (energy: what is plugged into a plugged-in device) */
export type FlowLevels = Record<
  string,
  {
    group: TrafficGroup;
    apps: FlowApp[];
    /** the group or level that Back goes to */
    up: string;
  }
>;

export interface FlowNode {
  /** app id, or `more:<group id>` for the small ones taken together */
  key: string;
  app?: FlowApp;
  label: string;
  value: number;
  count: number;
  group: string;
  /** the ones taken together, for `more:` */
  ids?: number[];
  /** height of its row, px */
  slot?: number;
  /** centre and thickness of the bar, px */
  y: number;
  h: number;
}

export interface FlowGroup {
  group: TrafficGroup;
  value: number;
  nodes: FlowNode[];
  y: number;
  h: number;
}

export interface FlowLayout {
  total: number;
  height: number;
  groups: FlowGroup[];
  rootY: number;
  rootH: number;
}

/** px per byte so that the bars, each in a slot of at least `slot` px, fill `room` */
function fitScale(values: number[], room: number, slot: number): number {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0) return 0;
  let lo = 0;
  let hi = room / sum;
  for (let i = 0; i < 40; i++) {
    const k = (lo + hi) / 2;
    const used = values.reduce((a, v) => a + Math.max(slot, v * k), 0);
    if (used > room) hi = k;
    else lo = k;
  }
  return lo;
}

/**
 * Lay out `apps` in `height` px. Rows never get lower than `slot` px (a label
 * has to fit), so the smallest apps are taken together per group, and the
 * diagram grows past `height` when even that is not enough.
 */
export function layoutFlow(
  apps: FlowApp[],
  o: GroupOptions,
  {
    height,
    slot,
    gap,
    focus,
    noun = 'apps',
  }: { height: number; slot: number; gap: number; focus?: string | null; noun?: string },
): FlowLayout {
  const groups = groupsOf(o);
  const byGroup = new Map<string, FlowApp[]>();
  for (const a of apps) {
    if (a.down <= 0 && !a.keep) continue;
    const g = groupIdOf(a.id, o, groups);
    if (focus && g !== focus) continue;
    const list = byGroup.get(g);
    if (list) list.push(a);
    else byGroup.set(g, [a]);
  }
  const used = groups
    .filter((g) => byGroup.has(g.id))
    .map((group) => {
      const list = (byGroup.get(group.id) as FlowApp[]).sort((a, b) => b.down - a.down);
      return { group, list, value: list.reduce((s, a) => s + a.down, 0) };
    })
    // biggest on top; the two "can't tell" groups always at the bottom
    .sort((a, b) => {
      const tail = (g: TrafficGroup) => (g.id === 'unknown' ? 2 : g.id === REST_GROUP ? 1 : 0);
      return tail(a.group) - tail(b.group) || b.value - a.value;
    });
  const total = used.reduce((s, g) => s + g.value, 0);

  // which apps get their own row: the biggest ones, after one row per group
  const budget = Math.max(used.length, Math.floor((height + gap) / (slot + gap)));
  let left = Math.max(0, budget - used.length);
  const ownIn = new Map(used.map((g) => [g.group.id, 0]));
  const groupOfApp = new Map(used.flatMap((g) => g.list.map((a) => [a.id, g] as const)));
  const own = new Set<number>();
  for (const a of used.flatMap((g) => g.list).sort((x, y) => y.down - x.down)) {
    if (left <= 0) break;
    if (!focus && !a.keep && a.down < total * 0.004) continue;
    const g = groupOfApp.get(a.id) as (typeof used)[number];
    const n = ownIn.get(g.group.id) as number;
    // the last one of a group gets the group's own row, so it costs nothing
    if (n >= g.list.length - 1) continue;
    ownIn.set(g.group.id, n + 1);
    own.add(a.id);
    left--;
  }

  const out: FlowGroup[] = used.map(({ group, list, value }) => {
    const big = list.filter((a) => own.has(a.id));
    let rest = list.filter((a) => !own.has(a.id));
    if (rest.length === 1) {
      big.push(rest[0]);
      rest = [];
    }
    const nodes: FlowNode[] = big.map((a) => ({
      key: String(a.id),
      app: a,
      label: a.label,
      value: a.down,
      count: 1,
      group: group.id,
      y: 0,
      h: 0,
    }));
    if (rest.length > 0) {
      nodes.push({
        key: `more:${group.id}`,
        label: big.length ? `${rest.length} more` : `${rest.length} small ${noun}`,
        value: rest.reduce((s, a) => s + a.down, 0),
        count: rest.length,
        ids: rest.map((a) => a.id),
        group: group.id,
        y: 0,
        h: 0,
      });
    }
    return { group, value, nodes, y: 0, h: 0 };
  });

  const flat = out.flatMap((g) => g.nodes);
  // a bit of extra air between groups, so the bundles read as bundles
  const air = out.length > 1 ? gap * 1.5 : 0;
  const gaps = gap * Math.max(0, flat.length - 1) + air * Math.max(0, out.length - 1);
  const room = Math.max(height - gaps, flat.length * slot);
  const full = room + gaps;
  const k = fitScale(flat.map((n) => n.value), room, slot);

  let y = 0;
  let spent = 0;
  out.forEach((g, gi) => {
    if (gi > 0) y += air;
    for (const n of g.nodes) {
      n.h = Math.max(2, n.value * k);
      const s = Math.max(slot, n.value * k);
      n.slot = s;
      n.y = y + s / 2;
      y += s + gap;
      spent = y - gap;
    }
    g.h = g.nodes.reduce((s, n) => s + n.h, 0);
  });
  // few rows: centre them
  const shift = Math.max(0, (full - spent) / 2);
  for (const n of flat) n.y += shift;

  // groups: next to their own apps, pushed apart where they would touch
  const gSlot = (g: FlowGroup) => Math.max(g.h, slot * 1.15);
  for (const g of out) g.y = (g.nodes[0].y + g.nodes[g.nodes.length - 1].y) / 2;
  for (let i = 1; i < out.length; i++) {
    const min = out[i - 1].y + gSlot(out[i - 1]) / 2 + gSlot(out[i]) / 2 + gap;
    if (out[i].y < min) out[i].y = min;
  }
  let floor = full;
  for (let i = out.length - 1; i >= 0; i--) {
    const max = floor - gSlot(out[i]) / 2;
    if (out[i].y > max) out[i].y = max;
    floor = out[i].y - gSlot(out[i]) / 2 - gap;
  }

  const rootH = out.reduce((s, g) => s + g.h, 0);
  return { total, height: full, groups: out, rootY: full / 2, rootH };
}

/**
 * The same diagram with new numbers: every row stays where it is, only the
 * values and the thickness of the bars change. The scale follows the numbers,
 * so the thickest bar fills its row and none grows into the next one.
 */
export function withValues(flow: FlowLayout, apps: FlowApp[]): FlowLayout {
  const live = new Map(apps.map((a) => [a.id, a]));
  const down = (id: number) => live.get(id)?.down ?? 0;
  const valueOf = (n: FlowNode) =>
    n.app ? down(n.app.id) : (n.ids ?? []).reduce((s, id) => s + down(id), 0);
  let k = Infinity;
  for (const n of flow.groups.flatMap((g) => g.nodes)) {
    const v = valueOf(n);
    if (v > 0) k = Math.min(k, (n.slot ?? n.h) / v);
  }
  if (!Number.isFinite(k)) k = 0;
  const groups = flow.groups.map((g) => {
    const nodes = g.nodes.map((n) => {
      const value = valueOf(n);
      const app = n.app && (live.get(n.app.id) ?? { ...n.app, down: 0, up: 0 });
      return { ...n, app, value, h: Math.max(2, value * k) };
    });
    return {
      ...g,
      nodes,
      value: nodes.reduce((s, n) => s + n.value, 0),
      h: nodes.reduce((s, n) => s + n.h, 0),
    };
  });
  return {
    ...flow,
    groups,
    total: groups.reduce((s, g) => s + g.value, 0),
    rootH: groups.reduce((s, g) => s + g.h, 0),
  };
}

/** deterministic 0–1 noise, so the strings keep their shape between renders */
export function noise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
