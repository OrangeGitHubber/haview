/**
 * Change history: who unlocked changes with the PIN, on which screen, and what
 * was changed, plus a chat message about it.
 *
 *   GET /config/history?kind=firewall|settings|pin&mac=&app=&before=&limit=
 *        → { items, more, posting }   newest first; looking needs no PIN
 *
 * Kept in /data/history/changes.json (the newest KEEP), so it survives updates
 * of the container. Nothing in haview can clear it.
 *
 * Every unlock starts a group; the changes made with that unlock belong to it.
 * With the "Change messages" connection set up (Settings → Connections), each
 * group is posted through a Home Assistant action once it has been quiet for a
 * moment: one message per PIN entry, naming the screen and what changed, or
 * saying that nothing did. Changes made later with the same unlock follow in
 * another message. Messages that can't be delivered are kept and tried again
 * for a day, also after a restart.
 */
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { DATA, getConnection } from './config-store.mjs';
import {
  getConnectionConfig,
  isComplete,
  onConnectionEdit,
  registerTest,
  reportStatus,
} from './connections.mjs';

const DIR = join(DATA, 'history');
const FILE = join(DIR, 'changes.json');
const KEEP = 5000;
const env = process.env;

const sec = (name, dflt) => (Number(env[name]) > 0 ? Number(env[name]) : dflt) * 1000;
/** post this long after the last change… */
const QUIET_MS = sec('CHANGES_QUIET_S', 20);
/** …but never later than this after the first one */
const MAX_WAIT_MS = QUIET_MS * 3;
/** later messages about dashboard editing only: saved at every step, so wait for a real pause */
const EDIT_QUIET_MS = QUIET_MS * 6;
const EDIT_MAX_WAIT_MS = QUIET_MS * 30;
const RETRY_MS = [30e3, 2 * 60e3, 10 * 60e3, 30 * 60e3, 60 * 60e3];
const GIVE_UP_MS = 24 * 3600e3;

const GROUPS = {
  firewall: new Set(['app', 'device']),
  settings: new Set(['profile', 'pills', 'connection', 'passkey']),
  pin: new Set(['unlock', 'wrong', 'lockout', 'pin']),
};

/* ---------- the store ---------- */

/**
 * items, newest first: { id, at, kind, group, text, lines?, who, screen, profile?,
 *   on?, mac?, device?, appId?, app?, tries?, post? }
 *   post: 'wait' = not in a message yet, 'sent' = handed to Home Assistant, 'failed' = gave up
 * outbox: messages still to deliver: { id, at, event, title, icon, message, alert, items, tries, next }
 */
const store = { items: [], outbox: [] };
let loading = null;

export function loadHistory() {
  loading ??= (async () => {
    try {
      const raw = JSON.parse(await readFile(FILE, 'utf8'));
      if (Array.isArray(raw?.items)) store.items = raw.items;
      if (Array.isArray(raw?.outbox)) store.outbox = raw.outbox;
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // keep the unreadable file for a look instead of writing over it
        console.warn("history: can't read changes.json, starting a new one:", e.message);
        await rename(FILE, `${FILE}.unreadable-${Date.now()}`).catch(() => {});
      }
    }
    // what a restart cut off: post it now
    const groups = new Set(store.items.filter((i) => i.post === 'wait').map((i) => i.group));
    for (const g of groups) schedule(g);
    if (store.outbox.length) setTimeout(deliver, 5000).unref();
  })();
  return loading;
}

let writing = Promise.resolve();
/** written right away (one at a time): an update may stop the container at any moment */
function save() {
  writing = writing
    .then(async () => {
      await mkdir(DIR, { recursive: true, mode: 0o700 });
      const tmp = `${FILE}.${randomBytes(4).toString('hex')}.tmp`;
      await writeFile(tmp, JSON.stringify({ v: 1, ...store }), { mode: 0o600 });
      await rename(tmp, FILE);
    })
    .catch((e) => console.warn("history: can't save:", e.message));
  return writing;
}

/** newest first, also when an older one is recorded a moment late */
function push(item) {
  const i = store.items.findIndex((x) => x.at <= item.at);
  if (i < 0) store.items.push(item);
  else store.items.splice(i, 0, item);
  if (store.items.length > KEEP) store.items.length = KEEP;
}

/* ---------- which screen ---------- */

