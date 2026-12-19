/**
 * One PIN for every change made from a haview screen: firewall blocks on the
 * traffic tile and every settings change (profiles, shared pills, photos, the
 * Home Assistant and plugin connections).
 *
 *   GET  /config/pin           → { required, source, canChange, locked }
 *   POST /config/pin/unlock    → { pin } → { token, until }
 *   POST /config/pin/lock      → drop this screen's unlock early
 *   PUT  /config/pin           → { pin } (empty = remove) set or change it; needs an unlock
 *
 * Where the PIN comes from, in order:
 *   TRAFFIC_PIN       env var: fixed, can't be changed from haview
 *   TRAFFIC_PIN_FILE  a file: changed from haview by rewriting that file. If
 *                     the file can't be read, everything stays locked (fails closed)
 *   <DATA>/secrets/haview_pin  written by haview when a PIN is set in Settings
 *
 * An unlock is a random token held in the screen's memory (never the PIN).
 * It belongs to one login and lasts UNLOCK_MS; every change made with it
 * restarts that time, so a screen stays unlocked while someone is working.
 * 5 wrong PINs lock changes for 15 minutes for everyone.
 */
import { readFileSync, existsSync } from 'node:fs';
import { writeFile, mkdir, unlink } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { getSession } from './auth.mjs';
import { DATA, getConnection } from './config-store.mjs';
import { recordUnlock, recordWrongPin, recordLock, recordChange } from './history.mjs';

const env = process.env;
export const UNLOCK_MS = 5 * 60 * 1000;
const MAX_TRIES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const DEFAULT_FILE = join(DATA, 'secrets', 'haview_pin');
const PIN_RE = /^[0-9]{4,12}$/;

/** token → { email, until } */
const unlocks = new Map();
let failures = 0;
let lockedUntil = 0;

/** 'env' | 'file' | 'default' | 'none' */
function source() {
  if (env.TRAFFIC_PIN && env.TRAFFIC_PIN.trim()) return 'env';
  if (env.TRAFFIC_PIN_FILE) return 'file';
  if (existsSync(DEFAULT_FILE)) return 'default';
  return 'none';
}

function pinFile() {
  return env.TRAFFIC_PIN_FILE || DEFAULT_FILE;
}

function currentPin() {
  const s = source();
  if (s === 'env') return env.TRAFFIC_PIN.trim();
  if (s === 'none') return '';
  try {
    return readFileSync(pinFile(), 'utf8').trim();
  } catch {
    return '';
  }
}

/** a PIN is in force (also when its file can't be read: then nothing unlocks) */
export function pinRequired() {
  return source() !== 'none';
}

function pinMatches(given) {
  const want = currentPin();
  // compare fixed-length digests so neither length nor content leaks via timing
  const a = createHash('sha256').update(String(given ?? '')).digest();
  const b = createHash('sha256').update(want).digest();
  return want.length > 0 && timingSafeEqual(a, b);
}

/**
 * Whether this request carries a live unlock for its own login. A good one
 * is extended, so working on settings doesn't lock halfway.
 */
export function isUnlocked(req, email) {
  if (!pinRequired()) return true;
  const token = String(req.headers['x-haview-unlock'] || '');
  const u = token && unlocks.get(token);
  if (!u || u.until < Date.now() || !email || u.email !== email) return false;
  u.until = Date.now() + UNLOCK_MS;
  return true;
}

/** when this request's unlock runs out (0 = not unlocked) */
function unlockUntil(req) {
  const u = unlocks.get(String(req.headers['x-haview-unlock'] || ''));
  return u && u.until > Date.now() ? u.until : 0;
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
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

/** changes come from haview's own pages only (cookie login → CSRF guard) */
export function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return req.headers['x-haview'] === '1';
}

