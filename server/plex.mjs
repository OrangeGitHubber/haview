/**
 * Plex bridge for the "Recently added" widget.
 *
 *   GET /plex/status            → { configured }
 *   GET /plex/recent?hours=24   → { items: [...] } movies and episodes added in the window, newest first
 *   GET /plex/sessions          → { sessions: [...] } what is playing right now, on every player;
 *                                 each with deviceName: the player's UniFi name while it is
 *                                 on the home network, else the name remembered from the last
 *                                 time it was (Plex itself only says "Chrome", "iPhone", ...)
 *   POST /plex/stop {key}       → end that stream on the server (any player, home or away;
 *                                 needs Plex Pass). Header X-Haview: 1 (same-origin guard).
 *   GET /plex/bandwidth?window=N → what Plex streamed per player in the last N seconds, split
 *                                 home (lan) / away, players tied to UniFi MACs (FW tile)
 *   GET /plex/thumb?p=<path>    → a poster, resized by Plex (the token never reaches the browser);
 *                                 &ar=wide (16:9 backdrop) or &ar=square (album art)
 *
 * Optional: connect Plex in Settings → Connections (connections.mjs), or set
 * PLEX_URL (e.g. http://192.168.1.20:32400) and PLEX_TOKEN (or PLEX_TOKEN_FILE)
 * on the container, which win. Without them the widget says how to set
 * it up and nothing else changes.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { clientForIp, macForName } from './unifi.mjs';
import { DATA } from './config-store.mjs';

import {
  registerTest,
  onConnectionChange,
  getConnectionConfig,
  isComplete,
  reportStatus,
} from './connections.mjs';

/** the connection (Settings → Connections or PLEX_URL / PLEX_TOKEN[_FILE]) */
function conf() {
  const c = getConnectionConfig('plex');
  return isComplete('plex', c)
    ? {
        id: c.id,
        url: String(c.url).replace(/\/+$/, ''),
        token: String(c.token),
      }
    : null;
}

export function isPlexConfigured() {
  return !!conf();
}

function need() {
  const c = conf();
  if (!c) throw new Error('Plex is not connected: add it in Settings → Connections');
  return c;
}

