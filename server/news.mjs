/**
 * News ticker bridge: the haview server fetches feeds for the News ticker
 * widget, because most news sites don't let a browser page read their feeds
 * directly (no CORS), and so a wall of TVs asks each site once per refresh,
 * not once per screen.
 *
 *   GET /news/feed?url=<feed>&ttl=<min>          → RSS / Atom / RDF headlines
 *   GET /news/fx?base=USD&symbols=ZAR,EUR&ttl=    → exchange rates (frankfurter.dev, ECB data)
 *   GET /news/crypto?ids=bitcoin&vs=usd&ttl=      → crypto prices (CoinGecko, no key)
 *   GET /news/youtube?channel=<UC… id | @handle | channel URL>&ttl=  → a channel's new videos
 *   GET /news/nws?point=<lat,lon>&ttl=            → active US weather alerts (api.weather.gov);
 *                                                   no point = Home Assistant's home location
 *
 * Every answer is { title?, items: [{ id, title, link, time, summary, from }] },
 * cached per request for ttl minutes (5–180), and the last good answer is kept
 * when a site is down ({ stale: true, error }).
 *
 * Feed addresses come from the browser, so this is a fetcher for any URL: it
 * only fetches http(s) from public addresses (the resolved IP is checked at
 * connect time, redirects included), never the LAN, Home Assistant or the
 * container itself, and stops at 3 MB / 20 s.
 */
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';
import { getConnection } from './config-store.mjs';

const UA = 'haview-news/1.0 (home dashboard feed reader)';
const MAX_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 4;
const MAX_ITEMS = 60;
const MAX_CACHE = 300;

/* ---------- public addresses only ---------- */

function v4Private(ip) {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) return v4Private(ip);
  if (v !== 6) return true;
  const s = ip.toLowerCase();
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return v4Private(mapped[1]);
  return (
    s === '::' ||
    s === '::1' ||
    s.startsWith('fc') ||
    s.startsWith('fd') ||
    /^fe[89ab]/.test(s) ||
    s.startsWith('ff') ||
    s.startsWith('::ffff:') ||
    s.startsWith('64:ff9b:')
  );
}

/** dns lookup that refuses private answers: checked when the socket connects,
    so a name can't resolve to a public IP for a check and a LAN IP for the fetch */
function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { all: true, family: options?.family || 0 }, (err, list) => {
    if (err) return cb(err);
    const ok = list.filter((a) => !isPrivateIp(a.address));
    if (!ok.length || ok.length !== list.length)
      return cb(Object.assign(new Error('not a public address'), { code: 'EPRIVATE' }));
    if (options?.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
}

function checkUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('Not a web address');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) addresses');
  if (u.username || u.password) throw new Error('Addresses with a login are not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivateIp(host)) throw new Error('Only public addresses');
  if (/^(localhost|.*\.local|.*\.home|.*\.lan|.*\.internal)$/i.test(host))
    throw new Error('Only public addresses');
  return u;
}

/** GET a public URL → { status, type, body: Buffer } */
function getOnce(u, accept) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(
      u,
      {
        lookup: safeLookup,
        headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' },
        timeout: TIMEOUT_MS,
      },
      (res) => {
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        let stream = res;
        if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        const chunks = [];
        let size = 0;
        stream.on('data', (c) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy();
            reject(new Error('Feed is too big'));
          } else chunks.push(c);
        });
        stream.on('end', () =>
          resolve({
            status: res.statusCode,
            location: res.headers.location,
            type: String(res.headers['content-type'] || ''),
            body: Buffer.concat(chunks),
          }),
        );
        stream.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('The site took too long')));
    req.on('error', (e) => reject(e.code === 'EPRIVATE' ? new Error('Only public addresses') : e));
  });
}

async function fetchPublic(raw, accept = '*/*') {
  let u = checkUrl(raw);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    let r;
    try {
      r = await getOnce(u, accept);
    } catch (e) {
      const m = e.message || '';
      if (/public|too big|too long/.test(m)) throw e;
      throw new Error(`Can't reach ${u.hostname}`);
    }
    if (r.status >= 300 && r.status < 400 && r.location) {
      u = checkUrl(new URL(r.location, u).href);
      continue;
    }
    if (r.status === 403 || r.status === 401)
      throw new Error(`${u.hostname} refuses feed readers (${r.status})`);
    if (r.status === 404) throw new Error(`No feed at that address (404)`);
    if (r.status < 200 || r.status >= 300) throw new Error(`${u.hostname} answered ${r.status}`);
    return r;
  }
  throw new Error('Too many redirects');
}

