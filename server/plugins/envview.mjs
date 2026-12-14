/**
 * EnvView plugin: shows the board of an EnvView server (a separate app with
 * its own login) on a haview page.
 *
 *   GET    /plugins/envview/connection            → { configured, url }
 *   PUT    /plugins/envview/connection {url, key} → checks it against EnvView, then saves it
 *   DELETE /plugins/envview/connection            → forgets it
 *   GET    /plugins/envview/board                 → { title, items, statuses, checkedAt, checking, live, host, router, stale? }
 *   GET    /plugins/envview/network?id=…          → { devices } on one of the router's networks
 *
 * The address and the read-only access key (made in EnvView: Settings → Other
 * apps → Access keys) are entered in haview's settings and kept in /data/plugins/envview.json.
 * The key is never sent back to a browser.
 */
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { DATA } from '../config-store.mjs';

const DIR = join(DATA, 'plugins');
const FILE = join(DIR, 'envview.json');
/** the newest /api/export format this code reads */
const FORMAT = 1;
/** one answer serves every screen that asks within this time */
const CACHE_MS = 4000;

/* ---------- connection ---------- */

let conn; // { url, key } | null | undefined (undefined = not loaded)

async function connection() {
  if (conn !== undefined) return conn;
  try {
    const c = JSON.parse(await readFile(FILE, 'utf8'));
    conn = c && c.url && c.key ? { url: c.url, key: c.key } : null;
  } catch {
    conn = null;
  }
  return conn;
}

/** "host:7577/" → "http://host:7577"; null when it isn't a web address */
function cleanUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `http://${u}`;
  try {
    const p = new URL(u);
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return null;
    return (p.origin + p.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/* ---------- the board ---------- */

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** only web links reach the page (never javascript: and the like) */
function webUrl(v) {
  try {
    const p = new URL(String(v));
    return p.protocol === 'http:' || p.protocol === 'https:' ? p.href : undefined;
  } catch {
    return undefined;
  }
}

const num = (v, min, max) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, min), max) : undefined;
const oneOf = (v, list) => (list.includes(v) ? v : undefined);
const date = (v) => (Number.isNaN(Date.parse(v)) ? undefined : str(v, 40));

/** what EnvView (1.5.22 and newer) knows about one item; see its monitor.ts */
function shapeLive(l) {
  const c = l.container;
  return {
    ms: num(l.ms, 0, 1e6),
    container:
      c && str(c.name, 120)
        ? {
            name: str(c.name, 120),
            state: str(c.state, 20) ?? 'unknown',
            health: oneOf(c.health, ['healthy', 'unhealthy', 'starting']),
            startedAt: date(c.startedAt),
          }
        : undefined,
    version: str(l.version, 40),
    update: l.update === true || undefined,
    problem:
      l.problem && str(l.problem.text, 80)
        ? { level: l.problem.level === 'warn' ? 'warn' : 'bad', text: str(l.problem.text, 80) }
        : undefined,
    history: /^[upd-]{1,96}$/.test(l.history) ? l.history : undefined,
    uptime: num(l.uptime, 0, 100),
  };
}

/** the numbers of the machine EnvView runs on */
function shapeHost(h) {
  if (!h || !str(h.itemId, 80)) return null;
  const celsius = num(h.temperature?.celsius, -50, 200);
  return {
    itemId: str(h.itemId, 80),
    os: str(h.os, 60),
    running: num(h.containers?.running, 0, 1e5),
    cpu: num(h.cpu, 0, 100),
    memory: num(h.memory, 0, 100),
    disk: num(h.disk, 0, 100),
    temperature:
      celsius === undefined
        ? undefined
        : { label: str(h.temperature.label, 40) ?? 'Temperature', celsius },
  };
}