let namer = async () => null;
/** unifi.mjs knows the name of a device by its address */
export function registerScreenNamer(fn) {
  namer = fn;
}

function isPrivate(ip) {
  return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.)/.test(ip)
    || ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);
}

/** the visitor's address; behind a reverse proxy that proxy passes it on */
function addressOf(req) {
  const peer = String(req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
  const real = String(req.headers['x-real-ip'] ?? '').trim().replace(/^::ffff:/, '');
  return isPrivate(peer) && isIP(real) ? real : peer;
}

function deviceOf(ua) {
  const s = String(ua ?? '');
  const os = /iPhone/.test(s)
    ? 'iPhone'
    : /iPad/.test(s)
      ? 'iPad'
      : /Android/.test(s)
        ? 'Android'
        : /Windows/.test(s)
          ? 'Windows'
          : /CrOS/.test(s)
            ? 'Chromebook'
            : /Macintosh/.test(s)
              ? 'Mac'
              : /Linux/.test(s)
                ? 'Linux'
                : '';
  const app = /Edg/.test(s)
    ? 'Edge'
    : /Firefox|FxiOS/.test(s)
      ? 'Firefox'
      : /Chrome|CriOS/.test(s)
        ? 'Chrome'
        : /Safari/.test(s)
          ? 'Safari'
          : '';
  return [os, app].filter(Boolean).join(', ') || 'unknown browser';
}

/** the device's name in UniFi, '' when there is none */
async function nameOf(ip) {
  if (!isPrivate(ip)) return '';
  // a slow UniFi must not hold up the change itself
  const c = await Promise.race([
    namer(ip).catch(() => null),
    new Promise((r) => setTimeout(r, 2500, null).unref()),
  ]);
  return clean(c?.name, 60);
}

function profileOf(req) {
  try {
    return clean(decodeURIComponent(String(req.headers['x-haview-profile'] ?? '')), 60);
  } catch {
    return '';
  }
}

const clean = (s, n = 120) =>
  String(s ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim()
    .slice(0, n);

const screenLabel = (s) =>
  s?.name || (s?.away ? `${s.device}, outside the house` : s?.ip ? `${s.device} (${s.ip})` : 'a screen');

/* ---------- recording ---------- */

const groupOfToken = (token) => createHash('sha256').update(`g:${token}`).digest('hex').slice(0, 12);
/** without a PIN there is no unlock to hang changes on: login + address, until it goes quiet */
const looseGroups = new Map();

function groupFor(c) {
  if (c.token) return groupOfToken(c.token);
  const g = looseGroups.get(c.key);
  const id = g && c.at - g.at < 5 * 60e3 ? g.id : randomBytes(6).toString('hex');
  looseGroups.set(c.key, { id, at: c.at });
  return id;
}

async function add(c, group, item) {
  const entry = {
    id: randomBytes(6).toString('hex'),
    at: c.at,
    group,
    who: c.who,
    screen: { ip: c.ip, device: c.device, away: !isPrivate(c.ip) },
    ...(c.profile ? { profile: c.profile } : {}),
    ...item,
    ...(posting() ? { post: 'wait' } : {}),
  };
  push(entry);
  // saved before anything slow: a restart right now must not lose it
  await save();
  const name = await nameOf(c.ip);
  if (name) {
    entry.screen.name = name;
    await save();
  }
  schedule(group);
  return entry;
}

let queue = Promise.resolve();
/**
 * One record at a time, in the order things happened. What the request says is
 * read now: its connection may be closed by the time it is this one's turn.
 * A failing history never stops the change it describes.
 */
const recorder = (fn) => (req, who, ...rest) => {
  const ip = addressOf(req);
  const c = {
    at: Date.now(),
    who: who ?? '',
    ip,
    key: `${who}|${ip}`,
    device: deviceOf(req.headers['user-agent']),
    profile: profileOf(req),
    token: String(req.headers['x-haview-unlock'] || ''),
  };
  queue = queue
    .then(loadHistory)
    .then(() => fn(c, ...rest))
    .catch((e) => console.warn("history: can't record:", e.message));
  return queue;
};

/** login + address → wrong PINs not yet followed by a right one */
const wrongs = new Map();
const WRONG_MS = 10 * 60e3;

export const recordUnlock = recorder(async (c, token) => {
  const w = wrongs.get(c.key);
  wrongs.delete(c.key);
  const tries = w && c.at - w.at < WRONG_MS ? w.tries : 0;
  const group = groupOfToken(token);
  if (tries) {
    // one message about both: the wrong tries move into this group
    for (const i of store.items) if (i.group === w.group && i.post === 'wait') i.group = group;
    cancel(w.group);
  }
  await add(c, group, { kind: 'unlock', text: 'PIN entered', ...(tries ? { tries } : {}) });
});

export const recordWrongPin = recorder(async (c, lockedOut) => {
  let w = wrongs.get(c.key);
  if (!w || c.at - w.at > WRONG_MS) w = { group: randomBytes(6).toString('hex'), tries: 0 };
  w.tries++;
  w.at = c.at;
  wrongs.set(c.key, w);
  await add(c, w.group, { kind: 'wrong', text: 'Wrong PIN' });
  if (lockedOut) {
    wrongs.delete(c.key);
    await add(c, w.group, { kind: 'lockout', text: 'Too many wrong PINs: changes locked for 15 min' });
    await flush(w.group);
  }
});

/** the screen was locked again by hand: no need to wait for more */
export function recordLock(token) {
  queue = queue.then(() => flush(groupOfToken(token)));
}

/** item: { kind, text, … } see the store above */
export const recordChange = recorder((c, item) => add(c, groupFor(c), item));

/** entry id → the profile as it was before this entry's first save */
const before = new Map();

/**
 * A profile was saved. The editor saves at every step, so saves made with the
 * same unlock become one entry: the difference with how it was at the start.
 */
export const recordProfile = recorder(async (c, name, old, now) => {
  const group = groupFor(c);
  const open = store.items.find(
    (i) => i.group === group && i.kind === 'profile' && i.name === name && before.has(i.id),
  );
  if (open) {
    const lines = describeProfile(before.get(open.id), now);
    if (lines.length) Object.assign(open, { lines, until: c.at });
    else {
      // changed back: nothing left to tell
      store.items.splice(store.items.indexOf(open), 1);
      before.delete(open.id);
    }
    await save();
    schedule(group);
    return;
  }
  const lines = old ? describeProfile(old, now) : [];
  if (old && !lines.length) return;
  const e = await add(c, group, {
    kind: 'profile',
    name,
    text: old ? `Dashboard “${name}” changed` : `Dashboard “${name}” created`,
    ...(lines.length ? { lines } : {}),
  });
  if (old) {
    before.set(e.id, old);
    // without messages nothing closes the entry; a long pause does
    setTimeout(() => before.delete(e.id), EDIT_MAX_WAIT_MS).unref();
  }
});

/* ---------- what changed in a profile ---------- */

const words = (k) =>
  String(k)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isPlain = (v) => v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v);
const show = (v) =>
  v === true ? 'on' : v === false ? 'off' : v === undefined || v === null || v === '' ? 'default' : clean(v, 40);
const keysOf = (a, b) => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];

