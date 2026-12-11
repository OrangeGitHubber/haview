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
 *   GET /plex/thumb?p=<path>    → a poster, resized by Plex (the token never reaches the browser);
 *                                 &ar=wide (16:9 backdrop) or &ar=square (album art)
 *
 * Optional: set PLEX_URL (e.g. http://192.168.200.4:32400) and PLEX_TOKEN (or
 * PLEX_TOKEN_FILE) on the container. Without them the widget says how to set
 * it up and nothing else changes.
 */
import { readFileSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { clientForIp } from './unifi.mjs';
import { DATA } from './config-store.mjs';

const env = process.env;
const URL_BASE = (env.PLEX_URL || '').trim().replace(/\/+$/, '');

function token() {
  const direct = (env.PLEX_TOKEN || '').trim();
  if (direct) return direct;
  if (!env.PLEX_TOKEN_FILE) return '';
  try {
    return readFileSync(env.PLEX_TOKEN_FILE, 'utf8').trim();
  } catch {
    return '';
  }
}

if (URL_BASE || env.PLEX_TOKEN || env.PLEX_TOKEN_FILE) {
  if (!URL_BASE || !token()) {
    console.warn('plex: recently-added widget is half set up; it needs PLEX_URL and PLEX_TOKEN (or PLEX_TOKEN_FILE).');
  }
  if (URL_BASE && !/^https?:\/\//i.test(URL_BASE)) {
    console.warn(`plex: PLEX_URL should start with http:// or https:// (got ${URL_BASE}).`);
  }
}

export function isPlexConfigured() {
  return !!(URL_BASE && token());
}

/** the Plex API, JSON; throws with a short reason on failure */
async function plexGet(path, params = {}) {
  const u = new URL(URL_BASE + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  const r = await fetch(u, {
    headers: { Accept: 'application/json', 'X-Plex-Token': token() },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 401) throw new Error('Plex refused the token (401)');
  if (!r.ok) throw new Error(`Plex answered ${r.status}`);
  return r.json();
}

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
      if (x.machineId && k[x.machineId]?.name !== net) {
        k[x.machineId] = { name: net, at: Date.now() };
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
    const t = new URL(URL_BASE + '/status/sessions/terminate');
    t.searchParams.set('sessionId', s.sid);
    t.searchParams.set('reason', 'Stopped from the haview dashboard');
    const r = await fetch(t, {
      headers: { 'X-Plex-Token': token() },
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
      error: 'Plex is not set up: add PLEX_URL and PLEX_TOKEN to the haview container.',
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

  if (u.pathname === '/plex/thumb') {
    const p = u.searchParams.get('p') || '';
    // only Plex's own artwork paths; nothing else can be fetched through here
    if (!/^\/library\/metadata\/\d+\/(thumb|art)\/\d+$/.test(p)) {
      return json(res, 400, { error: 'bad poster path' });
    }
    const w = Math.min(Math.max(Number(u.searchParams.get('w')) || 300, 60), 1280);
    try {
      const t = new URL(URL_BASE + '/photo/:/transcode');
      t.searchParams.set('url', p);
      t.searchParams.set('width', String(w));
      const ar = u.searchParams.get('ar');
      const h = ar === 'wide' ? w * 0.5625 : ar === 'square' ? w : w * 1.5;
      t.searchParams.set('height', String(Math.round(h)));
      t.searchParams.set('minSize', '1');
      const r = await fetch(t, {
        headers: { 'X-Plex-Token': token() },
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