/** the Plex API, JSON; throws with a short reason on failure */
async function plexGet(path, params = {}, c = need()) {
  const u = new URL(c.url + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  let r;
  try {
    r = await fetch(u, {
      headers: { Accept: 'application/json', 'X-Plex-Token': c.token },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(`Can't reach Plex at ${c.url}`);
  }
  if (r.status >= 300 && r.status < 400)
    throw new Error(`${c.url} redirects somewhere else. Enter the address it ends up at`);
  const fail =
    r.status === 401 ? 'Plex refused the token (401)' : !r.ok ? `Plex answered ${r.status}` : null;
  if (c.id) reportStatus('plex', c.id, fail ? { ok: false, error: fail } : { ok: true });
  if (fail) throw new Error(fail);
  return r.json();
}

/** Settings → Connections: the server answers and takes the token */
registerTest('plex', async (raw) => {
  const c = {
    url: String(raw.url).replace(/\/+$/, ''),
    token: String(raw.token),
  };
  const id = await plexGet('/identity', {}, c).catch((e) => {
    throw new Error(`${e.message}.`);
  });
  // /identity answers without a token; this one doesn't
  await plexGet('/library/sections', {}, c).catch((e) => {
    throw new Error(`${e.message}.`);
  });
  const v = id?.MediaContainer?.version;
  return {
    ok: true,
    summary: `Plex Media Server${v ? ` ${String(v).split('-')[0]}` : ''} answered.`,
  };
});

onConnectionChange('plex', () => {
  cache = { at: 0, items: null, error: null };
  inflight = null;
  sessCache = { at: 0, sessions: null };
  sessInflight = null;
  serverMac = { at: 0, mac: null };
});

/* ---------- recently added, cached so many screens cost one Plex call ---------- */

const CACHE_MS = 2 * 60 * 1000;
/** per library, newest first; enough for a busy day of episodes */
const PER_SECTION = 60;
let cache = { at: 0, items: null, error: null };
let inflight = null;

function posterOf(m) {
  // episodes: the show's poster reads better than a video frame
  const p = m.type === 'episode' ? m.grandparentThumb || m.parentThumb || m.thumb : m.thumb;
  return typeof p === 'string' && p.startsWith('/library/') ? `/plex/thumb?p=${encodeURIComponent(p)}` : null;
}

function shape(m, section) {
  const base = {
    id: String(m.ratingKey),
    type: m.type,
    library: section,
    addedAt: Number(m.addedAt) * 1000,
    poster: posterOf(m),
    summary: typeof m.summary === 'string' ? m.summary : '',
    duration: Number(m.duration) || null,
    rating: typeof m.contentRating === 'string' ? m.contentRating : '',
  };
  if (m.type === 'episode') {
    return {
      ...base,
      title: m.grandparentTitle || m.title,
      episodeTitle: m.title || '',
      season: Number(m.parentIndex) || null,
      episode: Number(m.index) || null,
      year: Number(m.year) || null,
    };
  }
  return { ...base, title: m.title, year: Number(m.year) || null };
}

async function loadRecent() {
  const secs = await plexGet('/library/sections');
  const dirs = secs?.MediaContainer?.Directory ?? [];
  const wanted = dirs.filter((d) => d.type === 'movie' || d.type === 'show');
  const lists = await Promise.all(
    wanted.map(async (d) => {
      const data = await plexGet(`/library/sections/${d.key}/all`, {
        type: d.type === 'movie' ? 1 : 4, // 4 = episodes
        sort: 'addedAt:desc',
        'X-Plex-Container-Start': 0,
        'X-Plex-Container-Size': PER_SECTION,
      });
      return (data?.MediaContainer?.Metadata ?? []).map((m) => shape(m, d.title));
    }),
  );
  return lists.flat().sort((a, b) => b.addedAt - a.addedAt);
}

async function recent() {
  if (cache.items && Date.now() - cache.at < CACHE_MS) return cache.items;
  if (!inflight) {
    inflight = loadRecent()
      .then((items) => {
        cache = { at: Date.now(), items, error: null };
        return items;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/* ---------- now playing, cached briefly so many screens cost one Plex call ---------- */

const SESSIONS_MS = 4000;
let sessCache = { at: 0, sessions: null };
let sessInflight = null;

const art = (p) =>
  typeof p === 'string' && /^\/library\/metadata\/\d+\/(thumb|art)\/\d+$/.test(p)
    ? `/plex/thumb?p=${encodeURIComponent(p)}`
    : null;

function shapeSession(m) {
  const media = (m.Media ?? [])[0] ?? {};
  const tc = m.TranscodeSession;
  const decision = !tc
    ? 'Direct play'
    : tc.videoDecision === 'transcode' || tc.audioDecision === 'transcode'
      ? 'Transcode'
      : 'Direct stream';
  const res = media.videoResolution
    ? /^\d+$/.test(String(media.videoResolution))
      ? `${media.videoResolution}p`
      : String(media.videoResolution).toUpperCase()
    : '';
  const base = {
    key: String(m.sessionKey ?? m.ratingKey),
    type: m.type,
    user: m.User?.title ?? '',
    player: m.Player?.title ?? '',
    product: m.Player?.product ?? '',
    /** the library item, as HA's Plex media_player reports it (media_content_id) */
    item: String(m.ratingKey ?? ''),
    platform: m.Player?.platform ?? '',
    device: m.Player?.device ?? '',
    machineId: m.Player?.machineIdentifier ?? '',
    address: m.Player?.address ?? '',
    deviceName: '',
    deviceNameFrom: '',
    /** the player's MAC (from UniFi) while it is at home: lets the popup find
        the HA device that can control it (a Fire TV over ADB) */
    mac: '',
    /** Plex's session id, for /plex/stop */
    sid: m.Session?.id ?? '',
    state: m.Player?.state ?? 'playing',
    local: m.Player?.local === true || m.Session?.location === 'lan',
    viewOffset: Number(m.viewOffset) || 0,
    duration: Number(m.duration) || 0,
    rating: typeof m.contentRating === 'string' ? m.contentRating : '',
    summary: typeof m.summary === 'string' ? m.summary : '',
    year: Number(m.year) || null,
    resolution: res,
    decision,
    library: m.librarySectionTitle ?? '',
  };
  if (m.type === 'episode')
    return {
      ...base,
      title: m.grandparentTitle || m.title,
      episodeTitle: m.title || '',
      season: Number(m.parentIndex) || null,
      episode: Number(m.index) || null,
      poster: art(m.grandparentThumb) || art(m.parentThumb) || art(m.thumb),
      backdrop: art(m.grandparentArt) || art(m.art),
    };
  if (m.type === 'track')
    return {
      ...base,
      title: m.title || '',
      artist: m.originalTitle || m.grandparentTitle || '',
      album: m.parentTitle || '',
      poster: art(m.parentThumb) || art(m.thumb) || art(m.grandparentThumb),
      backdrop: art(m.grandparentArt) || art(m.art) || art(m.parentThumb),
    };
  return { ...base, title: m.title || '', poster: art(m.thumb), backdrop: art(m.art) };
}

/* ---------- player names: UniFi while at home, remembered when away ---------- */

const NAMES_FILE = join(DATA, 'shared', 'plex-players.json');
/** machineIdentifier → { name, at } */
let known = null;

async function loadKnown() {
  if (known) return known;
  try {
    known = JSON.parse(await readFile(NAMES_FILE, 'utf8')) || {};
  } catch {
    known = {};
  }
  return known;
}

/** a UniFi name reads better without the link type: "Laptop(WiFi)" → "Laptop" */
const tidy = (n) =>
  String(n || '')
    .replace(/\s*\((?:wi-?fi|wired|lan|ethernet|wlan|5g|2\.4g)\)\s*$/i, '')
    .trim();

async function nameDevices(list) {
  const k = await loadKnown();
  let changed = false;
  for (const x of list) {
    const ip = x.address;
    // only the private address of a player at home means anything to UniFi
    const home = x.local && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
    const client = home ? await clientForIp(ip) : null;
    const net = tidy(client?.name);
    if (client?.mac) x.mac = client.mac;
    if (net) {
      x.deviceName = net;
      x.deviceNameFrom = 'network';
      if (x.machineId && (k[x.machineId]?.name !== net || k[x.machineId]?.mac !== client.mac)) {
        k[x.machineId] = { name: net, mac: client.mac, at: Date.now() };
        changed = true;
      }
    } else if (x.machineId && k[x.machineId]) {
      x.deviceName = k[x.machineId].name;
      x.deviceNameFrom = 'remembered';
    }
    delete x.address;
  }
  if (changed) {
    // keep the 300 most recent
    const keep = Object.entries(k)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 300);
    known = Object.fromEntries(keep);
    try {
      await mkdir(join(DATA, 'shared'), { recursive: true });
      await writeFile(NAMES_FILE, JSON.stringify(known), { mode: 0o644 });
    } catch (e) {
      console.warn('plex: could not save player names:', e.message);
    }
  }
  return list;
}

/* ---------- bandwidth per player (FW tile's Plex column) ---------- */

/* UniFi only counts internet traffic, so Plex streams inside the house are
   invisible there. Plex keeps its own history: per second for ~2 minutes
   (timespan 6) and per hour for ~5 weeks (timespan 4). Short windows (up to
   1 h) come from per-second rows haview collects every minute; longer ones
   from the hourly rows. */
const SEC_POLL_MS = 60 * 1000;
/** Plex keeps ~125 s of per-second rows; polls further apart leave a gap */
const SEC_REACH = 110;
const SEC_KEEP = 3700;
/** `${at}|${deviceID}|${accountID}|${lan}` → row */
const secRows = new Map();
/** unix s from which the collected per-second rows are complete */
let secFrom = 0;
let secLastOk = 0;
let secTimer = null;
/** Plex ids → names, from every bandwidth answer */
const plexDevices = new Map();
const plexAccounts = new Map();

function absorbNames(mc) {
  for (const d of mc?.Device ?? []) plexDevices.set(d.id, d);
  for (const a of mc?.Account ?? []) plexAccounts.set(a.id, a.name || '');
}

async function pollSeconds() {
  const now = Math.floor(Date.now() / 1000);
  try {
    const mc = (await plexGet('/statistics/bandwidth', { timespan: 6 }))?.MediaContainer;
    absorbNames(mc);
    // first poll, or one missed for too long: complete only from what Plex still has
    if (!secLastOk || now - secLastOk > SEC_REACH) secFrom = now - SEC_REACH;
    secLastOk = now;
    for (const r of mc?.StatisticsBandwidth ?? [])
      secRows.set(`${r.at}|${r.deviceID}|${r.accountID}|${r.lan ? 1 : 0}`, r);
    for (const [k, r] of secRows) if (r.at < now - SEC_KEEP) secRows.delete(k);
  } catch (e) {
    console.warn('plex: bandwidth poll failed:', e.message);
  }
}

function startSecondsPoll() {
  if (secTimer || !isPlexConfigured()) return;
  void pollSeconds();
  secTimer = setInterval(pollSeconds, SEC_POLL_MS);
  secTimer.unref?.();
}
startSecondsPoll();

/** the Plex server's own MAC, from its address */
let serverMac = { at: 0, mac: null };
async function plexServerMac() {
  if (Date.now() - serverMac.at < 10 * 60000) return serverMac.mac;
  let mac = null;
  try {
    mac = (await clientForIp(new URL(need().url).hostname))?.mac ?? null;
  } catch {
    /* no MAC: the server row just shows no Plex cell */
  }
  serverMac = { at: Date.now(), mac };
  return mac;
}

/** Plex device → UniFi MAC: remembered from a session at home, else by name */
async function macOfDevice(dev) {
  if (!dev) return null;
  const k = await loadKnown();
  const kn = dev.clientIdentifier ? k[dev.clientIdentifier] : null;
  if (kn?.mac) return kn.mac;
  if (kn?.name) return macForName(kn.name);
  return null;
}

const bwCache = new Map();

async function bandwidth(window) {
  const hit = bwCache.get(window);
  if (hit && Date.now() - hit.at < 30000) return hit.body;
  const now = Math.floor(Date.now() / 1000);
  const since = now - window;
  let rows;
  let approx = false;
  let pending = 0;
  if (window <= 3600 && secLastOk && secFrom <= since + 5) {
    rows = [...secRows.values()].filter((r) => r.at > since);
  } else if (window < 3600) {
    // an hourly row would overstate a few minutes; wait until haview has collected them
    rows = [];
    pending = Math.max(1, Math.ceil(((secFrom || now) - since) / 60));
  } else {
    // hourly rows: whole hours, so the first one may start before the window
    const mc = (await plexGet('/statistics/bandwidth', { timespan: 4 }))?.MediaContainer;
    absorbNames(mc);
    rows = (mc?.StatisticsBandwidth ?? []).filter((r) => r.at > since - 3600);
    approx = window < 86400;
  }

  const per = new Map(); // deviceID|accountID → { lan, away }
  for (const r of rows) {
    const key = `${r.deviceID}|${r.accountID}`;
    const v = per.get(key) ?? { device: r.deviceID, account: r.accountID, lan: 0, away: 0 };
    if (r.lan) v.lan += r.bytes;
    else v.away += r.bytes;
    per.set(key, v);
  }

  const byMac = {};
  const awayByMac = {};
  const unmatched = [];
  const awayList = [];
  let total = 0;
  let away = 0;
  for (const v of per.values()) {
    const dev = plexDevices.get(v.device);
    const mac = await macOfDevice(dev);
    const k = await loadKnown();
    const player =
      (dev?.clientIdentifier && k[dev.clientIdentifier]?.name) || dev?.name || dev?.platform || 'Unknown player';
    const account = plexAccounts.get(v.account) || '';
    total += v.lan;
    away += v.away;
    if (v.lan) {
      if (mac) byMac[mac] = (byMac[mac] ?? 0) + v.lan;
      else unmatched.push({ name: account ? `${player} (${account})` : player, bytes: v.lan });
    }
    if (v.away) {
      if (mac) awayByMac[mac] = (awayByMac[mac] ?? 0) + v.away;
      awayList.push({ player, account, bytes: v.away, mac: mac ?? undefined });
    }
  }
  const body = {
    ok: true,
    byMac,
    awayByMac,
    server: (await plexServerMac()) ?? undefined,
    total,
    away,
    // API clients (Sonarr, Seerr, Home Assistant) fetch a few kB: leave them out
    unmatched: unmatched.filter((x) => x.bytes >= 1e6).sort((a, b) => b.bytes - a.bytes),
    awayList: awayList.filter((x) => x.bytes >= 1e6).sort((a, b) => b.bytes - a.bytes),
    approx,
    /** short window not collected yet: minutes until it is */
    pending: pending || undefined,
  };
  bwCache.set(window, { at: Date.now(), body });
  return body;
}

async function sessions() {
  if (sessCache.sessions && Date.now() - sessCache.at < SESSIONS_MS) return sessCache.sessions;
  if (!sessInflight) {
    sessInflight = plexGet('/status/sessions')
      .then(async (d) => {
        const list = await nameDevices((d?.MediaContainer?.Metadata ?? []).map(shapeSession));
        sessCache = { at: Date.now(), sessions: list };
        return list;
      })
      .finally(() => {
        sessInflight = null;
      });
  }
  return sessInflight;
}

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 2048) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

/** writes must come from haview's own pages (cookie auth → CSRF guard) */
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return req.headers['x-haview'] === '1';
}

/** POST /plex/stop {key}: end one stream. Plex shows the viewer the reason. */
async function stop(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  if (!sameOrigin(req)) return json(res, 403, { error: 'forbidden' });
  if (!isPlexConfigured()) return json(res, 503, { error: 'Plex is not set up' });
  let body;
  try {
    body = await readJson(req);
  } catch {
    return json(res, 400, { error: 'bad JSON' });
  }
  const key = String(body?.key ?? '');
  try {
    sessCache = { at: 0, sessions: null }; // look it up fresh
    const s = (await sessions()).find((x) => x.key === key);
    if (!s || !s.sid) return json(res, 404, { error: 'That stream has already ended.' });
    const c = need();
    const t = new URL(c.url + '/status/sessions/terminate');
    t.searchParams.set('sessionId', s.sid);
    t.searchParams.set('reason', 'Stopped from the haview dashboard');
    const r = await fetch(t, {
      headers: { 'X-Plex-Token': c.token },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      return json(res, 502, {
        error:
          r.status === 401 || r.status === 403
            ? 'Plex refused: stopping streams needs Plex Pass on the server account.'
            : `Plex answered ${r.status}`,
      });
    }
    sessCache = { at: 0, sessions: null };
    console.log(`plex: stopped ${s.user}'s stream of ${s.title} (${s.product})`);
    return json(res, 200, { ok: true });
  } catch (e) {
    return json(res, 502, { error: e.message });
  }
}

export async function handlePlex(req, res) {
  const u = new URL(req.url || '/', 'http://x');
  if (u.pathname === '/plex/stop') return stop(req, res);
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });

  if (u.pathname === '/plex/status') return json(res, 200, { configured: isPlexConfigured() });

  if (!isPlexConfigured()) {
    return json(res, 503, {
      error: 'Plex is not connected: add it in Settings → Connections.',
    });
  }

  if (u.pathname === '/plex/recent') {
    const hours = Math.min(Math.max(Number(u.searchParams.get('hours')) || 24, 1), 24 * 14);
    try {
      const since = Date.now() - hours * 3600 * 1000;
      const items = (await recent()).filter((i) => i.addedAt >= since);
      return json(res, 200, { items });
    } catch (e) {
      console.warn('plex: recently added failed:', e.message);
      return json(res, 502, { error: e.message });
    }
  }

  if (u.pathname === '/plex/sessions') {
    try {
      return json(res, 200, { sessions: await sessions(), at: Date.now() });
    } catch (e) {
      console.warn('plex: sessions failed:', e.message);
      return json(res, 502, { error: e.message });
    }
  }

  if (u.pathname === '/plex/bandwidth') {
    const w = Number(u.searchParams.get('window'));
    if (![300, 900, 1800, 3600, 86400, 604800].includes(w)) return json(res, 400, { error: 'Unsupported window.' });
    try {
      return json(res, 200, await bandwidth(w));
    } catch (e) {
      console.warn('plex: bandwidth failed:', e.message);
      return json(res, 502, { error: e.message });
    }
  }

  if (u.pathname === '/plex/thumb') {
    const p = u.searchParams.get('p') || '';
    // only Plex's own artwork paths; nothing else can be fetched through here
    if (!/^\/library\/metadata\/\d+\/(thumb|art)\/\d+$/.test(p)) {
      return json(res, 400, { error: 'bad poster path' });
    }
    const w = Math.min(Math.max(Number(u.searchParams.get('w')) || 300, 60), 1280);
    try {
      const c = need();
      const t = new URL(c.url + '/photo/:/transcode');
      t.searchParams.set('url', p);
      t.searchParams.set('width', String(w));
      const ar = u.searchParams.get('ar');
      const h = ar === 'wide' ? w * 0.5625 : ar === 'square' ? w : w * 1.5;
      t.searchParams.set('height', String(Math.round(h)));
      t.searchParams.set('minSize', '1');
      const r = await fetch(t, {
        headers: { 'X-Plex-Token': c.token },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) return json(res, 502, { error: `Plex answered ${r.status}` });
      res.writeHead(200, {
        'Content-Type': r.headers.get('content-type') || 'image/jpeg',
        // a poster path changes when the artwork changes, so it can be kept a day
        'Cache-Control': 'private, max-age=86400',
      });
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    } catch (e) {
      return json(res, 502, { error: e.message });
    }
  }

  return json(res, 404, { error: 'not found' });
}
