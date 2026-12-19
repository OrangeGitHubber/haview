/**
 * UniFi Network bridge for the "Traffic matrix" tile.
 *
 *   GET  /unifi/status          → { configured, canBlock, namesFromApiKey }
 *   GET  /unifi/traffic?window=&names=mac,mac → per-device × per-app usage for the window
 *                                  (+ UniFi names and first/last seen for the listed MACs and
 *                                  every client in the window, even with no traffic, and a
 *                                  picture from UniFi's device catalogue where one fits)
 *   GET  /unifi/live            → current down/up rate per online device
 *   POST /unifi/block           → { mac, appId, block } turn a per-device app block on/off
 *   POST /unifi/block-device    → { mac, block } turn "block all internet" for a device on/off
 *                                  (both reconnect the device's Wi-Fi after a change, see reconnectSoon)
 *   POST /unifi/unlock          → { pin } → { token, until }: same as /config/pin/unlock (pin.mjs)
 *   POST /unifi/lock            → drop the unlock token early
 *
 * Reads use one local UniFi account: Settings → Connections, or UNIFI_* in the container.
 * Blocks are UniFi zone firewall policies this module creates itself; it only
 * ever edits policies whose name starts with POLICY_PREFIX, so rules made in
 * the UniFi UI are never touched. Blocking is limited to TRAFFIC_BLOCK_EMAILS.
 *
 * App IDs: the controller reports (category, application) pairs. Firewall
 * policies use one "compound" ID = category * 65536 + application, which is
 * what this module uses everywhere.
 */
import https from 'node:https';
import { getSession } from './auth.mjs';
import { pinRequired, isUnlocked, tryUnlock, dropUnlock } from './pin.mjs';
import { recordChange, registerScreenNamer } from './history.mjs';
import { pictureOf, setKnownDevices } from './devicePictures.mjs';
import {
  registerTest,
  onConnectionChange,
  getConnectionConfig,
  isComplete,
  reportStatus,
} from './connections.mjs';

const env = process.env;

/** the connection (Settings → Connections or UNIFI_* in the container), cleaned up */
function conf() {
  const c = getConnectionConfig('unifi');
  if (!isComplete('unifi', c)) return null;
  const raw = String(c.url).trim().replace(/\/+$/, '');
  return {
    id: c.id,
    // "192.168.1.1" is fine too: the console only speaks HTTPS
    host: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`,
    site: String(c.site || 'default').trim() || 'default',
    username: String(c.username).trim(),
    password: String(c.password),
    apiKey: c.apiKey ? String(c.apiKey) : '',
    verifyTls: c.verifyTls === true,
  };
}

function need() {
  const c = conf();
  if (!c) throw new UnifiError('UniFi is not connected: add it in Settings → Connections.', 503);
  return c;
}

const agents = {
  true: new https.Agent({ rejectUnauthorized: true, keepAlive: true }),
  false: new https.Agent({ rejectUnauthorized: false, keepAlive: true }),
};

export const POLICY_PREFIX = 'haview: ';
const UNIDENTIFIED = 255 * 65536 + 65535;

/** windows the tile may ask for, in seconds */
const WINDOWS = new Set([300, 900, 1800, 3600, 21600, 86400, 604800]);

const MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;

/**
 * Names known without the Network API key: taken from the app IDs in this
 * site's own hand-made firewall rules. The API key (when set) adds more, and
 * the tile lets the user rename anything.
 */
const BUILTIN_APP_NAMES = {
  [4 * 65536 + 112]: 'YouTube',
  [4 * 65536 + 248]: 'TikTok',
  [4 * 65536 + 130]: 'Spotify',
  [24 * 65536 + 158]: 'Instagram',
  [UNIDENTIFIED]: 'Unidentified',
};
const BUILTIN_CATEGORY_NAMES = {
  4: 'Media streaming',
  8: 'Online games',
  11: 'VPN & proxies',
  24: 'Social media',
  255: 'Unidentified',
};

// one-time hints in the container log for common setup mistakes
{
  const allowed = String(env.ALLOWED_GOOGLE_EMAILS || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  for (const e of String(env.TRAFFIC_BLOCK_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    if (allowed.length && !allowed.includes(e)) {
      console.warn(`unifi: ${e} is in TRAFFIC_BLOCK_EMAILS but not in ALLOWED_GOOGLE_EMAILS, so it can't sign in to block.`);
    }
  }
}

export function isUnifiConfigured() {
  return !!conf();
}

