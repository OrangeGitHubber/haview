/**
 * Change history: who unlocked changes with the PIN, on which screen, and what
 * was changed, plus a chat message about it.
 *
 *   GET /config/history?kind=firewall|settings|pin&mac=&app=&before=&limit=
 *        → { items, more, posting }   newest first; looking needs no PIN.
 *        Without a filter: one item per PIN entry, with what was done in `did`
 *   POST /config/history { what, … }   something done in Home Assistant (ACTIONS)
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
import { hasAddress, mainAddress } from './addresses.mjs';
import {
  getConnectionConfig,
  isComplete,
  onConnectionEdit,
  registerTest,
  reportStatus,
} from './connections.mjs';
import { describeProfile, describePills, entitiesIn } from './describe.mjs';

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
  settings: new Set(['profile', 'pills', 'connection', 'passkey', 'action']),
  pin: new Set(['wrong', 'lockout', 'pin']),
};

/* ---------- the store ---------- */

/**
 * items, newest first: { id, at, kind, group, text, lines?, who, screen, profile?,
 *   on?, mac?, device?, appId?, app?, tries?, why?, name?, post? }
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

export const recordUnlock = recorder(async (c, token, why) => {
  const w = wrongs.get(c.key);
  wrongs.delete(c.key);
  const tries = w && c.at - w.at < WRONG_MS ? w.tries : 0;
  const group = groupOfToken(token);
  if (tries) {
    // one message about both: the wrong tries move into this group
    for (const i of store.items) if (i.group === w.group && i.post === 'wait') i.group = group;
    cancel(w.group);
  }
  await add(c, group, {
    kind: 'unlock',
    text: 'PIN entered',
    ...(clean(why) ? { why: clean(why, 80) } : {}),
    ...(tries ? { tries } : {}),
  });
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

/* ---------- dashboards and pills: what is different ---------- */

/** entity id → { name, at }: names in Home Assistant, '' = none found */
const haNames = new Map();
const NAME_MS = 60 * 60e3;
const knownNames = () => Object.fromEntries([...haNames].flatMap(([id, n]) => (n.name ? [[id, n.name]] : [])));

/** look up the names of these entities; true when there are new ones */
async function learnNames(ids) {
  const want = ids.filter((id) => !(Date.now() - haNames.get(id)?.at < NAME_MS)).slice(0, 40);
  const ha = want.length ? await getConnection().catch(() => null) : null;
  if (!ha) return false;
  const signal = AbortSignal.timeout(2500);
  const got = await Promise.all(
    want.map(async (id) => {
      try {
        const r = await fetch(`${ha.hassUrl}/api/states/${id}`, {
          headers: { Authorization: `Bearer ${ha.token}` },
          signal,
        });
        if (!r.ok && r.status !== 404) return false;
        const name = clean(r.ok ? (await r.json())?.attributes?.friendly_name : '', 60);
        haNames.set(id, { name, at: Date.now() });
        return !!name;
      } catch {
        return false; // no answer: the id will do
      }
    }),
  );
  return got.some(Boolean);
}

/** entry id → how it was before this entry's first save */
const before = new Map();

/**
 * A dashboard or the shared pills were saved. The editor saves at every step,
 * so saves made with the same unlock become one entry: the difference with how
 * it was at the start.
 */
async function addDiff(c, { kind, name, text, created, old, now, describe }) {
  const group = groupFor(c);
  let e = store.items.find((i) => i.group === group && i.kind === kind && i.name === name && before.has(i.id));
  const was = e ? before.get(e.id) : old;
  const lines = () => (was ? describe(was, now, knownNames()) : []);
  const l = lines();
  if (e && !l.length) {
    // changed back: nothing left to tell
    store.items.splice(store.items.indexOf(e), 1);
    before.delete(e.id);
    return save();
  }
  if (e) {
    Object.assign(e, { lines: l, until: c.at });
    await save();
    schedule(group);
  } else {
    if (old && !l.length) return;
    e = await add(c, group, { kind, name, text: old ? text : created, ...(l.length ? { lines: l } : {}) });
    if (!old) return;
    const { id } = e;
    before.set(id, old);
    // without messages nothing closes the entry; a long pause does
    setTimeout(() => before.delete(id), EDIT_MAX_WAIT_MS).unref();
  }
  // saved with the ids first, because asking Home Assistant takes a moment
  if (await learnNames(entitiesIn(was, now))) {
    e.lines = lines();
    await save();
  }
}

