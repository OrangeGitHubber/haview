/**
 * Plex bridge for the "Recently added" widget.
 *
 *   GET /plex/status            → { configured }
 *   GET /plex/recent?hours=24   → { items: [...] } movies and episodes added in the window, newest first
 *   GET /plex/thumb?p=<path>    → a poster, resized by Plex (the token never reaches the browser)
 *
 * Optional: set PLEX_URL (e.g. http://192.168.200.4:32400) and PLEX_TOKEN (or
 * PLEX_TOKEN_FILE) on the container. Without them the widget says how to set
 * it up and nothing else changes.
 */
import { readFileSync } from 'node:fs';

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

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export async function handlePlex(req, res) {
  const u = new URL(req.url || '/', 'http://x');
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

  if (u.pathname === '/plex/thumb') {
    const p = u.searchParams.get('p') || '';
    // only Plex's own artwork paths; nothing else can be fetched through here
    if (!/^\/library\/metadata\/\d+\/(thumb|art)\/\d+$/.test(p)) {
      return json(res, 400, { error: 'bad poster path' });
    }
    const w = Math.min(Math.max(Number(u.searchParams.get('w')) || 300, 60), 800);
    try {
      const t = new URL(URL_BASE + '/photo/:/transcode');
      t.searchParams.set('url', p);
      t.searchParams.set('width', String(w));
      t.searchParams.set('height', String(Math.round(w * 1.5)));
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