function blockEmails() {
  return String(env.TRAFFIC_BLOCK_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/* ---------- PIN gate for changes: one PIN for blocks and settings (pin.mjs) ---------- */

async function canBlock(req) {
  const s = await getSession(req);
  return !!s && blockEmails().includes(String(s.email).toLowerCase());
}

/* ---------- HTTP to the controller ---------- */

function rawRequest(method, path, { body, headers = {} } = {}, c = need()) {
  return new Promise((resolve, reject) => {
    const url = new URL(c.host + path);
    const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = https.request(
      url,
      {
        method,
        agent: agents[c.verifyTls],
        timeout: 20000,
        headers: {
          Accept: 'application/json',
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode || 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }),
        );
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (e) => reject(new UnifiError(explainNetworkError(e, c), 504)));
    if (data) req.write(data);
    req.end();
  });
}

/** Turn a socket/TLS error into a message that says what to check. */
function explainNetworkError(e, c) {
  const code = e && e.code ? String(e.code) : '';
  const where = `UniFi at ${c.host}`;
  const firewall =
    "Check that this container's network may reach the UniFi console on TCP 443 " +
    '(UniFi firewall / VLAN rules; see docs/traffic-matrix.md → Network access).';
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET') return `No answer from ${where}. ${firewall}`;
  if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return `Can't connect to ${where} (${code}). ${firewall}`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Can't find the host ${new URL(c.host).hostname}.`;
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(code)) {
    return `${where} has a certificate this container doesn't trust (${code}). Turn off "Check the certificate" for a console with its own (self-signed) certificate.`;
  }
  return `Request to ${where} failed${code ? ` (${code})` : ''}.`;
}

class UnifiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

let session = null; // { cookie, csrf }
let loginInFlight = null;

/** log in as the connection's account; → { cookie, csrf } */
async function loginAs(c) {
  const r = await rawRequest(
    'POST',
    '/api/auth/login',
    { body: { username: c.username, password: c.password, rememberMe: true } },
    c,
  );
  if (r.status >= 300 && r.status < 400)
    throw new UnifiError(
      `${c.host} redirects somewhere else. Enter the console's own address.`,
      502,
    );
  if (r.status !== 200) {
    throw new UnifiError(
      r.status === 401 || r.status === 403
        ? `UniFi rejected the login for "${c.username}". Check the username and password, and that it is a local account without two-factor (MFA).`
        : r.status === 429
          ? 'UniFi is rate-limiting logins (too many attempts). Wait a few minutes.'
          : `UniFi login failed (${r.status}). Is ${c.host} the UniFi console (e.g. https://192.168.1.1)?`,
      502,
    );
  }
  const setCookie = r.headers['set-cookie'] || [];
  return {
    cookie: setCookie.map((x) => x.split(';')[0]).join('; '),
    csrf: String(r.headers['x-csrf-token'] || ''),
  };
}

async function login() {
  if (loginInFlight) return loginInFlight;
  const c = need();
  loginInFlight = (async () => {
    try {
      session = await loginAs(c);
      reportStatus('unifi', c.id, { ok: true });
    } catch (e) {
      session = null;
      reportStatus('unifi', c.id, { ok: false, error: e.message });
      throw e;
    }
  })();
  try {
    await loginInFlight;
  } finally {
    loginInFlight = null;
  }
}

/** JSON request with the session cookie; logs in (again) on demand. */
async function api(method, path, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!session) await login();
    const headers = { Cookie: session.cookie };
    if (method !== 'GET' && session.csrf) headers['X-CSRF-Token'] = session.csrf;
    const r = await rawRequest(method, path, { body, headers });
    if (r.headers['x-updated-csrf-token']) session.csrf = String(r.headers['x-updated-csrf-token']);
    if (r.status === 401 && attempt === 0) {
      session = null;
      continue;
    }
    if (r.status < 200 || r.status >= 300) {
      throw new UnifiError(`UniFi ${method} ${path.split('?')[0]} returned ${r.status}.`, 502);
    }
    try {
      return r.text ? JSON.parse(r.text) : null;
    } catch {
      throw new UnifiError('UniFi sent a reply that is not JSON.', 502);
    }
  }
  throw new UnifiError('UniFi login expired and could not be renewed.', 502);
}

const v2 = (p, c = need()) => `/proxy/network/v2/api/site/${encodeURIComponent(c.site)}${p}`;
const v1 = (p, c = need()) => `/proxy/network/api/s/${encodeURIComponent(c.site)}${p}`;

/* ---------- small TTL cache ---------- */

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  if (hit && hit.pending) return hit.pending;
  const pending = fn();
  cache.set(key, { until: 0, pending });
  try {
    const value = await pending;
    cache.set(key, { until: Date.now() + ttlMs, value });
    return value;
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}
const forget = (key) => cache.delete(key);

// a changed console or account starts a new session and forgets what it read
onConnectionChange('unifi', () => {
  session = null;
  cache.clear();
});

/**
 * Settings → Connections: log in with what was typed, see what the account
 * may do, and check the API key. Nothing is kept from it.
 */