function cardName(e, names) {
  const o = e.options ?? {};
  const id = typeof o.entityId === 'string' ? o.entityId : '';
  const label = clean(o.title || names?.[id] || id, 50);
  return label ? `${label} (${words(e.type)})` : `${words(e.type)} card`;
}

/** two versions of a dashboard profile → lines that say what is different */
export function describeProfile(a, b) {
  const out = [];
  const pa = Array.isArray(a?.pages) ? a.pages : [];
  const pb = Array.isArray(b?.pages) ? b.pages : [];
  const names = { ...(a?.entityNames ?? {}), ...(b?.entityNames ?? {}) };
  for (const p of pa) if (!pb.some((x) => x.id === p.id)) out.push(`Page “${clean(p.title, 50)}” removed`);
  for (const p of pb) {
    const was = pa.find((x) => x.id === p.id);
    const title = clean(p.title, 50);
    if (!was) {
      out.push(`Page “${title}” added`);
      continue;
    }
    if (was.title !== p.title) out.push(`Page “${clean(was.title, 50)}” renamed to “${title}”`);
    const ea = Array.isArray(was.elements) ? was.elements : [];
    const eb = Array.isArray(p.elements) ? p.elements : [];
    for (const e of ea)
      if (!eb.some((x) => x.id === e.id)) out.push(`${title}: ${cardName(e, names)} removed`);
    let moved = !same(
      ea.map((e) => e.id).filter((id) => eb.some((x) => x.id === id)),
      eb.map((e) => e.id).filter((id) => ea.some((x) => x.id === id)),
    );
    for (const e of eb) {
      const old = ea.find((x) => x.id === e.id);
      if (!old) {
        out.push(`${title}: ${cardName(e, names)} added`);
        continue;
      }
      const ks = keysOf(old.options, e.options).filter((k) => !same(old.options?.[k], e.options?.[k]));
      if (ks.length) out.push(`${title}: ${cardName(e, names)}: ${ks.slice(0, 5).map(words).join(', ')} changed`);
      const { options: _a, ...ra } = old;
      const { options: _b, ...rb } = e;
      if (!same(ra, rb)) moved = true;
    }
    if (moved) out.push(`${title}: cards moved or resized`);
    const rest = keysOf(was, p).filter(
      (k) => !['id', 'title', 'elements'].includes(k) && !same(was[k], p[k]),
    );
    for (const k of rest)
      out.push(
        isPlain(was[k]) && isPlain(p[k])
          ? `${title}: ${words(k)} ${show(was[k])} → ${show(p[k])}`
          : `${title}: ${words(k)} changed`,
      );
  }
  if (
    !same(
      pa.map((p) => p.id).filter((id) => pb.some((x) => x.id === id)),
      pb.map((p) => p.id).filter((id) => pa.some((x) => x.id === id)),
    )
  )
    out.push('Pages put in another order');
  for (const k of keysOf(a, b)) {
    if (k === 'pages' || k === 'version' || same(a?.[k], b?.[k])) continue;
    const [x, y] = [a?.[k], b?.[k]];
    if (isPlain(x) && isPlain(y)) {
      out.push(`${words(k)}: ${show(x)} → ${show(y)}`);
      continue;
    }
    const inner = Array.isArray(x) || Array.isArray(y) ? [] : keysOf(x, y).filter((i) => !same(x?.[i], y?.[i]));
    if (inner.length && inner.length <= 3)
      for (const i of inner)
        out.push(
          isPlain(x?.[i]) && isPlain(y?.[i])
            ? `${words(k)}, ${words(i)}: ${show(x?.[i])} → ${show(y?.[i])}`
            : `${words(k)}, ${words(i)} changed`,
        );
    else out.push(`${words(k)} changed`);
  }
  return out.length > 40 ? [...out.slice(0, 39), `and ${out.length - 39} more`] : out;
}

