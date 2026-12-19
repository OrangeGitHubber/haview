/**
 * "Confirm it's you" before a sensitive change (Settings → Connections): a
 * passkey (Face ID, fingerprint, Windows Hello) or, as a backup, a 6-digit
 * code from an authenticator app. Google can't be made to ask for the
 * password again, so this is haview's own check, on top of the Google
 * sign-in, the admin list and the PIN.
 *
 *   GET    /config/stepup                       → { admin, freshUntil, passkeys, totp, needsSetupCode }
 *   POST   /config/stepup/passkey/options       → { setupCode? } options to add a passkey on this device
 *   POST   /config/stepup/passkey/register      → { response, name } saves it
 *   DELETE /config/stepup/passkey/<id>          → removes one
 *   POST   /config/stepup/totp/start            → { setupCode? } → { secret, uri } (not saved yet)
 *   POST   /config/stepup/totp/confirm          → { code } saves it once a code from the app matches
 *   DELETE /config/stepup/totp                  → removes it
 *   POST   /config/stepup/confirm/options       → options for confirming with a passkey
 *   POST   /config/stepup/confirm/passkey       → { response } → confirmed for 10 minutes
 *   POST   /config/stepup/confirm/code          → { code } → confirmed for 10 minutes
 *
 * Who: only admins (HAVIEW_ADMIN_EMAILS / TRAFFIC_BLOCK_EMAILS). Adding or
 * removing a passkey or the code needs a confirmation first; the very first
 * one needs the setup code that haview writes to its log instead, so only
 * someone who can see the server can start it. Lost every device? Delete
 * /data/stepup.json and restart: the log shows a new setup code.
 *
 * Passkeys belong to the address in PUBLIC_URL: one made for a test address
 * doesn't work on another.
 */