/* ---------- RSS / Atom ---------- */

const NAMED = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  eacute: 'é',
  egrave: 'è',
  euml: 'ë',
  ouml: 'ö',
  uuml: 'ü',
  auml: 'ä',
  copy: '©',
  reg: '®',
  trade: '™',
  bull: '•',
  laquo: '«',
  raquo: '»',
};

function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return String.fromCodePoint(n);
      } catch {
        return m;
      }
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

function unCdata(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  );
}

/** element text → plain text (CDATA, entities and any HTML inside removed) */
export function plain(s) {
  if (!s) return '';
  let t = decode(unCdata(s));
  t = t
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decode(t).replace(/\s+/g, ' ').trim();
}

function blocks(xml, tag) {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, 'gi');
  return [...xml.matchAll(re)].map((m) => m[1]);
}

/** first <name>…</name> (namespace prefix allowed when name has none) */
function field(block, names) {
  for (const n of names) {
    const tag = n.includes(':') ? n.replace(':', '\\:') : `(?:[\\w-]+:)?${n}`;
    const m = block.match(new RegExp(`<${tag}\\b[^>]*?(?<!/)>([\\s\\S]*?)</${tag}>`, 'i'));
    if (m && m[1].trim()) return m[1];
  }
  return '';
}

function attr(tagText, name) {
  const m = tagText.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? decode(m[2] ?? m[3] ?? '') : '';
}

