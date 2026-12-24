import { at } from '../../lib/base';
import { useEffect, useState } from 'preact/hooks';

export type Status = 'online' | 'offline';

/** one EnvView item, as server/plugins/envview.mjs shapes it */
export interface Item {
  id: string;
  name: string;
  type: string;
  url?: string;
  icon?: string;
  description?: string;
  /** id of the item it sits in */
  parent?: string;
  statusCheck: boolean;
  x: number;
  y: number;
  /** place among its siblings; from EnvView 1.5.22 on, once it was moved there */
  order?: number;
}

/** what EnvView 1.5.22 and newer knows about an item, besides its status */
export interface Live {
  /** how long its address took to answer */
  ms?: number;
  container?: {
    name: string;
    state: string;
    health?: 'healthy' | 'unhealthy' | 'starting';
    startedAt?: string;
  };
  version?: string;
  update?: boolean;
  problem?: { level: 'bad' | 'warn'; text: string };
  /** 24 hours, one letter per half hour: u = fine, p = partly, d = down, - = not checked */
  history?: string;
  /** share of checks that were fine in that time, 0-100 */
  uptime?: number;
}

/** the machine EnvView runs on */
export interface Host {
  itemId: string;
  os?: string;
  running?: number;
  cpu?: number;
  memory?: number;
  disk?: number;
  temperature?: { label: string; celsius: number };
}

export interface Network {
  id: string;
  name: string;
  devices: number;
}

export interface Device {
  name: string;
  /** address, kind and picture: from EnvView 1.5.25 on */
  ip?: string;
  /** a key of KIND_ICONS */
  kind?: string;
  icon?: string;
  /** gear = an access point or switch */
  via: 'wifi' | 'cable' | 'gear';
  /** dBm */
  signal?: number;
  connectedAt?: string;
}

/** a UniFi router, from EnvView 1.5.23 on */
export interface Router {
  itemId: string;
  version?: string;
  update?: boolean;
  startedAt?: string;
  cpu?: number;
  memory?: number;
  temperature?: { label: string; celsius: number };
  internet?: { online: boolean; isp?: string; ms?: number };
  /** bytes per second */
  down?: number;
  up?: number;
  /** access points and switches */
  gear?: { total: number; offline: string[] };
  vpn?: number;
  clients?: number;
  networks?: Network[];
  /** why there are no numbers */
  error?: string;
}

export interface Board {
  title: string;
  /** EnvView's own address */
  url: string;
  items: Item[];
  statuses: Record<string, Status>;
  checkedAt: string | null;
  /** a new round of checks is running */
  checking: boolean;
  live: Record<string, Live>;
  host: Host | null;
  router: Router | null;
  /** why this is an old board, when EnvView can't be reached */
  stale?: string;
}

export interface Node {
  item: Item;
  children: Node[];
}

/** Items in their groups, each level in EnvView's order. */
export function buildTree(items: Item[]): Node[] {
  const nodes = new Map(items.map((item) => [item.id, { item, children: [] as Node[] }]));
  const parentOf = (n: Node) => (n.item.parent ? nodes.get(n.item.parent) : undefined);
  const inLoop = (n: Node) => {
    const seen = new Set<Node>();
    for (let p: Node | undefined = n; p; p = parentOf(p)) {
      if (seen.has(p)) return true;
      seen.add(p);
    }
    return false;
  };
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    const p = parentOf(n);
    // items that contain each other would never be drawn: show them loose
    if (p && !inLoop(n)) p.children.push(n);
    else roots.push(n);
  }
  // EnvView sorts the same way: keep the two alike
  const place = (n: Node) => n.item.order ?? Number.MAX_SAFE_INTEGER;
  const order = (a: Node, b: Node) =>
    place(a) - place(b) || a.item.y - b.item.y || a.item.x - b.item.x;
  for (const n of nodes.values()) n.children.sort(order);
  return roots.sort(order);
}

/** the item and everything inside it */
export function flatten(n: Node): Item[] {
  return [n.item, ...n.children.flatMap(flatten)];
}

/** names of the groups an item sits in, outermost first */
export function pathOf(item: Item, items: Item[]): string[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const path: string[] = [];
  const seen = new Set([item.id]);
  for (let p = item.parent; p && !seen.has(p); p = byId.get(p)?.parent) {
    seen.add(p);
    const i = byId.get(p);
    if (i) path.unshift(i.name);
  }
  return path;
}

const POLL_MS = 30_000;
/** a dead service takes EnvView 5 s to give up on */
const CHECKING_MS = 6000;

export type BoardState =
  | { state: 'loading' }
  | { state: 'setup' }
  | { state: 'error'; error: string }
  | { state: 'ok'; board: Board };

/** the base path of one EnvView connection; '' = the first one */
const base = (conn?: string) =>
  conn ? `/plugins/envview/${encodeURIComponent(conn)}` : '/plugins/envview';

// the last board of each connection, so coming back to a page shows it at once
const lastBoards = new Map<string, BoardState>();
const LOADING: BoardState = { state: 'loading' };
export const forgetBoard = () => lastBoards.clear();

async function load(conn?: string): Promise<BoardState> {
  const r = await fetch(at(`${base(conn)}/board`), { cache: 'no-store' });
  const body = await r.json();
  if (r.ok) return { state: 'ok', board: body as Board };
  if (body.setup) return { state: 'setup' };
  return { state: 'error', error: String(body.error ?? `haview answered ${r.status}`) };
}

/** who is on a network; null = still loading */
export function useDevices(
  id: string,
  conn?: string,
): { devices: Device[] | null; failed: boolean } {
  const [s, setS] = useState<{ devices: Device[] | null; failed: boolean }>({
    devices: null,
    failed: false,
  });
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch(at(`${base(conn)}/network?id=${encodeURIComponent(id)}`), {
          cache: 'no-store',
        });
        if (!r.ok) throw new Error(String(r.status));
        const { devices } = (await r.json()) as { devices: Device[] };
        if (alive) setS({ devices, failed: false });
      } catch {
        // an older list is better than none
        if (alive) setS((old) => ({ ...old, failed: true }));
      }
    };
    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, conn]);
  return s;
}

export function useBoard(conn?: string): BoardState {
  const key = conn ?? '';
  const [s, setS] = useState<BoardState>(lastBoards.get(key) ?? LOADING);
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const tick = async () => {
      let next: BoardState;
      const last = lastBoards.get(key) ?? LOADING;
      try {
        next = await load(conn);
      } catch {
        // haview itself is unreachable for a moment: keep what is showing
        next = last.state === 'ok' ? last : { state: 'error', error: "Can't reach haview." };
      }
      if (!alive) return;
      lastBoards.set(key, next);
      setS(next);
      const soon = next.state === 'ok' && next.board.checking;
      timer = window.setTimeout(tick, soon ? CHECKING_MS : POLL_MS);
    };
    setS(lastBoards.get(key) ?? LOADING);
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key]);
  return s;
}

/** the EnvViews connected in Settings → Connections */
export interface EnvViewConn {
  id: string;
  name: string;
  url: string;
}

export async function listEnvViews(): Promise<EnvViewConn[]> {
  const r = await fetch(at('/plugins/envview/connections'), { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as EnvViewConn[];
}