registerTest('unifi', async (raw) => {
  const r0 = String(raw.url).trim().replace(/\/+$/, '');
  const c = {
    host: /^https?:\/\//i.test(r0) ? r0 : `https://${r0}`,
    site: String(raw.site || 'default').trim() || 'default',
    username: String(raw.username).trim(),
    password: String(raw.password),
    apiKey: raw.apiKey ? String(raw.apiKey) : '',
    verifyTls: raw.verifyTls === true,
  };
  const s = await loginAs(c);
  const self = await rawRequest('GET', v1('/self', c), { headers: { Cookie: s.cookie } }, c);
  if (self.status === 404 || self.status === 400)
    throw new Error(`UniFi has no site "${c.site}". Leave Site empty for the default site.`);
  if (self.status !== 200) throw new Error(`UniFi answered ${self.status} for this account.`);
  let role = '';
  try {
    role = String(JSON.parse(self.text)?.data?.[0]?.site_role ?? '');
  } catch {
    /* unknown role */
  }
  const features = [
    { name: 'Traffic and devices', ok: true },
    {
      name: 'Blocking apps',
      ok: role === 'admin',
      note:
        role === 'admin' ? undefined : 'This account is view-only, so the FW tile can only look.',
    },
  ];
  if (c.apiKey) {
    try {
      await integrationPages('dpi/categories', c);
      features.push({ name: 'App names', ok: true });
    } catch (e) {
      throw new Error(e.message.replace('; apps will show as numbers', ''));
    }
  } else
    features.push({
      name: 'App names',
      ok: false,
      note: 'Add a Network API key to see app names instead of numbers.',
    });
  return {
    ok: true,
    summary: `Signed in as ${c.username}${role ? ` (${role})` : ''}.`,
    features,
  };
});

/* ---------- app / category names ---------- */

async function integrationPages(kind, c = need()) {
  const key = c.apiKey;
  const out = [];
  for (let offset = 0; offset < 20000; offset += 200) {
    const r = await rawRequest(
      'GET',
      `/proxy/network/integration/v1/${kind}?offset=${offset}&limit=200`,
      { headers: { 'X-API-Key': key } },
      c,
    );
    if (r.status !== 200) {
      if (offset === 0) {
        throw new Error(
          r.status === 401 || r.status === 403
            ? `UniFi rejected the Network API key (${r.status}); apps will show as numbers. Create a new key under UniFi Settings → Control Plane → Integrations.`
            : `UniFi integration API returned ${r.status} for ${kind}.`,
        );
      }
      break;
    }
    const page = JSON.parse(r.text);
    const data = Array.isArray(page.data) ? page.data : [];
    out.push(...data);
    if (data.length < 200) break;
  }
  return out;
}

/** { apps: {compoundId: name}, cats: {catId: name}, fromApiKey } — cached 12 h */
function names() {
  return cached('names', 12 * 3600 * 1000, async () => {
    const apps = { ...BUILTIN_APP_NAMES };
    const cats = { ...BUILTIN_CATEGORY_NAMES };
    let fromApiKey = false;
    if (need().apiKey) {
      try {
        for (const a of await integrationPages('dpi/applications')) {
          if (Number.isFinite(Number(a.id)) && a.name) apps[Number(a.id)] = String(a.name);
        }
        for (const c of await integrationPages('dpi/categories')) {
          if (Number.isFinite(Number(c.id)) && c.name) cats[Number(c.id)] = String(c.name);
        }
        fromApiKey = true;
      } catch (e) {
        console.warn('unifi:', e.message);
      }
    }
    return { apps, cats, fromApiKey };
  });
}

/* ---------- reads ---------- */

function trafficWindow(seconds) {
  return cached(`traffic:${seconds}`, Math.min(60000, Math.max(20000, seconds * 100)), async () => {
    const end = Date.now();
    const start = end - seconds * 1000;
    const t = await api(
      'GET',
      v2(`/traffic?start=${start}&end=${end}&includeTrafficUsage=true&includeUnidentified=true`),
    );
    return { start, end, raw: t || {} };
  });
}

/** online clients: mac → { down, up, networkId, name } (bytes/s), cached 10 s */
function onlineClients() {
  return cached('sta', 10000, async () => {
    const r = await api('GET', v1('/stat/sta'));
    const out = {};
    for (const s of (r && r.data) || []) {
      if (!s || !s.mac) continue;
      out[String(s.mac).toLowerCase()] = {
        // UniFi counts from the network side: tx = to the client (download)
        down: Math.round(Number(s['tx_bytes-r']) || 0),
        up: Math.round(Number(s['rx_bytes-r']) || 0),
        networkId: s.network_id || s.last_connection_network_id || '',
        name: s.name || s.hostname || '',
        ip: s.ip || '',
        wired: !!s.is_wired,
        // for the device picture (devicePictures.mjs)
        clues: {
          name: s.name || '',
          hostname: s.hostname || '',
          maker: s.oui || '',
          guess: s.dev_id,
          picked: s.dev_id_override,
        },
      };
    }
    return out;
  });
}

/** the online client at this IP: { name, mac }, or null (not set up, not
    found, or UniFi unreachable). Used to name and find Plex players. */
export async function clientForIp(ip) {
  if (!ip || !isUnifiConfigured()) return null;
  try {
    for (const [mac, c] of Object.entries(await onlineClients()))
      if (c.ip === ip) return { name: c.name, mac };
  } catch {
    /* UniFi down: the caller falls back */
  }
  return null;
}

/** MAC of the client UniFi knows by this name (online or not; the most
    recently seen one if several share it), or null. Matching ignores case
    and a trailing "(WiFi)" style link type. Used to tie Plex players that
    were named before haview remembered their MAC. */