function linkOf(block) {
  const rss = plain(field(block, ['link']));
  if (rss && /^https?:/i.test(rss)) return rss;
  const links = [...block.matchAll(/<(?:atom:)?link\b[^>]*>/gi)].map((m) => m[0]);
  const alt =
    links.find((l) => /rel\s*=\s*["']alternate["']/i.test(l)) ||
    links.find((l) => !/\brel\s*=/i.test(l)) ||
    links[0];
  const href = alt ? attr(alt, 'href') : '';
  if (href) return href;
  const guid = plain(field(block, ['guid']));
  return /^https?:/i.test(guid) ? guid : '';
}

function timeOf(block) {
  const raw = plain(
    field(block, ['pubDate', 'published', 'updated', 'dc:date', 'date', 'issued', 'a10:updated']),
  );
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t : null;
}

function safeLink(l) {
  try {
    const u = new URL(l);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

export function parseFeed(xml) {
  const head = xml.split(/<(?:[\w-]+:)?(?:item|entry)\b/i)[0] || '';
  const title = plain(field(head, ['title']));
  let raw = blocks(xml, 'item');
  if (!raw.length) raw = blocks(xml, 'entry');
  const items = raw.slice(0, 200).map((b, i) => {
    let t = plain(field(b, ['title']));
    const from = plain(field(b, ['source']));
    // Google News: "Headline - Publisher"
    if (from && t.endsWith(` - ${from}`)) t = t.slice(0, -(from.length + 3)).trim();
    const link = safeLink(linkOf(b));
    let summary = plain(field(b, ['summary', 'description', 'content', 'media:description']));
    if (summary === t || (from && summary.startsWith(t))) summary = '';
    if (summary.length > 400) summary = summary.slice(0, 397).replace(/\s+\S*$/, '') + '…';
    const id = plain(field(b, ['guid', 'id'])) || link || `${i}:${t}`;
    return { id, title: t, link, time: timeOf(b), summary, from };
  });
  return { title, items: items.filter((i) => i.title) };
}

function textOf(r) {
  const fromType = r.type.match(/charset=([\w-]+)/i)?.[1];
  const head = r.body.subarray(0, 200).toString('latin1');
  const fromXml = head.match(/encoding=["']([\w-]+)["']/i)?.[1];
  const label = (fromType || fromXml || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(label).decode(r.body);
  } catch {
    return r.body.toString('utf8');
  }
}

async function loadFeed(url) {
  const r = await fetchPublic(
    url,
    'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5',
  );
  const text = textOf(r);
  if (!/<(rss|feed|rdf:RDF|channel)\b/i.test(text.slice(0, 5000)))
    throw new Error('That address is a web page, not a feed');
  const f = parseFeed(text);
  return { title: f.title, items: newestFirst(f.items).slice(0, MAX_ITEMS) };
}

function newestFirst(items) {
  return [...items].sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
}

/* ---------- quotes ---------- */

function fmtNum(v) {
  const a = Math.abs(v);
  const digits = a >= 1000 ? 0 : a >= 1 ? 2 : 4;
  return v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtChange(pct) {
  if (!Number.isFinite(pct)) return '';
  const arrow = pct > 0.005 ? '▲' : pct < -0.005 ? '▼' : '■';
  return ` ${arrow} ${Math.abs(pct).toFixed(2)}%`;
}

async function jsonPublic(url) {
  const r = await fetchPublic(url, 'application/json');
  try {
    return JSON.parse(r.body.toString('utf8'));
  } catch {
    throw new Error('Bad answer from the price service');
  }
}

async function loadFx(base, symbols) {
  const start = new Date(Date.now() - 10 * 86400e3).toISOString().slice(0, 10);
  const j = await jsonPublic(
    `https://api.frankfurter.dev/v1/${start}..?base=${base}&symbols=${symbols.join(',')}`,
  );
  const dates = Object.keys(j.rates || {}).sort();
  const last = j.rates?.[dates.at(-1)];
  const prev = j.rates?.[dates.at(-2)];
  if (!last) throw new Error('No rates for those currencies');
  const time = Date.parse(`${dates.at(-1)}T16:00:00Z`);
  return {
    title: 'Exchange rates',
    items: symbols
      .filter((s) => typeof last[s] === 'number')
      .map((s) => {
        const ch = prev?.[s] ? ((last[s] - prev[s]) / prev[s]) * 100 : NaN;
        return {
          id: `fx:${base}${s}`,
          title: `${base}/${s} ${fmtNum(last[s])}${fmtChange(ch)}`,
          link: '',
          time,
          summary: `1 ${base} = ${last[s]} ${s} (European Central Bank reference rate, ${dates.at(-1)}).`,
          from: 'ECB',
          quote: true,
        };
      }),
  };
}

const COIN_NAMES = { bitcoin: 'Bitcoin', ethereum: 'Ethereum', solana: 'Solana' };

async function loadCrypto(ids, vs) {
  const j = await jsonPublic(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=${vs}&include_24hr_change=true&include_last_updated_at=true`,
  );
  const items = ids
    .filter((id) => typeof j[id]?.[vs] === 'number')
    .map((id) => {
      const name =
        COIN_NAMES[id] || id.replace(/(^|-)(\w)/g, (_, d, c) => (d ? ' ' : '') + c.toUpperCase());
      const p = j[id];
      return {
        id: `crypto:${id}`,
        title: `${name} ${vs.toUpperCase()} ${fmtNum(p[vs])}${fmtChange(p[`${vs}_24h_change`])}`,
        link: `https://www.coingecko.com/en/coins/${id}`,
        time: p.last_updated_at ? p.last_updated_at * 1000 : Date.now(),
        summary: `Change over the last 24 hours. Prices from CoinGecko.`,
        from: 'CoinGecko',
        quote: true,
      };
    });
  if (!items.length) throw new Error('No prices for those coins');
  return { title: 'Crypto', items };
}

/* ---------- YouTube ---------- */

const ytIds = new Map(); // @handle → UC… id (never changes)

async function youtubeId(channel) {
  const c = channel.trim();
  const direct = c.match(/(?:^|\/channel\/)(UC[\w-]{22})(?:$|[/?#])/);
  if (direct) return direct[1];
  const handle = c.match(/(?:^|youtube\.com\/)(@[\w.-]{3,40})(?:$|[/?#])/)?.[1];
  if (!handle) throw new Error('Enter a channel link, @handle or channel id (UC…)');
  if (ytIds.has(handle)) return ytIds.get(handle);
  const r = await fetchPublic(`https://www.youtube.com/${handle}`, 'text/html');
  const html = r.body.toString('utf8');
  // the page lists other (featured) channels too: only the page's own id counts
  const id =
    html.match(
      /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    )?.[1] ||
    html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ||
    html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/)?.[1];
  if (!id) throw new Error(`Can't find the channel ${handle}`);
  ytIds.set(handle, id);
  return id;
}

async function loadYoutube(channel) {
  const id = await youtubeId(channel);
  return loadFeed(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
}

/* ---------- weather alerts ---------- */

async function homePoint() {
  const c = await getConnection();
  if (!c) throw new Error('Home Assistant is not connected, so enter a location');
  let j;
  try {
    const r = await fetch(`${c.hassUrl}/api/config`, {
      headers: { Authorization: `Bearer ${c.token}` },
      signal: AbortSignal.timeout(8000),
    });
    j = await r.json();
  } catch {
    throw new Error("Can't read the home location from Home Assistant");
  }
  if (typeof j.latitude !== 'number' || typeof j.longitude !== 'number')
    throw new Error('Home Assistant has no home location');
  return `${j.latitude.toFixed(4)},${j.longitude.toFixed(4)}`;
}

async function loadNws(point) {
  const p = point || (await homePoint());
  const r = await fetchPublic(
    `https://api.weather.gov/alerts/active.atom?point=${p}`,
    'application/atom+xml',
  );
  const text = textOf(r);
  const f = parseFeed(text);
  // severity per entry, so a warning reads as one
  const sev = blocks(text, 'entry').map((b) => plain(field(b, ['cap:severity'])));
  return {
    title: 'Weather alerts',
    items: f.items.map((i, n) => ({
      ...i,
      from: 'NWS',
      severity: sev[n] || '',
      // alerts are news until they expire, whenever they were issued
      time: i.time ?? Date.now(),
    })),
  };
}

/* ---------- cache ---------- */

const cache = new Map(); // key → { at, ttl, data, error }
const inflight = new Map();

function ttlOf(q) {
  const n = Number(q.get('ttl'));
  return (Number.isFinite(n) ? Math.min(Math.max(n, 5), 180) : 15) * 60e3;
}

async function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    let entry;
    try {
      entry = { at: Date.now(), data: await load() };
    } catch (e) {
      // keep the last good copy and try again in 5 min; with nothing to show, in 1 min
      const retry = hit?.data ? 5 * 60e3 : 60e3;
      entry = {
        at: Date.now() - Math.max(0, ttl - retry),
        data: hit?.data ?? null,
        error: e.message || 'failed',
      };
    }
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    return entry;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function list(v, re, max) {
  const out = String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!out.length || out.length > max || !out.every((s) => re.test(s))) return null;
  return [...new Set(out)];
}

export async function handleNews(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams;
  const ttl = ttlOf(q);
  let key;
  let load;

  if (u.pathname === '/news/feed') {
    const url = q.get('url') || '';
    try {
      checkUrl(url);
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
    key = `feed:${url}`;
    load = () => loadFeed(url);
  } else if (u.pathname === '/news/fx') {
    const base = String(q.get('base') || 'USD').toUpperCase();
    const symbols = list(String(q.get('symbols') || '').toUpperCase(), /^[A-Z]{3}$/, 12);
    if (!/^[A-Z]{3}$/.test(base) || !symbols)
      return json(res, 400, { error: 'Currencies are 3-letter codes, like USD or ZAR' });
    key = `fx:${base}:${symbols.join(',')}`;
    load = () => loadFx(base, symbols);
  } else if (u.pathname === '/news/crypto') {
    const ids = list(String(q.get('ids') || '').toLowerCase(), /^[a-z0-9-]{1,40}$/, 12);
    const vs = String(q.get('vs') || 'usd').toLowerCase();
    if (!ids || !/^[a-z]{3,5}$/.test(vs))
      return json(res, 400, { error: 'Coins are CoinGecko ids, like bitcoin or ethereum' });
    key = `crypto:${ids.join(',')}:${vs}`;
    load = () => loadCrypto(ids, vs);
  } else if (u.pathname === '/news/youtube') {
    const channel = String(q.get('channel') || '').slice(0, 200);
    if (!channel) return json(res, 400, { error: 'Enter a channel' });
    key = `yt:${channel}`;
    load = () => loadYoutube(channel);
  } else if (u.pathname === '/news/nws') {
    const raw = String(q.get('point') || '').replace(/\s+/g, '');
    let point = '';
    if (raw) {
      const m = raw.match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);
      if (!m) return json(res, 400, { error: 'Location is latitude,longitude, like 40.71,-74.00' });
      point = `${Number(m[1]).toFixed(4)},${Number(m[2]).toFixed(4)}`;
    }
    key = `nws:${point || 'home'}`;
    load = () => loadNws(point);
  } else {
    return json(res, 404, { error: 'not found' });
  }

  const e = await cached(key, ttl, load);
  if (!e.data) return json(res, 502, { error: e.error || 'failed' });
  return json(res, 200, {
    ...e.data,
    fetchedAt: e.at,
    ...(e.error ? { stale: true, error: e.error } : {}),
  });
}