/** the UniFi router (EnvView 1.5.23 and newer); see its unifi.ts */
function shapeRouter(r) {
  if (!r || !str(r.itemId, 80)) return null;
  const celsius = num(r.temperature?.celsius, -50, 200);
  const names = (v) => (Array.isArray(v) ? v : []).map((n) => str(n, 80)).filter(Boolean);
  return {
    itemId: str(r.itemId, 80),
    version: str(r.version, 40),
    update: r.update === true || undefined,
    startedAt: date(r.startedAt),
    cpu: num(r.cpu, 0, 100),
    memory: num(r.memory, 0, 100),
    temperature:
      celsius === undefined
        ? undefined
        : { label: str(r.temperature.label, 40) ?? 'Temperature', celsius },
    internet: r.internet
      ? {
          online: r.internet.online !== false,
          isp: str(r.internet.isp, 60),
          ms: num(r.internet.ms, 0, 1e6),
        }
      : undefined,
    down: num(r.down, 0, 1e12),
    up: num(r.up, 0, 1e12),
    gear: r.gear
      ? { total: num(r.gear.total, 0, 1e4) ?? 0, offline: names(r.gear.offline) }
      : undefined,
    vpn: num(r.vpn, 0, 1e5),
    clients: num(r.clients, 0, 1e6),
    networks: Array.isArray(r.networks)
      ? r.networks
          .filter((n) => n && str(n.id, 80) && str(n.name, 80))
          .map((n) => ({
            id: str(n.id, 80),
            name: str(n.name, 80),
            devices: num(n.devices, 0, 1e6) ?? 0,
          }))
      : undefined,
    error: str(r.error, 200),
  };
}

function shapeDevices(raw) {
  return (Array.isArray(raw?.devices) ? raw.devices : [])
    .filter((d) => d && str(d.name, 120))
    .map((d) => ({
      name: str(d.name, 120),
      // the next three come from EnvView 1.5.25 and newer
      ip: /^[\da-f.:]{2,45}$/i.test(d.ip) ? d.ip : undefined,
      kind: /^[a-z]{1,20}$/.test(d.kind) ? d.kind : undefined,
      icon: webUrl(d.icon),
      via: oneOf(d.via, ['wifi', 'cable', 'gear']) ?? 'cable',
      signal: num(d.signal, -200, 0),
      connectedAt: date(d.connectedAt),
    }));
}

function shape(raw) {
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .filter((i) => i && typeof i.id === 'string')
    .map((i) => ({
      id: i.id,
      name: str(i.name, 120) ?? 'Unnamed',
      type: str(i.type, 20) ?? 'custom',
      url: i.type === 'category' ? undefined : webUrl(i.url),
      icon: webUrl(i.icon),
      description: str(i.description, 500),
      parent: str(i.parent, 80),
      statusCheck: !!i.statusCheck,
      x: Number(i.gridPos?.x) || 0,
      y: Number(i.gridPos?.y) || 0,
      order: num(i.order, -1e9, 1e9),
    }));
  const statuses = {};
  for (const i of items) {
    const s = raw.statuses?.[i.id];
    if (i.statusCheck && (s === 'online' || s === 'offline')) statuses[i.id] = s;
  }
  const live = {};
  for (const i of items) {
    const l = raw.live?.[i.id];
    if (l && typeof l === 'object') live[i.id] = shapeLive(l);
  }
  return {
    title: str(raw.title, 80) ?? 'EnvView',
    items,
    statuses,
    checkedAt: str(raw.checkedAt, 40) ?? null,
    checking: !!raw.checking,
    live,
    host: shapeHost(raw.host),
    router: shapeRouter(raw.router),
  };
}