export async function macForName(name) {
  const want = tidyName(name);
  if (!want || !isUnifiConfigured()) return null;
  try {
    let best = null;
    for (const [mac, c] of Object.entries(await knownClients()))
      if (tidyName(c.name) === want && (!best || c.last > best.last)) best = { mac, last: c.last };
    return best?.mac ?? null;
  } catch {
    return null;
  }
}

const tidyName = (n) =>
  String(n || '')
    .replace(/\s*\((?:wi-?fi|wired|lan|ethernet|wlan|5g|2\.4g)\)\s*$/i, '')
    .trim()
    .toLowerCase();

/** every client UniFi knows (online or not): mac → { name, first, last },
    cached 10 min. The traffic report only names clients with traffic in the
    window, so a chosen device that was quiet would otherwise show as its MAC.
    first / last = UniFi's first_seen / last_seen (unix seconds). */
function knownClients() {
  return cached('users', 10 * 60000, async () => {
    const r = await api('GET', v1('/rest/user'));
    const out = {};
    for (const u of (r && r.data) || []) {
      if (!u || !u.mac) continue;
      out[String(u.mac).toLowerCase()] = {
        name: String(u.name || u.hostname || ''),
        first: Number(u.first_seen) || 0,
        last: Number(u.last_seen) || 0,
        // UniFi's device fingerprint (family / category ids), when it has one
        fam: Number(u.dev_family) || 0,
        cat: Number(u.dev_cat) || 0,
        clues: {
          name: String(u.name || ''),
          hostname: String(u.hostname || ''),
          maker: String(u.oui || ''),
          guess: u.dev_id,
          picked: u.dev_id_override,
        },
      };
    }
    return out;
  });
}

/** UniFi's device catalogue (id → name) for the device pictures, once a day.
    Nothing depends on it: without it only hand-picked pictures show. */
function catalogue() {
  return cached('fingerprints', 24 * 3600e3, async () => {
    const r = await api('GET', '/proxy/network/v2/api/fingerprint_devices/0');
    if (!r || typeof r.dev_ids !== 'object') throw new UnifiError('No device catalogue from UniFi.', 502);
    setKnownDevices(r.dev_ids);
    return true;
  });
}

function policies() {
  return cached('policies', 15000, async () => {
    const p = await api('GET', v2('/firewall-policies'));
    return Array.isArray(p) ? p : [];
  });
}

function zones() {
  return cached('zones', 10 * 60000, async () => {
    const z = await api('GET', v2('/firewall/zone'));
    return Array.isArray(z) ? z : [];
  });
}

function isHaviewPolicy(p) {
  return (
    p &&
    typeof p.name === 'string' &&
    p.name.startsWith(POLICY_PREFIX) &&
    p.source?.matching_target === 'CLIENT' &&
    Array.isArray(p.source.client_macs) &&
    p.source.client_macs.length === 1 &&
    p.destination?.matching_target === 'APP' &&
    Array.isArray(p.destination.app_ids) &&
    p.destination.app_ids.length === 1
  );
}

/** a haview "block all internet for one device" policy */
function isHaviewDevicePolicy(p) {
  return (
    p &&
    typeof p.name === 'string' &&
    p.name.startsWith(POLICY_PREFIX) &&
    p.source?.matching_target === 'CLIENT' &&
    Array.isArray(p.source.client_macs) &&
    p.source.client_macs.length === 1 &&
    p.destination?.matching_target === 'ANY'
  );
}

/**
 * A UniFi schedule → when the rule runs, for the tile to show: start and end
 * as "HH:MM" (the gateway's local time; end before start = past midnight),
 * the weekdays (missing = every day) and, for one-off or date-range
 * schedules, the dates. undefined for rules that always apply.
 */
function scheduleOf(s) {
  if (!s || !s.mode || s.mode === 'ALWAYS') return undefined;
  const hhmm = (t) => (/^\d{1,2}:\d{2}$/.test(String(t ?? '')) ? String(t) : '');
  const w = { allDay: !!s.time_all_day || !hhmm(s.time_range_start) || !hhmm(s.time_range_end) };
  if (!w.allDay) {
    w.start = hhmm(s.time_range_start);
    w.end = hhmm(s.time_range_end);
  }
  if (s.mode === 'EVERY_WEEK' || s.mode === 'CUSTOM') {
    const days = [...new Set((Array.isArray(s.repeat_on_days) ? s.repeat_on_days : []).map((d) => String(d).slice(0, 3).toLowerCase()))];
    if (days.length && days.length < 7) w.days = days;
  }
  // dates only mean something in these two modes (the others keep old ones)
  if (s.mode === 'ONE_TIME_ONLY' && s.date) w.on = String(s.date);
  if (s.mode === 'CUSTOM') {
    if (s.date_start) w.from = String(s.date_start);
    if (s.date_end) w.to = String(s.date_end);
  }
  return w;
}

/**
 * Hand-made rules that block a whole device (source includes its MAC,
 * destination ANY, action BLOCK/REJECT), e.g. "XXX BLOCK devices
 * completely to EXTERNAL XXX". Shown read-only on the device dialog.
 */