import { readFile, writeFile, rename, mkdir, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { isAdmin } from './connections.mjs';
import { recordChange } from './history.mjs';

const env = process.env;
const DATA = env.DATA_DIR || '/data';
const FILE = join(DATA, 'stepup.json');
const CHALLENGE_MS = 5 * 60 * 1000;
const MAX_WRONG = 5;
const WRONG_LOCK_MS = 15 * 60 * 1000;

/** where the browser must be: the passkey's "relying party" */
function site() {
  const u = new URL(String(env.PUBLIC_URL || 'http://localhost'));
  return { origin: u.origin, rpID: u.hostname };
}

/* ---------- the store ---------- */

/** { passkeys: [{ id, publicKey, counter, transports, name, email, createdAt, lastUsedAt }], totp: { email, secret, createdAt, lastStep } | null } */
let store = null;

async function load() {
  if (store) return store;
  try {
    const raw = JSON.parse(await readFile(FILE, 'utf8'));
    store = {
      passkeys: Array.isArray(raw.passkeys) ? raw.passkeys : [],
      totp: raw.totp && raw.totp.secret ? raw.totp : null,
    };
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn("stepup: can't read stepup.json:", e.message);
    store = { passkeys: [], totp: null };
  }
  return store;
}

async function save() {
  await mkdir(DATA, { recursive: true });
  const tmp = `${FILE}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 1), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, FILE);
}

const hasFactor = (s) => s.passkeys.length > 0 || !!s.totp;

/* ---------- the setup code for the first passkey or code ---------- */

let setupCode = '';

/** called at start: with nothing set up yet, write a setup code to the log */
export async function announceSetupCode() {
  const s = await load();
  if (hasFactor(s)) return;
  const raw = randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
  setupCode = `${raw.slice(0, 4)}-${raw.slice(4)}`;
  console.log(
    `stepup: no passkey or authenticator code yet. Setup code for the first one: ${setupCode} (Settings → Connections; a new code at each restart until one is set up)`,
  );
}

function setupCodeOk(given) {
  const a = Buffer.from(
    String(given ?? '')
      .trim()
      .toUpperCase(),
  );
  const b = Buffer.from(setupCode);
  return !!setupCode && a.length === b.length && timingSafeEqual(a, b);
}

/* ---------- wrong tries (setup code and authenticator codes) ---------- */

let wrong = [];
function lockedFor() {
  const now = Date.now();
  wrong = wrong.filter((t) => now - t < WRONG_LOCK_MS);
  return wrong.length >= MAX_WRONG ? wrong[0] + WRONG_LOCK_MS - now : 0;
}
const lockedMsg = (ms) => `Too many wrong codes. Try again in ${Math.ceil(ms / 60000)} min.`;

/* ---------- TOTP (RFC 6238: 30 s, 6 digits, SHA-1) ---------- */

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(s) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of s.replace(/=+$/, '')) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totpAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = (h.readUInt32BE(o) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

/** the time step the code matches (now ± 1 step), or -1 */
function totpMatch(secret, code) {
  const c = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return -1;
  const now = Math.floor(Date.now() / 30000);
  for (const step of [now, now - 1, now + 1]) {
    if (timingSafeEqual(Buffer.from(totpAt(secret, step)), Buffer.from(c))) return step;
  }
  return -1;
}

export const _test = { totpAt, base32 };

/* ---------- pending ceremonies, per login ---------- */

/** email → { kind: 'register' | 'confirm' | 'totp', challenge?, secret?, at } */
const pending = new Map();

function takePending(email, kind) {
  const p = pending.get(email);
  pending.delete(email);
  return p && p.kind === kind && Date.now() - p.at < CHALLENGE_MS ? p : null;
}

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 50_000) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function sameOrigin(req) {
  const s = req.headers['sec-fetch-site'];
  if (s && s !== 'same-origin') return false;
  return req.headers['x-haview'] === '1';
}

const shortId = (id) => String(id).slice(0, 16);

/**
 * email: the signed-in login; freshUntil: until when this screen is
 * confirmed; confirm(res): marks it confirmed (auth.mjs, passed in to keep
 * imports one-way).
 */
export async function handleStepup(req, res, path, { email, freshUntil, confirm }) {
  const s = await load();
  const admin = isAdmin(email);
  const fresh = freshUntil > Date.now();

  if (path === '/config/stepup' && req.method === 'GET') {
    return json(res, 200, {
      admin,
      freshUntil: fresh ? freshUntil : 0,
      needsSetupCode: !hasFactor(s),
      passkeys: admin
        ? s.passkeys.map((p) => ({
            id: shortId(p.id),
            name: p.name,
            createdAt: p.createdAt,
            lastUsedAt: p.lastUsedAt ?? null,
          }))
        : [],
      totp: admin && !!s.totp,
      address: site().rpID,
    });
  }

  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'Cross-site request refused.' });
  if (!admin)
    return json(res, 403, {
      ok: false,
      error: 'Only the logins in HAVIEW_ADMIN_EMAILS can do this.',
    });
  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readJson(req);
    } catch {
      return json(res, 400, { ok: false, error: 'Invalid JSON.' });
    }
  }
  const { origin, rpID } = site();

  /** adding a factor: confirmed now, or the setup code while there is none */
  const mayAdd = () => {
    if (hasFactor(s)) return fresh ? null : 'Confirm it’s you first.';
    const l = lockedFor();
    if (l) return lockedMsg(l);
    if (setupCodeOk(body.setupCode)) return null;
    if (body.setupCode) wrong.push(Date.now());
    return 'Enter the setup code from the haview log (Unraid → Docker → haview → Logs).';
  };

  /* --- add a passkey --- */
  if (path === '/config/stepup/passkey/options' && req.method === 'POST') {
    const no = mayAdd();
    if (no) return json(res, 403, { ok: false, error: no });
    const options = await generateRegistrationOptions({
      rpName: 'haview',
      rpID,
      userName: email,
      // password managers (LastPass) refuse an empty display name
      userDisplayName: email,
      userID: new TextEncoder().encode(email),
      attestationType: 'none',
      // ES256 first: every passkey maker has it; RS256 for older Windows Hello.
      // Password managers can fail on a list that starts with ES384/Ed25519.
      supportedAlgorithmIDs: [-7, -257],
      timeout: 120000,
      excludeCredentials: s.passkeys.map((p) => ({ id: p.id, transports: p.transports })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    });
    pending.set(email, {
      kind: 'register',
      challenge: options.challenge,
      at: Date.now(),
      setup: !hasFactor(s),
    });
    return json(res, 200, { ok: true, options });
  }

  if (path === '/config/stepup/passkey/register' && req.method === 'POST') {
    const p = takePending(email, 'register');
    if (!p) return json(res, 400, { ok: false, error: 'That took too long. Try again.' });
    // the setup code only counts for the first one
    if (!p.setup && !fresh) return json(res, 403, { ok: false, error: 'Confirm it’s you first.' });
    let v;
    try {
      v = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: p.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch (e) {
      return json(res, 400, { ok: false, error: `The passkey wasn't accepted: ${e.message}` });
    }
    if (!v.verified) return json(res, 400, { ok: false, error: "The passkey wasn't accepted." });
    const c = v.registrationInfo.credential;
    const name =
      String(body.name ?? '')
        .trim()
        .slice(0, 40)
        .replace(/[\x00-\x1f<>]/g, '') || 'Passkey';
    s.passkeys.push({
      id: c.id,
      publicKey: Buffer.from(c.publicKey).toString('base64url'),
      counter: c.counter,
      transports: c.transports ?? [],
      name,
      email,
      createdAt: new Date().toISOString(),
    });
    await save();
    setupCode = '';
    console.log(`stepup: ${email} added passkey "${name}"`);
    void recordChange(req, email, { kind: 'passkey', text: `Passkey “${name}” added` });
    // adding the first one also counts as confirming
    if (p.setup) await confirm(res, email);
    return json(res, 200, { ok: true });
  }

  const del = path.match(/^\/config\/stepup\/passkey\/([\w-]{1,16})$/);
  if (del && req.method === 'DELETE') {
    if (!fresh) return json(res, 403, { ok: false, error: 'Confirm it’s you first.' });
    const i = s.passkeys.findIndex((p) => shortId(p.id) === del[1]);
    if (i < 0) return json(res, 404, { ok: false, error: 'Not found.' });
    const [gone] = s.passkeys.splice(i, 1);
    await save();
    console.log(`stepup: ${email} removed passkey "${gone.name}"`);
    void recordChange(req, email, { kind: 'passkey', text: `Passkey “${gone.name}” removed` });
    if (!hasFactor(s)) await announceSetupCode();
    return json(res, 200, { ok: true });
  }

  /* --- the authenticator code --- */
  if (path === '/config/stepup/totp/start' && req.method === 'POST') {
    const no = mayAdd();
    if (no) return json(res, 403, { ok: false, error: no });
    const secret = base32(randomBytes(20));
    pending.set(email, { kind: 'totp', secret, at: Date.now(), setup: !hasFactor(s) });
    const label = encodeURIComponent(`haview:${email}`);
    return json(res, 200, {
      ok: true,
      secret,
      uri: `otpauth://totp/${label}?secret=${secret}&issuer=haview&algorithm=SHA1&digits=6&period=30`,
    });
  }

  if (path === '/config/stepup/totp/confirm' && req.method === 'POST') {
    const p = pending.get(email);
    if (!p || p.kind !== 'totp' || Date.now() - p.at > CHALLENGE_MS)
      return json(res, 400, { ok: false, error: 'That took too long. Start again.' });
    if (!p.setup && !fresh) return json(res, 403, { ok: false, error: 'Confirm it’s you first.' });
    const l = lockedFor();
    if (l) return json(res, 429, { ok: false, error: lockedMsg(l) });
    const step = totpMatch(p.secret, body.code);
    if (step < 0) {
      wrong.push(Date.now());
      return json(res, 400, {
        ok: false,
        error: "That code doesn't match. Check the app and try the newest code.",
      });
    }
    pending.delete(email);
    s.totp = { email, secret: p.secret, createdAt: new Date().toISOString(), lastStep: step };
    await save();
    setupCode = '';
    console.log(`stepup: ${email} set up the authenticator code`);
    void recordChange(req, email, { kind: 'passkey', text: 'Authenticator code set up' });
    if (p.setup) await confirm(res, email);
    return json(res, 200, { ok: true });
  }

  if (path === '/config/stepup/totp' && req.method === 'DELETE') {
    if (!fresh) return json(res, 403, { ok: false, error: 'Confirm it’s you first.' });
    s.totp = null;
    await save();
    console.log(`stepup: ${email} removed the authenticator code`);
    void recordChange(req, email, { kind: 'passkey', text: 'Authenticator code removed' });
    if (!hasFactor(s)) await announceSetupCode();
    return json(res, 200, { ok: true });
  }

  /* --- confirm it's you --- */
  if (path === '/config/stepup/confirm/options' && req.method === 'POST') {
    if (s.passkeys.length === 0)
      return json(res, 400, { ok: false, error: 'No passkey is set up yet.' });
    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials: s.passkeys.map((p) => ({ id: p.id, transports: p.transports })),
      userVerification: 'required',
      timeout: 120000,
    });
    pending.set(email, { kind: 'confirm', challenge: options.challenge, at: Date.now() });
    return json(res, 200, { ok: true, options });
  }

  if (path === '/config/stepup/confirm/passkey' && req.method === 'POST') {
    const p = takePending(email, 'confirm');
    if (!p) return json(res, 400, { ok: false, error: 'That took too long. Try again.' });
    const key = s.passkeys.find((k) => k.id === body.response?.id);
    if (!key)
      return json(res, 400, {
        ok: false,
        error: 'This passkey isn’t set up in haview. Use one you added here.',
      });
    let v;
    try {
      v = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: p.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: key.id,
          publicKey: Buffer.from(key.publicKey, 'base64url'),
          counter: key.counter,
          transports: key.transports,
        },
        requireUserVerification: true,
      });
    } catch (e) {
      return json(res, 400, { ok: false, error: `The passkey wasn't accepted: ${e.message}` });
    }
    if (!v.verified) return json(res, 400, { ok: false, error: "The passkey wasn't accepted." });
    key.counter = v.authenticationInfo.newCounter;
    key.lastUsedAt = new Date().toISOString();
    await save();
    await confirm(res, email);
    console.log(`stepup: ${email} confirmed with passkey "${key.name}"`);
    return json(res, 200, { ok: true });
  }

  if (path === '/config/stepup/confirm/code' && req.method === 'POST') {
    if (!s.totp)
      return json(res, 400, { ok: false, error: 'No authenticator code is set up yet.' });
    const l = lockedFor();
    if (l) return json(res, 429, { ok: false, error: lockedMsg(l) });
    const step = totpMatch(s.totp.secret, body.code);
    // a code works once: a seen one (or an older one) is refused
    if (step < 0 || step <= (s.totp.lastStep ?? -1)) {
      wrong.push(Date.now());
      return json(res, 400, {
        ok: false,
        error: "That code doesn't match. Use the newest code in the app.",
      });
    }
    s.totp.lastStep = step;
    await save();
    await confirm(res, email);
    console.log(`stepup: ${email} confirmed with the authenticator code`);
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { ok: false, error: 'Not found.' });
}