export const recordProfile = recorder((c, name, old, now) =>
  addDiff(c, {
    kind: 'profile',
    name,
    text: `Dashboard “${name}” changed`,
    created: `Dashboard “${name}” created`,
    old,
    now,
    describe: describeProfile,
  }),
);

/** the header pills every dashboard shares: { alerts, names } */
export const recordPills = recorder((c, old, now) =>
  addDiff(c, {
    kind: 'pills',
    name: 'shared',
    text: 'Header pills shared by every dashboard changed',
    old: old ?? {},
    now,
    describe: (a, b, names) => describePills(a?.alerts, b?.alerts, { ...names, ...a?.names, ...b?.names }),
  }),
);

/** done in Home Assistant from a screen, after the PIN: the screen reports it */
const ACTIONS = {
  batteryReplaced: (b) => `Batteries of ${clean(b.name, 60) || 'a device'} marked as replaced`,
  batteryNotReplaced: (b) => `Batteries of ${clean(b.name, 60) || 'a device'} marked as not replaced`,
  usenetBlock: (b) => `Usenet block of ${Math.round(Number(b.gb) * 10) / 10 || '?'} GB added`,
};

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
  if (unlock?.why && isFirst) facts.push(`🎯 asked for: ${esc(unlock.why)}`);

  const parts = [facts.join('  ·  ')];
  if (lockout) parts.push('Changes are locked on every screen for 15 minutes.');
  if (fw.length) parts.push(block('Firewall', firewallLines(fw)));
  for (const i of other)
    parts.push(i.lines?.length ? block(esc(i.text), i.lines.map((l) => `• ${esc(l)}`)) : `*${esc(i.text)}*`);
  if (unlock && isFirst && !fw.length && !other.length) parts.push('Nothing changed yet. If something does, another message follows.');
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
  return hasAddress() ? mainAddress().hostname : 'haview';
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

export async function handleHistory(req, res, { email, readBody }) {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'POST') {
    // guardWrite (server.mjs) has checked the PIN
    if (req.headers['x-haview'] !== '1') return send(403, { ok: false, error: 'Cross-site request refused.' });
    const b = await readBody(req).catch(() => null);
    const say = typeof b?.what === 'string' && Object.hasOwn(ACTIONS, b.what) ? ACTIONS[b.what] : null;
    if (!say) return send(400, { ok: false, error: 'Unknown action.' });
    void recordChange(req, email, { kind: 'action', text: say(b) });
    return send(200, { ok: true });
  }
  if (req.method !== 'GET') return send(405, { ok: false, error: 'GET or POST only' });
  await loadHistory();
  const q = new URL(req.url, 'http://x').searchParams;
  const kinds = GROUPS[q.get('kind') ?? ''];
  const mac = (q.get('mac') ?? '').toLowerCase();
  const app = q.get('app');
  const from = Number(q.get('before')) || Infinity;
  const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || 60));
  // everything: one entry per PIN, holding what was done with it
  const byPin = !kinds && !mac && app === null;
  const did = new Map(byPin ? store.items.filter((i) => i.kind === 'unlock').map((i) => [i.group, []]) : []);
  const hits = store.items.filter((i) => {
    if (byPin && i.kind !== 'unlock' && did.has(i.group)) {
      // the wrong tries before it are counted on the PIN entry itself
      if (i.kind !== 'wrong') did.get(i.group).unshift(i);
      return false;
    }
    return (
      i.at < from &&
      (!kinds || kinds.has(i.kind)) &&
      (!mac || i.mac === mac) &&
      (app === null || (app === 'all' ? i.kind === 'device' : String(i.appId) === app))
    );
  });
  const c = posting();
  return send(200, {
    ok: true,
    items: hits
      .slice(0, limit)
      .map((i) => (byPin && i.kind === 'unlock' ? { ...i, did: did.get(i.group) } : i)),
    more: hits.length > limit,
    posting: c ? { channel: c.channel ?? '', waiting: store.outbox.length } : null,
  });
}