function otherDeviceRulesFor(all, mac) {
  const hits = [];
  for (const p of all) {
    if (!p || !p.enabled || p.predefined || isHaviewDevicePolicy(p) || isHaviewPolicy(p)) continue;
    if (p.action !== 'BLOCK' && p.action !== 'REJECT') continue;
    const s = p.source || {};
    const d = p.destination || {};
    const mine =
      s.matching_target === 'CLIENT' && (s.client_macs || []).map((m) => String(m).toLowerCase()).includes(mac);
    if (mine && d.matching_target === 'ANY') {
      const when = scheduleOf(p.schedule);
      hits.push({ name: p.name, action: 'block', index: p.index ?? 0, scheduled: !!when, ...(when ? { when } : {}) });
    }
  }
  return hits;
}

/**
 * Hand-made UniFi rules that already decide (client, app): an enabled BLOCK or
 * ALLOW whose source is this client (by MAC), its network, or anything, and
 * whose destination is this app or its category. Shown read-only on the tile.
 */
function otherRulesFor(all, mac, networkId, appId) {
  const cat = Math.floor(appId / 65536);
  const hits = [];
  for (const p of all) {
    if (!p || !p.enabled || p.predefined || isHaviewPolicy(p)) continue;
    if (p.action !== 'BLOCK' && p.action !== 'REJECT' && p.action !== 'ALLOW') continue;
    const s = p.source || {};
    const d = p.destination || {};
    const srcHit =
      (s.matching_target === 'CLIENT' && (s.client_macs || []).map((m) => String(m).toLowerCase()).includes(mac)) ||
      (s.matching_target === 'NETWORK' && networkId && (s.network_ids || []).includes(networkId)) ||
      s.matching_target === 'ANY';
    const dstHit =
      (d.matching_target === 'APP' && (d.app_ids || []).includes(appId)) ||
      (d.matching_target === 'APP_CATEGORY' && (d.app_category_ids || []).includes(cat));
    if (srcHit && dstHit) {
      // only active at certain times (UniFi schedule), not always
      const when = scheduleOf(p.schedule);
      hits.push({
        name: p.name,
        action: p.action === 'ALLOW' ? 'allow' : 'block',
        index: p.index ?? 0,
        scheduled: !!when,
        ...(when ? { when } : {}),
      });
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

async function buildTraffic(seconds) {
  const [{ start, end, raw }, nm, pols, online, known] = await Promise.all([
    trafficWindow(seconds),
    names(),
    policies(),
    onlineClients().catch(() => ({})),
    knownClients().catch(() => ({})),
  ]);

  const appTotals = new Map();
  const clients = [];
  for (const entry of raw.client_usage_by_app || []) {
    const c = entry.client || {};
    const mac = String(c.mac || '').toLowerCase();
    if (!MAC_RE.test(mac)) continue;
    const usage = [];
    let total = 0;
    let downTotal = 0;
    let upTotal = 0;
    for (const u of entry.usage_by_app || []) {
      const id = (Number(u.category) || 0) * 65536 + (Number(u.application) || 0);
      const down = Number(u.bytes_received) || 0;
      const up = Number(u.bytes_transmitted) || 0;
      if (down + up === 0) continue;
      usage.push([id, down, up]);
      total += down + up;
      downTotal += down;
      upTotal += up;
      appTotals.set(id, (appTotals.get(id) || 0) + down + up);
    }
    if (total === 0) continue;
    clients.push({
      mac,
      name: String(c.name || c.hostname || mac),
      wired: !!c.is_wired,
      total,
      down: downTotal,
      up: upTotal,
      usage,
    });
  }
  clients.sort((a, b) => b.total - a.total);

  const apps = [...appTotals.entries()]
    .map(([id, total]) => {
      const cat = Math.floor(id / 65536);
      return {
        id,
        cat,
        app: id % 65536,
        name: nm.apps[id] || null,
        catName: nm.cats[cat] || null,
        total,
      };
    })
    .sort((a, b) => b.total - a.total);

  const haviewBlocks = pols.filter(isHaviewPolicy).map((p) => ({
    policyId: p._id,
    mac: String(p.source.client_macs[0]).toLowerCase(),
    appId: Number(p.destination.app_ids[0]),
    enabled: !!p.enabled,
  }));

  // hand-made rules per visible (client, app) cell
  const otherRules = {};
  for (const c of clients) {
    const net = online[c.mac]?.networkId || '';
    for (const [id] of c.usage) {
      const hits = otherRulesFor(pols, c.mac, net, id);
      if (hits.length) otherRules[`${c.mac}|${id}`] = hits;
    }
  }

  const deviceBlocks = pols.filter(isHaviewDevicePolicy).map((p) => ({
    policyId: p._id,
    mac: String(p.source.client_macs[0]).toLowerCase(),
    enabled: !!p.enabled,
  }));
  const otherDeviceRules = {};
  for (const c of clients) {
    const hits = otherDeviceRulesFor(pols, c.mac);
    if (hits.length) otherDeviceRules[c.mac] = hits;
  }

  return {
    start,
    end,
    clients,
    apps,
    blocks: haviewBlocks,
    deviceBlocks,
    otherRules,
    otherDeviceRules,
    namesFromApiKey: nm.fromApiKey,
    known,
    online,
  };
}

/** name + first / last seen for one MAC; online clients are "seen" now */
function deviceInfo(mac, known, online) {
  const k = known[mac];
  const o = online[mac];
  const name = (o && o.name) || (k && k.name) || '';
  if (!k && !o) return null;
  return {
    name,
    first: (k && k.first) || 0,
    last: o ? Math.floor(Date.now() / 1000) : (k && k.last) || 0,
    online: !!o,
    fam: (k && k.fam) || 0,
    cat: (k && k.cat) || 0,
  };
}

/* ---------- block / unblock ---------- */

async function clientNetworkId(mac) {
  const online = await onlineClients();
  if (online[mac]?.networkId) return online[mac].networkId;
  const r = await api('GET', v1(`/stat/user/${mac}`));
  const u = (r && r.data && r.data[0]) || {};
  return u.network_id || u.last_connection_network_id || '';
}

async function clientName(mac) {
  const online = await onlineClients().catch(() => ({}));
  if (online[mac]?.name) return online[mac].name;
  try {
    const r = await api('GET', v1(`/stat/user/${mac}`));
    const u = (r && r.data && r.data[0]) || {};
    return u.name || u.hostname || mac;
  } catch {
    return mac;
  }
}

/** time for the gateway to apply a changed rule before the device comes back */
const RECONNECT_DELAY_MS = 4000;
/** mac → timer; several quick changes give one reconnect */
const reconnects = new Map();

/**
 * Make a device reconnect its Wi-Fi shortly after one of its rules changed, so
 * connections opened under the old rule don't carry on. Runs after the reply is
 * sent: the device may be the very screen that asked.
 * Returns 'wifi' (will reconnect), 'wired' (has no Wi-Fi link to drop),
 * 'offline' (nothing to do) or 'unknown' (couldn't ask UniFi).
 */
async function reconnectSoon(mac) {
  let client;
  try {
    forget('sta');
    client = (await onlineClients())[mac];
  } catch (e) {
    console.warn(`unifi: can't reconnect ${mac}: ${e.message}`);
    return 'unknown';
  }
  if (!client) return 'offline';
  if (client.wired) return 'wired';
  clearTimeout(reconnects.get(mac));
  const timer = setTimeout(async () => {
    reconnects.delete(mac);
    try {
      await api('POST', v1('/cmd/stamgr'), { cmd: 'kick-sta', mac });
      forget('sta');
      console.log(`unifi: reconnected ${mac} after a rule change`);
    } catch (e) {
      console.warn(`unifi: reconnecting ${mac} failed: ${e.message}`);
    }
  }, RECONNECT_DELAY_MS);
  reconnects.set(mac, timer);
  return 'wifi';
}

async function setBlock(mac, appId, block) {
  let changed = false;
  forget('policies');
  const all = await policies();
  const existing = all.find(
    (p) =>
      isHaviewPolicy(p) &&
      String(p.source.client_macs[0]).toLowerCase() === mac &&
      Number(p.destination.app_ids[0]) === appId,
  );

  if (existing) {
    if (!!existing.enabled !== block) {
      // the policy endpoint takes the whole document back
      await api('PUT', v2(`/firewall-policies/${encodeURIComponent(existing._id)}`), {
        ...existing,
        enabled: block,
      });
      changed = true;
    }
  } else if (block) {
    const zs = await zones();
    const external = zs.find((z) => z.zone_key === 'external');
    const netId = await clientNetworkId(mac);
    const srcZone = netId && zs.find((z) => (z.network_ids || []).includes(netId));
    if (!external) throw new UnifiError('UniFi has no External firewall zone.', 502);
    if (!srcZone) {
      throw new UnifiError("Can't tell which network this device is on, so it can't be blocked yet.", 409);
    }
    const nm = await names();
    const appLabel = nm.apps[appId] || `app ${Math.floor(appId / 65536)}/${appId % 65536}`;
    await api('POST', v2('/firewall-policies'), {
      name: `${POLICY_PREFIX}block ${appLabel} – ${await clientName(mac)}`.slice(0, 120),
      description: 'Created by the haview traffic tile. Toggle it from haview or here.',
      enabled: true,
      action: 'BLOCK',
      protocol: 'all',
      ip_version: 'BOTH',
      logging: false,
      create_allow_respond: false,
      connection_state_type: 'ALL',
      connection_states: [],
      match_ip_sec: false,
      match_opposite_protocol: false,
      icmp_typename: 'ANY',
      icmp_v6_typename: 'ANY',
      schedule: { mode: 'ALWAYS' },
      source: {
        matching_target: 'CLIENT',
        client_macs: [mac],
        port_matching_type: 'ANY',
        match_opposite_ports: false,
        zone_id: srcZone._id,
      },
      destination: {
        matching_target: 'APP',
        app_ids: [appId],
        port_matching_type: 'ANY',
        match_opposite_ports: false,
        zone_id: external._id,
      },
    });
    changed = true;
  }

  const reconnect = changed ? await reconnectSoon(mac) : 'unchanged';
  forget('policies');
  const after = await policies();
  const mine = after.find(
    (p) =>
      isHaviewPolicy(p) &&
      String(p.source.client_macs[0]).toLowerCase() === mac &&
      Number(p.destination.app_ids[0]) === appId,
  );
  const net = (await onlineClients().catch(() => ({})))[mac]?.networkId || '';
  const others = otherRulesFor(after, mac, net, appId);
  return {
    blocked: !!(mine && mine.enabled),
    reconnect,
    // an earlier hand-made ALLOW for the same app wins over our block
    overriddenBy: block ? others.filter((o) => o.action === 'allow' && o.index < (mine?.index ?? Infinity)) : [],
  };
}

/** Block / unblock all internet traffic for one device (device → External, any). */
async function setDeviceBlock(mac, block) {
  let changed = false;
  forget('policies');
  const all = await policies();
  const existing = all.find(
    (p) => isHaviewDevicePolicy(p) && String(p.source.client_macs[0]).toLowerCase() === mac,
  );

  if (existing) {
    if (!!existing.enabled !== block) {
      await api('PUT', v2(`/firewall-policies/${encodeURIComponent(existing._id)}`), {
        ...existing,
        enabled: block,
      });
      changed = true;
    }
  } else if (block) {
    const zs = await zones();
    const external = zs.find((z) => z.zone_key === 'external');
    const netId = await clientNetworkId(mac);
    const srcZone = netId && zs.find((z) => (z.network_ids || []).includes(netId));
    if (!external) throw new UnifiError('UniFi has no External firewall zone.', 502);
    if (!srcZone) {
      throw new UnifiError("Can't tell which network this device is on, so it can't be blocked yet.", 409);
    }
    await api('POST', v2('/firewall-policies'), {
      name: `${POLICY_PREFIX}block internet – ${await clientName(mac)}`.slice(0, 120),
      description: 'Created by the haview traffic tile: all internet traffic from this device. Toggle it from haview or here.',
      enabled: true,
      action: 'BLOCK',
      protocol: 'all',
      ip_version: 'BOTH',
      logging: false,
      create_allow_respond: false,
      connection_state_type: 'ALL',
      connection_states: [],
      match_ip_sec: false,
      match_opposite_protocol: false,
      icmp_typename: 'ANY',
      icmp_v6_typename: 'ANY',
      schedule: { mode: 'ALWAYS' },
      source: {
        matching_target: 'CLIENT',
        client_macs: [mac],
        port_matching_type: 'ANY',
        match_opposite_ports: false,
        zone_id: srcZone._id,
      },
      destination: {
        matching_target: 'ANY',
        port_matching_type: 'ANY',
        match_opposite_ports: false,
        zone_id: external._id,
      },
    });
    changed = true;
  }

  const reconnect = changed ? await reconnectSoon(mac) : 'unchanged';
  forget('policies');
  const after = await policies();
  const mine = after.find((p) => isHaviewDevicePolicy(p) && String(p.source.client_macs[0]).toLowerCase() === mac);
  return { blocked: !!(mine && mine.enabled), reconnect };
}

/** a block went on or off: into the change history, with names as they are now */
async function remember(req, email, mac, on, appId) {
  const device = await clientName(mac);
  if (appId === undefined) {
    const text = `All internet ${on ? 'blocked' : 'unblocked'} for ${device}`;
    return recordChange(req, email, { kind: 'device', text, on, mac, device });
  }
  const nm = await names().catch(() => ({ apps: {} }));
  const app = nm.apps[appId] || `App ${Math.floor(appId / 65536)}/${appId % 65536}`;
  const text = `${app} ${on ? 'blocked' : 'unblocked'} for ${device}`;
  return recordChange(req, email, { kind: 'app', text, on, mac, device, appId, app });
}

registerScreenNamer(clientForIp);

/* ---------- HTTP handler ---------- */

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 4096) req.destroy();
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

export async function handleUnifi(req, res) {
  const url = new URL(req.url || '/', 'http://x');
  const path = url.pathname;

  if (path === '/unifi/status' && req.method === 'GET') {
    json(res, 200, {
      configured: isUnifiConfigured(),
      canBlock: isUnifiConfigured() && (await canBlock(req)),
      pinRequired: pinRequired(),
      namesFromApiKey: isUnifiConfigured() ? (await names().catch(() => ({ fromApiKey: false }))).fromApiKey : false,
    });
    return;
  }

  if (!isUnifiConfigured()) {
    json(res, 503, { ok: false, error: 'UniFi is not connected: add it in Settings → Connections.' });
    return;
  }

  try {
    if (path === '/unifi/traffic' && req.method === 'GET') {
      const seconds = Number(url.searchParams.get('window') || 3600);
      if (!WINDOWS.has(seconds)) {
        json(res, 400, { ok: false, error: 'Unsupported window.' });
        return;
      }
      const [{ known, online, ...traffic }] = await Promise.all([
        buildTraffic(seconds),
        catalogue().catch((e) => console.warn('unifi device catalogue:', e.message)),
      ]);
      // names / last seen only for the devices in view and the ones the tile
      // asked for: UniFi can know thousands of clients
      const deviceNames = {};
      const seen = {};
      const pictures = {};
      const asked = (url.searchParams.get('names') || '').toLowerCase().split(',').slice(0, 200);
      for (const m of [...asked, ...traffic.clients.map((c) => c.mac)]) {
        if (!MAC_RE.test(m) || seen[m]) continue;
        const info = deviceInfo(m, known, online);
        if (!info) continue;
        if (info.name) deviceNames[m] = info.name;
        seen[m] = { first: info.first, last: info.last, online: info.online, fam: info.fam, cat: info.cat };
        // online data is fresher, but UniFi's list of all clients has the fields too
        const clues = { ...(known[m]?.clues || {}), ...(online[m]?.clues || {}) };
        for (const k of Object.keys(clues)) if (!clues[k]) clues[k] = known[m]?.clues?.[k];
        const pic = pictureOf(clues);
        if (pic) pictures[m] = pic;
      }
      json(res, 200, {
        ok: true,
        canBlock: await canBlock(req),
        pinRequired: pinRequired(),
        ...traffic,
        deviceNames,
        seen,
        pictures,
      });
      return;
    }

    if (path === '/unifi/names' && req.method === 'GET') {
      // full app/category name list, so quiet (no-traffic) columns still get a name
      const nm = await names();
      json(res, 200, { ok: true, apps: nm.apps, cats: nm.cats, fromApiKey: nm.fromApiKey });
      return;
    }

    if (path === '/unifi/live' && req.method === 'GET') {
      const online = await onlineClients();
      const rates = {};
      for (const [mac, c] of Object.entries(online)) rates[mac] = { down: c.down, up: c.up };
      json(res, 200, { ok: true, at: Date.now(), rates });
      return;
    }

    // older screens unlock here; the same token now also unlocks settings
    if ((path === '/unifi/unlock' || path === '/unifi/lock') && req.method === 'POST') {
      if (!sameOrigin(req)) {
        json(res, 403, { ok: false, error: 'Cross-site request refused.' });
        return;
      }
      if (path === '/unifi/lock') {
        dropUnlock(req);
        json(res, 200, { ok: true });
        return;
      }
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      const [status, out] = tryUnlock(req, (await getSession(req))?.email, body.pin, body.why);
      json(res, status, out);
      return;
    }

    if (path === '/unifi/block-device' && req.method === 'POST') {
      if (!sameOrigin(req)) {
        json(res, 403, { ok: false, error: 'Cross-site request refused.' });
        return;
      }
      if (!(await canBlock(req))) {
        json(res, 403, { ok: false, error: 'Your login may view traffic but not block it.' });
        return;
      }
      if (!isUnlocked(req, (await getSession(req))?.email)) {
        json(res, 401, { ok: false, error: 'Enter the PIN to change blocks.', pin: true });
        return;
      }
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      const mac = String(body.mac || '').toLowerCase();
      if (!MAC_RE.test(mac)) {
        json(res, 400, { ok: false, error: 'Invalid device.' });
        return;
      }
      const result = await setDeviceBlock(mac, body.block === true);
      const s = await getSession(req);
      console.log(`unifi: ${s?.email} ${body.block === true ? 'blocked' : 'unblocked'} all internet for ${mac}`);
      if (result.reconnect !== 'unchanged') await remember(req, s?.email, mac, body.block === true);
      json(res, 200, { ok: true, ...result });
      return;
    }

    if (path === '/unifi/block' && req.method === 'POST') {
      if (!sameOrigin(req)) {
        json(res, 403, { ok: false, error: 'Cross-site request refused.' });
        return;
      }
      if (!(await canBlock(req))) {
        json(res, 403, { ok: false, error: 'Your login may view traffic but not block it.' });
        return;
      }
      if (!isUnlocked(req, (await getSession(req))?.email)) {
        json(res, 401, { ok: false, error: 'Enter the PIN to change blocks.', pin: true });
        return;
      }
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      const mac = String(body.mac || '').toLowerCase();
      const appId = Number(body.appId);
      if (!MAC_RE.test(mac) || !Number.isInteger(appId) || appId <= 0 || appId === UNIDENTIFIED) {
        json(res, 400, { ok: false, error: 'Invalid device or app.' });
        return;
      }
      const result = await setBlock(mac, appId, body.block === true);
      const s = await getSession(req);
      console.log(`unifi: ${s?.email} ${body.block === true ? 'blocked' : 'unblocked'} app ${appId} for ${mac}`);
      if (result.reconnect !== 'unchanged') await remember(req, s?.email, mac, body.block === true, appId);
      json(res, 200, { ok: true, ...result });
      return;
    }
  } catch (e) {
    console.error('unifi:', e.message);
    json(res, e instanceof UnifiError ? e.status : 502, { ok: false, error: e.message });
    return;
  }

  res.writeHead(404).end('Not found');
}
