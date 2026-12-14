/**
 * EnvView plugin: shows the board of an EnvView server (a separate app with
 * its own login) on a haview page.
 *
 *   GET    /plugins/envview/connection            → { configured, url }
 *   PUT    /plugins/envview/connection {url, key} → checks it against EnvView, then saves it
 *   DELETE /plugins/envview/connection            → forgets it
 *   GET    /plugins/envview/board                 → { title, items, statuses, checkedAt, checking, live, host, stale? }
 *
 * The address and the read-only access key (made in EnvView: Settings → Access
 * keys) are entered in haview's settings and kept in /data/plugins/envview.json.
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
            startedAt: Number.isNaN(Date.parse(c.startedAt)) ? undefined : str(c.startedAt, 40),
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
      "EnvView doesn't accept this access key. Make a new one in EnvView: Settings → Access keys.",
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

  return json(res, 404, { error: 'not found' });
}