/** who may set, change or remove the PIN: the block list when there is one */
function mayChangePin(email) {
  const admins = String(env.TRAFFIC_BLOCK_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return !!email && (admins.length === 0 || admins.includes(String(email).toLowerCase()));
}

/**
 * Check a PIN and hand out an unlock token. Shared by /config/pin/unlock and
 * the older /unifi/unlock. Returns [status, body].
 */
export function tryUnlock(req, email, pin, why) {
  if (!pinRequired()) return [200, { ok: true, token: '', until: 0 }];
  if (!currentPin()) {
    return [503, { ok: false, error: "The PIN file can't be read, so changes are locked. Check TRAFFIC_PIN_FILE." }];
  }
  if (lockedUntil > Date.now()) {
    const mins = Math.ceil((lockedUntil - Date.now()) / 60000);
    return [429, { ok: false, error: `Too many wrong PINs. Try again in ${mins} min.`, lockedUntil }];
  }
  if (!pinMatches(pin)) {
    failures++;
    console.warn(`pin: wrong PIN from ${email} (${failures}/${MAX_TRIES})`);
    const out = failures >= MAX_TRIES;
    void recordWrongPin(req, email, out);
    if (out) {
      failures = 0;
      lockedUntil = Date.now() + LOCKOUT_MS;
      unlocks.clear();
      console.warn('pin: changes locked for 15 min after too many wrong PINs');
      return [429, { ok: false, error: 'Too many wrong PINs. Locked for 15 min.', lockedUntil }];
    }
    return [401, { ok: false, error: `Wrong PIN (${MAX_TRIES - failures} ${MAX_TRIES - failures === 1 ? "try" : "tries"} left).` }];
  }
  failures = 0;
  for (const [t, u] of unlocks) if (u.until < Date.now()) unlocks.delete(t);
  const token = randomBytes(24).toString('base64url');
  const until = Date.now() + UNLOCK_MS;
  unlocks.set(token, { email, until });
  console.log(`pin: ${email} unlocked changes`);
  void recordUnlock(req, email, token, why);
  return [200, { ok: true, token, until }];
}

export function dropUnlock(req) {
  const token = String(req.headers['x-haview-unlock'] || '');
  if (unlocks.delete(token)) recordLock(token);
}

/**
 * The gate in front of every settings write (server.mjs). Refuses with
 * 401 { pin: true } when a PIN is set and this screen isn't unlocked.
 */
export async function guardWrite(req, res, path) {
  const m = req.method || 'GET';
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  if (path === '/config/pin/unlock' || path === '/config/pin/lock') return true;
  if (!pinRequired()) return true;
  // first-time setup: there is no screen yet to unlock from
  if (
    (path === '/config/connection' || path.startsWith('/config/connections/ha/')) &&
    !(await getConnection())
  )
    return true;
  const s = await getSession(req);
  if (isUnlocked(req, s?.email)) return true;
  json(res, 401, { ok: false, error: 'Enter the PIN to change settings.', pin: true });
  return false;
}

export async function handlePin(req, res, path) {
  const sess = await getSession(req);
  const email = sess?.email;

  if (path === '/config/pin' && req.method === 'GET') {
    const s = source();
    json(res, 200, {
      required: s !== 'none',
      source: s,
      canChange: s !== 'env' && mayChangePin(email),
      locked: lockedUntil > Date.now() ? lockedUntil : 0,
      until: unlockUntil(req),
    });
    return;
  }

  if (!sameOrigin(req)) {
    json(res, 403, { ok: false, error: 'Cross-site request refused.' });
    return;
  }

  if (path === '/config/pin/lock' && req.method === 'POST') {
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

  if (path === '/config/pin/unlock' && req.method === 'POST') {
    const [status, out] = tryUnlock(req, email, body.pin, body.why);
    json(res, status, out);
    return;
  }

  // set / change / remove; guardWrite has already checked the unlock
  if (path === '/config/pin' && req.method === 'PUT') {
    const s = source();
    if (s === 'env') {
      json(res, 409, { ok: false, error: 'The PIN is set in the container (TRAFFIC_PIN). Change it there.' });
      return;
    }
    if (!mayChangePin(email)) {
      json(res, 403, { ok: false, error: 'Only the logins in TRAFFIC_BLOCK_EMAILS may change the PIN.' });
      return;
    }
    const pin = String(body.pin ?? '').trim();
    if (pin === '') {
      if (s !== 'default') {
        json(res, 409, {
          ok: false,
          error: 'This PIN comes from TRAFFIC_PIN_FILE. To turn it off, remove that setting from the container.',
        });
        return;
      }
      await unlink(DEFAULT_FILE).catch(() => {});
      unlocks.clear();
      console.log(`pin: ${email} removed the PIN`);
      void recordChange(req, email, { kind: 'pin', text: 'PIN removed: changes no longer need one' });
      json(res, 200, { ok: true, required: false });
      return;
    }
    if (!PIN_RE.test(pin)) {
      json(res, 400, { ok: false, error: 'Use 4 to 12 digits.' });
      return;
    }
    const file = pinFile();
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, pin, { mode: 0o600 });
    // other screens unlocked with the old PIN must ask again
    const keep = String(req.headers['x-haview-unlock'] || '');
    for (const t of [...unlocks.keys()]) if (t !== keep) unlocks.delete(t);
    console.log(`pin: ${email} ${s === 'none' ? 'set' : 'changed'} the PIN`);
    void recordChange(req, email, { kind: 'pin', text: s === 'none' ? 'PIN set' : 'PIN changed' });
    json(res, 200, { ok: true, required: true });
    return;
  }

  res.writeHead(405).end('Method not allowed');
}