/* ---------- the message ---------- */

/** the "Change messages" connection, or null when it isn't set up */
function posting() {
  const c = getConnectionConfig('changes');
  return isComplete('changes', c) ? c : null;
}

/** text for Slack: names come from devices and people, so no markup or mentions from them */
const esc = (s) =>
  clean(s, 300)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[*_~`]/g, (c) => ({ '*': '∗', _: '_\u200b', '~': '∼', '`': 'ˋ' })[c]);

const clock = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

const MAX_LINES = 15;
const block = (head, lines) =>
  `*${head}*\n${(lines.length > MAX_LINES
    ? [...lines.slice(0, MAX_LINES - 1), `…and ${lines.length - MAX_LINES + 1} more, see History in haview`]
    : lines
  ).join('\n')}`;

/** the blocks of one app/device: how it ended, and whether it went back and forth */
function firewallLines(items) {
  const last = new Map();
  for (const i of items) {
    const key = `${i.mac}|${i.appId ?? ''}`;
    const was = last.get(key);
    last.set(key, { i, n: (was?.n ?? 0) + 1 });
  }
  return [...last.values()].map(({ i, n }) => {
    const what = i.kind === 'device' ? 'All internet' : i.app;
    return (
      `${i.on ? '⛔' : '🟢'} *${esc(what)}* ${i.on ? 'blocked' : 'unblocked'} for *${esc(i.device)}*` +
      ` · ${clock(i.at)}${n > 1 ? ` (switched ${n} times)` : ''}`
    );
  });
}

/** items of one group (oldest first) that aren't in a message yet → { event, title, icon, message, alert } */
export function compose(all, fresh) {
  const unlock = all.find((i) => i.kind === 'unlock');
  const first = fresh[0];
  const s = unlock?.screen ?? first.screen;
  const where = screenLabel(s);
  const isFirst = !unlock || fresh.includes(unlock);
  const fw = fresh.filter((i) => GROUPS.firewall.has(i.kind));
  const other = fresh.filter((i) => GROUPS.settings.has(i.kind) || i.kind === 'pin');
  const wrong = fresh.filter((i) => i.kind === 'wrong').length;
  const lockout = fresh.find((i) => i.kind === 'lockout');

  let title;
  let icon;
  if (lockout) [title, icon] = [`Wrong PIN ${wrong} times on ${where}`, '🚨'];
  else if (unlock && isFirst) [title, icon] = [`PIN entered on ${where}`, '🔓'];
  else if (unlock) [title, icon] = [`More changes on ${where}`, '✏️'];
  else if (wrong && !fw.length && !other.length) [title, icon] = [`Wrong PIN on ${where}`, '⚠️'];
  else [title, icon] = [`Changes made on ${where}`, '✏️'];

  const facts = [];
  if (unlock) facts.push(`🕒 ${isFirst ? 'PIN entered' : 'After the PIN'} at ${clock(unlock.at)}`);
  else facts.push(`🕒 ${clock(first.at)}`);
  if (unlock && isFirst)
    facts.push(unlock.tries ? `after ${unlock.tries} wrong ${unlock.tries === 1 ? 'try' : 'tries'}` : 'right the first time');
  if (!unlock && wrong && !lockout) facts.push(`${wrong} ${wrong === 1 ? 'try' : 'tries'}, not unlocked`);
  facts.push(`🖥️ ${esc(s.device)}${s.ip ? ` at ${esc(s.ip)}` : ''}${s.away ? ' (outside the house)' : ''}`);
  const who = unlock?.who ?? first.who;
  if (who) facts.push(`👤 signed in as ${esc(who.split('@')[0])}`);

  const parts = [facts.join('  ·  ')];
  if (lockout) parts.push('Changes are locked on every screen for 15 minutes.');
  if (fw.length) parts.push(block('Firewall', firewallLines(fw)));
  for (const i of other)
    parts.push(i.lines?.length ? block(esc(i.text), i.lines.map((l) => `• ${esc(l)}`)) : `*${esc(i.text)}*`);
  if (unlock && isFirst && !fw.length && !other.length) parts.push('Nothing was changed.');
  // what happened, for a script that decides where it goes and whether it pings
  const event = lockout
    ? 'locked_out'
    : unlock && isFirst
      ? 'pin_entered'
      : wrong && !unlock && !fw.length && !other.length
        ? 'wrong_pin'
        : 'changes';
  return { event, title: clean(title, 140), icon, message: parts.join('\n\n'), alert: !!lockout };
}

/* ---------- when to post ---------- */

/** group → { timer, since } */
const waiting = new Map();

function cancel(group) {
  clearTimeout(waiting.get(group)?.timer);
  waiting.delete(group);
}

function schedule(group) {
  const fresh = store.items.filter((i) => i.group === group && i.post === 'wait');
  if (!fresh.length) return;
  const w = waiting.get(group) ?? { since: Date.now() };
  clearTimeout(w.timer);
  // only dashboard editing, after a first message: wait for a real pause
  const slow = fresh.every((i) => i.kind === 'profile' || i.kind === 'pills') &&
    store.items.some((i) => i.group === group && i.kind === 'unlock');
  const [quiet, max] = slow ? [EDIT_QUIET_MS, EDIT_MAX_WAIT_MS] : [QUIET_MS, MAX_WAIT_MS];
  w.timer = setTimeout(() => void flush(group), Math.max(0, Math.min(quiet, w.since + max - Date.now())));
  waiting.set(group, w);
}

/** put a group's news in a message; now = also wait for the first try to deliver it */
async function flush(group, now = false) {
  cancel(group);
  const all = store.items.filter((i) => i.group === group).reverse();
  const fresh = all.filter((i) => i.post === 'wait');
  if (!fresh.length) return;
  for (const i of fresh) before.delete(i.id);
  if (!posting()) {
    for (const i of fresh) delete i.post;
    return save();
  }
  const at = Date.now();
  store.outbox.push({
    id: randomBytes(4).toString('hex'),
    at,
    ...compose(all, fresh),
    items: fresh.map((i) => i.id),
    tries: 0,
    next: at,
  });
  for (const i of fresh) i.post = 'queued';
  await save();
  const d = deliver();
  if (now) await d;
}

let delivering = false;
let retry;
async function deliver() {
  if (delivering) return;
  delivering = true;
  clearTimeout(retry);
  try {
    for (const m of [...store.outbox]) {
      if (m.next > Date.now()) continue;
      const c = posting();
      let result = 'sent';
      if (c) {
        try {
          await callAction(c, m);
          reportStatus('changes', c.id, { ok: true });
        } catch (e) {
          m.tries++;
          console.warn(`history: message not delivered (try ${m.tries}): ${e.message}`);
          reportStatus('changes', c.id, { ok: false, error: e.message });
          if (Date.now() - m.at < GIVE_UP_MS) {
            m.next = Date.now() + RETRY_MS[Math.min(m.tries - 1, RETRY_MS.length - 1)];
            await save();
            continue;
          }
          result = 'failed';
        }
      } else result = undefined; // switched off meanwhile
      const ids = new Set(m.items);
      for (const i of store.items) if (ids.has(i.id)) i.post = result;
      store.outbox = store.outbox.filter((x) => x !== m);
      await save();
    }
  } finally {
    delivering = false;
  }
  if (store.outbox.length) {
    const next = Math.min(...store.outbox.map((m) => m.next));
    retry = setTimeout(deliver, Math.max(1000, next - Date.now()));
    retry.unref();
  }
}

/* ---------- Home Assistant ---------- */

const ACTION = /^(script|notify)\.([a-z0-9_]+)$/;

function sourceName() {
  try {
    return new URL(env.PUBLIC_URL).hostname;
  } catch {
    return 'haview';
  }
}

async function callAction(c, m) {
  const a = String(c.action).trim().match(ACTION);
  if (!a) throw new Error('The action must be a script.… or notify.… of Home Assistant.');
  const ha = await getConnection();
  if (!ha) throw new Error('Home Assistant is not connected.');
  const data =
    a[1] === 'script'
      ? {
          event: m.event,
          title: m.title,
          icon: m.icon,
          message: m.message,
          source: sourceName(),
          alert: !!m.alert,
          wait_seconds: 0,
          ...(c.channel ? { channel: c.channel } : {}),
        }
      : {
          message: `${m.icon} *${esc(m.title)}*\n${m.message}`,
          ...(c.channel ? { target: [c.channel] } : {}),
        };
  let r;
  try {
    r = await fetch(`${ha.hassUrl}/api/services/${a[1]}/${a[2]}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ha.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error("Can't reach Home Assistant.");
  }
  if (r.status === 400 || r.status === 404)
    throw new Error(`Home Assistant has no action ${a[0]}, or it refused the message.`);
  if (!r.ok) throw new Error(`Home Assistant answered ${r.status}.`);
}

registerTest('changes', async (c) => {
  await callAction(c, {
    event: 'test',
    title: 'haview will post here',
    icon: '👋',
    message: 'From now on there is a message here each time the PIN is entered on a haview screen, with what was changed.',
  });
  return {
    ok: true,
    summary: `Home Assistant took a test message${c.channel ? ` for ${c.channel}` : ''}. Check that it arrived: Home Assistant doesn't tell haview when Slack refuses one.`,
  };
});

/** editing the connections; switching these messages off is still told in one */
const recordConnection = recorder(async (c, kind, text) => {
  const group = groupFor(c);
  await add(c, group, { kind: 'connection', text });
  if (kind === 'changes') await flush(group, true);
});
onConnectionEdit(recordConnection);

/* ---------- HTTP ---------- */

export async function handleHistory(req, res) {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'GET') return send(405, { ok: false, error: 'GET only' });
  await loadHistory();
  const q = new URL(req.url, 'http://x').searchParams;
  const kinds = GROUPS[q.get('kind') ?? ''];
  const mac = (q.get('mac') ?? '').toLowerCase();
  const app = q.get('app');
  const from = Number(q.get('before')) || Infinity;
  const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || 60));
  const hits = store.items.filter(
    (i) =>
      i.at < from &&
      (!kinds || kinds.has(i.kind)) &&
      (!mac || i.mac === mac) &&
      (app === null || (app === 'all' ? i.kind === 'device' : String(i.appId) === app)),
  );
  const c = posting();
  return send(200, {
    ok: true,
    items: hits.slice(0, limit).map(({ post, ...i }) => ({ ...i, ...(post ? { post } : {}) })),
    more: hits.length > limit,
    posting: c ? { channel: c.channel ?? '', waiting: store.outbox.length } : null,
  });
}