/** reads the board; throws an Error whose message can be shown as it is */
async function fetchBoard({ url, key }) {
  let r;
  try {
    r = await fetch(`${url}/api/export`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      // a redirect is reported, not followed: the key goes to this address only
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error(
      `Can't reach EnvView at ${url}. Check the address and that EnvView is running.`,
    );
  }
  if (r.status >= 300 && r.status < 400) {
    throw new Error(`${url} redirects somewhere else. Enter the address it ends up at.`);
  }
  if (r.status === 401 || r.status === 403) {
    throw new Error(
      "EnvView doesn't accept this access key. Make a new one in EnvView: Settings → Other apps → Access keys.",
    );
  }
  // an EnvView from before access keys answers with its own web page
  if (r.status === 404 || (r.ok && !(r.headers.get('content-type') || '').includes('json'))) {
    throw new Error(`No EnvView 1.5.21 or newer at ${url}. Check the address, or update EnvView.`);
  }
  if (!r.ok) throw new Error(`EnvView answered with an error (HTTP ${r.status}).`);
  const raw = await r.json().catch(() => null);
  if (!raw || typeof raw.format !== 'number') throw new Error(`${url} isn't an EnvView server.`);
  if (raw.format > FORMAT)
    throw new Error('This EnvView is newer than haview can read. Update haview.');
  return shape(raw);
}

/** who is on one of the router's networks; asked only while someone looks */
async function fetchDevices({ url, key }, id) {
  const r = await fetch(`${url}/api/export/network/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return shapeDevices(await r.json());
}

let cache = null; // { at, data }
let inflight = null;

async function board(c) {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  if (!inflight) {
    const mine = fetchBoard(c)
      .then((data) => {
        // ignore an answer from a connection that was changed meanwhile
        if (inflight === mine) cache = { at: Date.now(), data };
        return data;
      })
      .finally(() => {
        if (inflight === mine) inflight = null;
      });
    inflight = mine;
  }
  return inflight;
}

function reset(next) {
  conn = next;
  cache = null;
  inflight = null;
}

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 10_000) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function saveConnection(req, res) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return json(res, 400, { ok: false, error: 'Invalid JSON.' });
  }
  const url = cleanUrl(body?.url);
  if (!url)
    return json(res, 200, {
      ok: false,
      error: 'Enter the address of EnvView, for example http://192.168.1.10:7577.',
    });
  const old = await connection();
  let key = String(body?.key || '').trim();
  // an empty key keeps the saved one, but only for the address it was made for
  if (!key && old && old.url === url) key = old.key;
  if (!key) return json(res, 200, { ok: false, error: 'Enter the access key from EnvView.' });
  if (!/^[\x21-\x7e]+$/.test(key))
    return json(res, 200, { ok: false, error: "That doesn't look like an access key." });
  try {
    const data = await fetchBoard({ url, key });
    await mkdir(DIR, { recursive: true });
    await writeFile(FILE, JSON.stringify({ url, key }), { mode: 0o600 });
    reset({ url, key });
    return json(res, 200, { ok: true, url, title: data.title, count: data.items.length });
  } catch (e) {
    return json(res, 200, { ok: false, error: e.message });
  }
}

export async function handleEnvview(req, res) {
  const path = (req.url || '').split('?')[0];

  if (path === '/plugins/envview/connection') {
    if (req.method === 'GET') {
      const c = await connection();
      return json(res, 200, { configured: !!c, url: c?.url ?? null });
    }
    if (req.method === 'PUT') return saveConnection(req, res);
    if (req.method === 'DELETE') {
      await unlink(FILE).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
      });
      reset(null);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'Method not allowed' });
  }

  if (path === '/plugins/envview/board') {
    if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
    const c = await connection();
    if (!c) return json(res, 503, { error: 'EnvView is not connected yet.', setup: true });
    try {
      return json(res, 200, { ...(await board(c)), url: c.url });
    } catch (e) {
      // keep showing the last board, marked as old, rather than nothing
      if (cache)
        return json(res, 200, { ...cache.data, url: c.url, checking: false, stale: e.message });
      console.warn('envview:', e.message);
      return json(res, 502, { error: e.message });
    }
  }

  if (path === '/plugins/envview/network') {
    if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
    const c = await connection();
    if (!c) return json(res, 503, { error: 'EnvView is not connected yet.' });
    const id = new URL(req.url, 'http://x').searchParams.get('id') || '';
    // an id can't lead to another address of EnvView
    if (!/^[\w-]{1,80}$/.test(id)) return json(res, 400, { error: 'Unknown network.' });
    try {
      return json(res, 200, { devices: await fetchDevices(c, id) });
    } catch (e) {
      console.warn('envview network:', e.message);
      return json(res, 502, { error: "Couldn't load the devices." });
    }
  }

  return json(res, 404, { error: 'not found' });
}
