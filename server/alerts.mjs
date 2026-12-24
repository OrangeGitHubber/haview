/**
 * System alerts: the messages of chat channels (Slack, Discord) and of
 * haview's own incoming webhooks, for the "System alerts" card.
 *
 *   GET  /alerts/sources                         → every alert source (one per connection)
 *   GET  /alerts/feed?sources=a,b&limit=N&profile=P
 *                                                → { items, unread } newest first, at most N
 *   POST /alerts/read { profile, sources }       → marks everything in those sources ('*' = all) read
 *   POST /alerts/read { profile, items: [{ source, id }] } → marks those alerts read
 *                                                  (both for that profile only).
 *                                                  Header X-Haview: 1 (same-origin guard).
 *   POST /hook/alerts/<id>/<secret>              → an incoming webhook (no sign-in; the secret
 *        or header Authorization: Bearer <secret>   is the key). Slack- and Discord-style
 *                                                  JSON, or plain text.
 *
 * A source key is "<kind>/<connection id>", e.g. "slack/3fa2b1c0".
 *
 * Slack and Discord channels are read every 30 s: whatever posts there (Home
 * Assistant, Unraid, scripts…) shows up, without changing the senders. haview
 * only reads them: marking an alert read here never touches Slack or Discord.
 *
 * Kept in /data/alerts/<kind>-<id>.json, the newest KEEP per source, so a
 * restart doesn't empty the card. Read state per profile in /data/alerts/read.json.
 */
import { mainAddress } from './addresses.mjs';
import { readFileSync } from 'node:fs';
import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DATA } from './config-store.mjs';
import {
  registerTest,
  registerInfo,
  onConnectionChange,
  connectionsOf,
  getConnectionConfig,
  isComplete,
  reportStatus,
  KINDS,
} from './connections.mjs';

const DIR = join(DATA, 'alerts');
/** alerts kept per source; a card shows at most MAX_SHOW */
export const KEEP = 200;
export const MAX_SHOW = 100;
const POLL_MS = 30_000;
const ALERT_KINDS = ['slack', 'discord', 'webhook'];
const MAX_TEXT = 4000;

/* ---------- the store ---------- */

/**
 * key → { items: [{ id, at, text, title?, author?, level, link? }] newest first,
 *         cursor: last message seen (Slack ts / Discord id), origin: the channel it came from,
 *         nextAt: no poll before then (back-off) }
 */
const feeds = new Map();
const loading = new Map();
const saveTimers = new Map();

/** 2: alerts carry md (their formatting); 3: Slack posts built from blocks
    (Home Assistant's reports) keep their whole body, not just the title */
const STORE_V = 3;
const fileOf = (key) => join(DIR, `${key.replace('/', '-')}.json`);

async function atomicWrite(file, data) {
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
  await rename(tmp, file);
}

function feed(key) {
  if (feeds.has(key)) return Promise.resolve(feeds.get(key));
  if (!loading.has(key))
    loading.set(
      key,
      (async () => {
        let f = { items: [], cursor: null, origin: null };
        try {
          const raw = JSON.parse(await readFile(fileOf(key), 'utf8'));
          if (Array.isArray(raw?.items)) f = { ...f, ...raw };
          // saved by an older reader (no formatting, block posts cut to their
          // title): read the channel's recent messages again once (add()
          // refreshes the ones already here)
          if (raw?.v !== STORE_V && !key.startsWith('webhook/')) f.cursor = null;
        } catch (e) {
          if (e.code !== 'ENOENT') console.warn(`alerts: can't read ${key}:`, e.message);
        }
        f.nextAt = 0;
        feeds.set(key, f);
        loading.delete(key);
        return f;
      })(),
    );
  return loading.get(key);
}

function save(key) {
  clearTimeout(saveTimers.get(key));
  saveTimers.set(
    key,
    setTimeout(() => {
      saveTimers.delete(key);
      const f = feeds.get(key);
      if (!f) return;
      atomicWrite(fileOf(key), { v: STORE_V, items: f.items, cursor: f.cursor, origin: f.origin }).catch((e) =>
        console.warn(`alerts: can't save ${key}:`, e.message),
      );
    }, 500),
  );
}

/** add new alerts (any order) and refresh ones already here (edited messages); returns how many were new */
function add(key, f, items) {
  const have = new Map(f.items.map((i) => [i.id, i]));
  const fresh = [];
  let changed = false;
  for (const i of items) {
    if (!i) continue;
    const old = have.get(i.id);
    if (!old) {
      have.set(i.id, i);
      fresh.push(i);
    } else if (old.text !== i.text || old.md !== i.md || old.title !== i.title) {
      Object.assign(old, { text: i.text, md: i.md, title: i.title, level: i.level });
      changed = true;
    }
  }
  if (fresh.length) f.items = [...fresh, ...f.items].sort((a, b) => b.at - a.at).slice(0, KEEP);
  if (fresh.length || changed) save(key);
  return fresh.length;
}

/** a channel changed (or the connection went): start that source afresh */
async function reset(key, origin) {
  const f = await feed(key);
  f.items = [];
  f.cursor = null;
  f.origin = origin;
  f.nextAt = 0;
  save(key);
}

/* ---------- making sense of a message ---------- */

/** Slack's emoji names (the iamcal emoji-data list Slack itself uses) → the emoji */
const EMOJI = JSON.parse(readFileSync(new URL('./emoji-names.json', import.meta.url), 'utf8'));
const emojify = (s) =>
  s.replace(/:skin-tone-[2-6]:/g, '').replace(/:([a-z0-9_+'-]+):/g, (m, name) => EMOJI[name] ?? m);

const BAD = ['🚨', '🔴', '❌', '⛔', '🛑', '🔥', '‼️'];
const WARN = ['⚠️', '⚠', '🟠', '🟡', '❗'];
const OK = ['✅', '✔️', '🟢'];

/*
 * Messages keep their formatting as light markup, Slack style: *bold* _italic_
 * ~strike~ `code`, ```code blocks``` and "> " quotes. An alert carries md (the
 * markup) when it has any, and text (plain) for previews and level detection.
 */

/** Slack's mrkdwn → markup: links, mentions and emoji names resolved, formatting kept */
export function slackMd(s) {
  return emojify(
    String(s ?? '')
      .replace(/<([^<>|]+)\|([^<>]+)>/g, (_, target, label) => (target.startsWith('#') ? `#${label}` : label))
      .replace(/<!(here|channel|everyone)>/g, '@$1')
      .replace(/<@([A-Z0-9]+)>/g, '@someone')
      .replace(/<#([A-Z0-9]+)>/g, '#channel')
      .replace(/<(https?:[^<>]+)>/g, '$1'),
  )
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

/** Discord's markdown → the same markup */
export function discordMd(s) {
  return emojify(
    String(s ?? '')
      .replace(/<@!?(\d+)>/g, '@someone')
      .replace(/<#(\d+)>/g, '#channel')
      .replace(/<a?:(\w+):\d+>/g, ':$1:')
      .replace(/^#{1,3} +(.+)$/gm, '**$1**')
      .replace(/\*\*([^*\n]+)\*\*/g, '\u0001$1\u0001')
      .replace(/__([^_\n]+)__/g, '_$1_')
      .replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1_$2_')
      .replace(/~~([^~\n]+)~~/g, '~$1~')
      .replace(/\u0001/g, '*'),
  ).trim();
}

const MARK = (c) =>
  new RegExp(`(^|[\\s(])\\${c}(?=\\S)([^${c}\\n]*?\\S)\\${c}(?=[\\s).,!?:;'"]|$)`, 'gm');
/** markup → plain text */
export function stripMd(s) {
  return String(s ?? '')
    .replace(/```\n?([\s\S]*?)\n?```/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(MARK('*'), '$1$2')
    .replace(MARK('_'), '$1$2')
    .replace(MARK('~'), '$1$2')
    .replace(/^> ?/gm, '')
    .trim();
}

/** Slack's mrkdwn → plain text */
export const slackText = (s) => stripMd(slackMd(s));
/** Discord's markdown → plain text */
export const discordText = (s) => stripMd(discordMd(s));

/** '#ff0000', 'danger', 0xff0000 → 'bad' | 'warn' | 'ok' | null */
export function colorLevel(c) {
  if (c === undefined || c === null || c === '') return null;
  if (c === 'danger') return 'bad';
  if (c === 'warning') return 'warn';
  if (c === 'good') return 'ok';
  let n;
  if (typeof c === 'number') n = c;
  else {
    const m = String(c).match(/^#?([0-9a-f]{6})$/i);
    if (!m) return null;
    n = parseInt(m[1], 16);
  }
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.15) return null; // grey: no meaning
  let h;
  if (max === r) h = (60 * ((g - b) / (max - min)) + 360) % 360;
  else if (max === g) h = 60 * ((b - r) / (max - min)) + 120;
  else h = 60 * ((r - g) / (max - min)) + 240;
  if (h < 18 || h >= 330) return 'bad';
  if (h < 65) return 'warn';
  if (h >= 80 && h < 170) return 'ok';
  return null;
}

/** a level word a sender gave ('critical', 'warning', 'high', 'success', 5…) */
export function wordLevel(w) {
  const s = String(w ?? '')
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (/^(critical|crit|alert|error|err|fatal|emergency|emerg|urgent|high|max|5|4|danger|bad|failure|failed)$/.test(s))
    return 'bad';
  if (/^(warning|warn|medium|3)$/.test(s)) return 'warn';
  if (/^(ok|good|success|resolved|recovered)$/.test(s)) return 'ok';
  if (/^(info|normal|notice|low|min|1|2|debug)$/.test(s)) return 'info';
  return null;
}

/** what the start of the text says: an emoji, or Unraid's "Warning [SERVER] - …" */
export function textLevel(text) {
  const t = String(text ?? '').trim();
  const head = t.slice(0, 4);
  if (BAD.some((e) => head.includes(e))) return 'bad';
  if (WARN.some((e) => head.includes(e))) return 'warn';
  if (OK.some((e) => head.includes(e))) return 'ok';
  const word = t.match(/^(alert|critical|error|warning|normal)\b/i)?.[1];
  return word ? wordLevel(word) : null;
}

const clip = (s, n = MAX_TEXT) => {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const plain = (s) => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');

/** one alert from its parts; null when there is nothing to show */
function makeAlert({ id, at, text, md, title, author, level, color }) {
  const mark = md ? clip(plain(md)) : '';
  const body = clip(plain(md ? stripMd(md) : text));
  const head = clip(plain(title), 200);
  if (!body && !head) return null;
  return {
    id: String(id),
    at: Number.isFinite(at) ? at : Date.now(),
    text: body,
    ...(mark && mark !== body ? { md: mark } : {}),
    ...(head ? { title: head } : {}),
    ...(author ? { author: clip(plain(author), 80) } : {}),
    level: wordLevel(level) ?? colorLevel(color) ?? textLevel(head || body) ?? 'info',
  };
}

/* ---------- Slack ---------- */

const SKIP_SUBTYPES = new Set([
  'channel_join',
  'channel_leave',
  'channel_topic',
  'channel_purpose',
  'channel_name',
  'channel_archive',
  'channel_unarchive',
  'group_join',
  'group_leave',
  'pinned_item',
  'unpinned_item',
  'bot_add',
  'bot_remove',
  'message_deleted',
  'message_changed',
]);

const SLACK_ERRORS = {
  invalid_auth: 'Slack refused the token. Use the Bot User OAuth Token (xoxb-…).',
  not_authed: 'Slack refused the token. Use the Bot User OAuth Token (xoxb-…).',
  account_inactive: 'That Slack app was removed or its token was revoked.',
  token_revoked: 'That Slack token was revoked.',
  channel_not_found:
    "Slack can't find that channel for this app. For a private channel, invite the app first.",
  ratelimited: 'Slack asks haview to slow down.',
};

async function slackCall(token, method, params = {}) {
  const u = new URL(`https://slack.com/api/${method}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  let r;
  try {
    r = await fetch(u, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Can't reach slack.com.");
  }
  if (r.status === 429) {
    const e = new Error(SLACK_ERRORS.ratelimited);
    e.retryAfter = Number(r.headers.get('retry-after')) || 60;
    throw e;
  }
  const body = await r.json().catch(() => null);
  if (!body) throw new Error(`Slack answered ${r.status}.`);
  if (!body.ok) {
    const code = body.error ?? 'unknown_error';
    let msg = SLACK_ERRORS[code] ?? `Slack said: ${code}.`;
    if (code === 'missing_scope')
      msg = `The Slack app needs the ${body.needed ?? 'right'} scope. Add it under OAuth & Permissions, then reinstall the app.`;
    if (code === 'not_in_channel') msg = 'not_in_channel';
    const e = new Error(msg);
    e.code = code;
    throw e;
  }
  return body;
}

/** channel ID ('C0123ABC') or name ('#alerts') → { id, name } */
const slackChannels = new Map();
async function slackChannel(token, value) {
  const v = String(value ?? '').trim();
  const cacheKey = `${createHash('sha256').update(token).digest('hex').slice(0, 12)}:${v}`;
  if (slackChannels.has(cacheKey)) return slackChannels.get(cacheKey);
  let ch;
  if (/^[CGD][A-Z0-9]{6,}$/.test(v)) {
    try {
      const info = await slackCall(token, 'conversations.info', { channel: v });
      ch = { id: v, name: info.channel?.name ?? v };
    } catch (e) {
      // without channels:read the ID still works for reading
      if (e.code !== 'missing_scope') throw e;
      ch = { id: v, name: v };
    }
  } else {
    const name = v.replace(/^#/, '').toLowerCase();
    let cursor = '';
    for (let page = 0; page < 10 && !ch; page++) {
      const r = await slackCall(token, 'conversations.list', {
        types: 'public_channel,private_channel',
        exclude_archived: true,
        limit: 1000,
        ...(cursor ? { cursor } : {}),
      });
      const hit = (r.channels ?? []).find((c) => c.name?.toLowerCase() === name);
      if (hit) ch = { id: hit.id, name: hit.name };
      cursor = r.response_metadata?.next_cursor ?? '';
      if (!cursor) break;
    }
    if (!ch)
      throw new Error(
        `Slack has no channel called #${name} that this app can see. For a private channel, invite the app first, or enter the channel ID.`,
      );
  }
  slackChannels.set(cacheKey, ch);
  return ch;
}

/**
 * Slack Block Kit → { title, body }: a header block is the title, sections
 * (and their fields) and context lines (a footer) the body, one paragraph per
 * block as Slack shows them. rich_text blocks are skipped: Slack adds them to
 * typed messages, whose text already says the same.
 */
export function slackBlocks(blocks) {
  let title = '';
  const paras = [];
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'header') {
      const t = slackText(b.text?.text);
      if (!t) continue;
      if (!title) title = t;
      else paras.push(`*${t}*`);
    } else if (b.type === 'section') {
      const p = [slackMd(b.text?.text)];
      for (const f of Array.isArray(b.fields) ? b.fields : []) p.push(slackMd(f?.text));
      const t = p.filter(Boolean).join('\n');
      if (t) paras.push(t);
    } else if (b.type === 'context') {
      const t = (Array.isArray(b.elements) ? b.elements : [])
        .map((e) => (e?.type === 'image' ? '' : slackMd(e?.text)))
        .filter(Boolean)
        .join('  ');
      if (t) paras.push(t);
    }
  }
  return { title, body: paras.join('\n\n') };
}

/** a message's own text, unless blocks carry the message: then it is only the
    notification fallback (Home Assistant sends the header there) */
function textBesideBlocks(text, blk) {
  if (blk.body) return '';
  const t = slackMd(text);
  const bare = (s) => stripMd(s).replace(/@(here|channel|everyone)\s*/g, '').trim();
  return blk.title && bare(t) === bare(blk.title) ? '' : t;
}

export function slackAlert(m) {
  if (!m?.ts || (m.subtype && SKIP_SUBTYPES.has(m.subtype))) return null;
  const att = Array.isArray(m.attachments) ? m.attachments : [];
  const blk = slackBlocks(m.blocks);
  const parts = [blk.body, textBesideBlocks(m.text, blk)];
  let title = blk.title;
  let color;
  for (const a of att) {
    if (!title && a.title) title = slackText(a.title);
    color ??= a.color;
    const t = slackMd(a.pretext) || '';
    const body = slackMd(a.text) || (!m.text ? slackMd(a.fallback) : '');
    for (const f of Array.isArray(a.fields) ? a.fields : [])
      if (f?.title || f?.value)
        parts.push(f.title ? `*${slackText(f.title)}*: ${slackMd(f.value)}` : slackMd(f.value));
    parts.push(t, body);
  }
  const text = [...new Set(parts.filter(Boolean))].join('\n');
  return makeAlert({
    id: m.ts,
    at: Math.round(Number(m.ts) * 1000),
    md: text,
    title,
    author: m.username || m.bot_profile?.name || m.user_profile?.real_name || '',
    color: color ? (/^[0-9a-f]{6}$/i.test(color) ? `#${color}` : color) : undefined,
  });
}

async function pollSlack(key, c) {
  const ch = await slackChannel(c.token, c.channel);
  const f = await feed(key);
  if (f.origin !== ch.id) await reset(key, ch.id);
  const params = { channel: ch.id, limit: f.cursor ? 200 : 100 };
  if (f.cursor) Object.assign(params, { oldest: f.cursor, inclusive: false });
  let r;
  try {
    r = await slackCall(c.token, 'conversations.history', params);
  } catch (e) {
    if (e.code === 'not_in_channel')
      throw new Error(`Invite the app to #${ch.name} first: /invite @<app name> in that channel.`);
    throw e;
  }
  const msgs = Array.isArray(r.messages) ? r.messages : [];
  for (const m of msgs) if (!f.cursor || Number(m.ts) > Number(f.cursor)) f.cursor = m.ts;
  add(key, f, msgs.map(slackAlert));
  if (msgs.length) save(key);
}

registerTest('slack', async (c) => {
  if (!/^xox[bp]-/.test(String(c.token ?? '')))
    return {
      ok: false,
      error: 'That is not a Slack token. Use the Bot User OAuth Token, which starts with xoxb-.',
    };
  const who = await slackCall(c.token, 'auth.test');
  let ch;
  try {
    ch = await slackChannel(c.token, c.channel);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  try {
    await slackCall(c.token, 'conversations.history', { channel: ch.id, limit: 1 });
  } catch (e) {
    if (e.code === 'not_in_channel')
      return {
        ok: false,
        error: `The app isn't in #${ch.name}. In Slack, type /invite @${who.user ?? 'the app'} in #${ch.name}, then try again.`,
      };
    return { ok: false, error: e.message };
  }
  return {
    ok: true,
    summary: `Reading #${ch.name} in ${who.team ?? 'Slack'} as @${who.user ?? 'the app'}.`,
  };
});

/* ---------- Discord ---------- */

const DISCORD = 'https://discord.com/api/v10';
const DISCORD_EPOCH = 1420070400000n;

export const snowflakeTime = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

async function discordGet(token, path) {
  let r;
  try {
    r = await fetch(DISCORD + path, {
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': 'DiscordBot (https://github.com/haview, 1)',
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error("Can't reach discord.com.");
  }
  if (r.status === 429) {
    const body = await r.json().catch(() => ({}));
    const e = new Error('Discord asks haview to slow down.');
    e.retryAfter = Math.ceil(Number(body.retry_after) || 60);
    throw e;
  }
  if (r.status === 401) throw new Error('Discord refused the bot token.');
  if (r.status === 403)
    throw new Error(
      "The bot can't read that channel. Give it View Channel and Read Message History there.",
    );
  if (r.status === 404) throw new Error("Discord can't find that channel. Check the channel ID.");
  if (!r.ok) throw new Error(`Discord answered ${r.status}.`);
  return r.json();
}

export function discordAlert(m) {
  if (!m?.id || (m.type !== 0 && m.type !== 19)) return null; // normal messages and replies
  const embeds = Array.isArray(m.embeds) ? m.embeds : [];
  const parts = [discordMd(m.content)];
  let title = '';
  let color;
  for (const e of embeds) {
    if (!title && e.title) title = discordText(e.title);
    color ??= e.color;
    parts.push(discordMd(e.description));
    for (const f of Array.isArray(e.fields) ? e.fields : [])
      if (f?.name || f?.value)
        parts.push(f.name ? `*${discordText(f.name)}*: ${discordMd(f.value)}` : discordMd(f.value));
  }
  return makeAlert({
    id: m.id,
    at: snowflakeTime(m.id),
    md: parts.filter(Boolean).join('\n'),
    title,
    author: m.author?.global_name || m.author?.username || '',
    color,
  });
}

function discordChannelId(v) {
  const s = String(v ?? '').trim();
  return /^\d{15,25}$/.test(s) ? s : null;
}

async function pollDiscord(key, c) {
  const id = discordChannelId(c.channel);
  if (!id) throw new Error('The channel ID should be a long number.');
  const f = await feed(key);
  if (f.origin !== id) await reset(key, id);
  const q = f.cursor ? `?after=${f.cursor}&limit=100` : '?limit=100';
  const msgs = await discordGet(c.token, `/channels/${id}/messages${q}`);
  if (!Array.isArray(msgs)) return;
  for (const m of msgs) if (!f.cursor || BigInt(m.id) > BigInt(f.cursor)) f.cursor = m.id;
  add(key, f, msgs.map(discordAlert));
  if (msgs.length) save(key);
}

registerTest('discord', async (c) => {
  const id = discordChannelId(c.channel);
  if (!id)
    return {
      ok: false,
      error:
        'The channel ID is a long number. In Discord: User Settings → Advanced → Developer Mode on, then right-click the channel → Copy Channel ID.',
    };
  const me = await discordGet(c.token, '/users/@me');
  const ch = await discordGet(c.token, `/channels/${id}`);
  const msgs = await discordGet(c.token, `/channels/${id}/messages?limit=10`);
  const others = (Array.isArray(msgs) ? msgs : []).filter((m) => m.author?.id !== me.id);
  const blank = others.length > 0 && others.every((m) => !m.content && !(m.embeds ?? []).length);
  return {
    ok: true,
    summary: `Reading #${ch.name ?? id} as ${me.username}.`,
    features: [
      {
        name: 'Message text',
        ok: !blank,
        note: blank
          ? 'Discord sends the messages empty: turn on Message Content Intent for the bot (Developer Portal → your app → Bot).'
          : undefined,
      },
    ],
  };
});

/* ---------- incoming webhooks ---------- */

const PUBLIC_URL = mainAddress().url;
export const hookPath = (id) => `/hook/alerts/${id}`;

registerTest('webhook', async (c) => {
  const s = String(c.secret ?? '');
  if (s.length < 16 || !/^[A-Za-z0-9_-]+$/.test(s))
    return {
      ok: false,
      error: 'Make the secret at least 16 letters and digits (or use "Make one").',
    };
  return {
    ok: true,
    summary: `Send alerts to ${PUBLIC_URL || ''}${hookPath(c.id)}/<secret>.`,
  };
});

registerInfo('webhook', (conn) => [
  { label: 'Send alerts to', value: `${PUBLIC_URL || ''}${hookPath(conn.id)}/<secret>`, copy: true },
]);

const sameSecret = (a, b) => {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
};

/** per-hook and per-address counters, one minute each */
const hits = new Map();
function tooMany(name, max) {
  const now = Date.now();
  const h = hits.get(name);
  if (!h || now - h.since > 60_000) {
    hits.set(name, { since: now, n: 1 });
    return false;
  }
  return ++h.n > max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (now - h.since > 60_000) hits.delete(k);
}, 60_000).unref();

/** what a sender posted → an alert (Slack, Discord, ntfy-ish or plain text) */
export function hookAlert(body) {
  const id = `${Date.now()}-${randomBytes(3).toString('hex')}`;
  if (typeof body === 'string')
    return makeAlert({ id, at: Date.now(), text: body, level: null });
  if (!body || typeof body !== 'object') return null;
  const parts = [];
  const blk = slackBlocks(body.blocks);
  let title = body.title ?? body.subject ?? body.event ?? '';
  if (!title) title = blk.title;
  let color = body.color;
  const fmt = body.content !== undefined || body.embeds ? discordMd : slackMd;
  const own = body.text ?? body.content ?? body.message ?? body.body ?? body.description ?? '';
  parts.push(blk.body, fmt === slackMd ? textBesideBlocks(own, blk) : fmt(own));
  for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
    if (!title && a?.title) title = slackText(a.title);
    color ??= a?.color;
    parts.push(slackMd(a?.pretext), slackMd(a?.text) || slackMd(a?.fallback));
  }
  for (const e of Array.isArray(body.embeds) ? body.embeds : []) {
    if (!title && e?.title) title = discordText(e.title);
    color ??= e?.color;
    parts.push(discordMd(e?.description));
  }
  return makeAlert({
    id,
    at: Date.now(),
    md: [...new Set(parts.filter(Boolean))].join('\n'),
    title: typeof title === 'string' ? slackText(title) : '',
    author: body.username ?? body.source ?? body.sender ?? '',
    level: body.level ?? body.severity ?? body.priority ?? body.importance,
    color: typeof color === 'string' && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : color,
  });
}

async function readBody(req, max = 64_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) throw new Error('too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** POST /hook/alerts/<id>[/<secret>] — no sign-in, the secret is the key */
export async function handleAlertHook(req, res, path) {
  const say = (code, text) => {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(text);
  };
  const ip = req.socket.remoteAddress ?? '?';
  if (tooMany(`ip:${ip}`, 120)) return say(429, 'slow down');
  if (req.method !== 'POST') return say(405, 'POST only');
  const m = path.match(/^\/hook\/alerts\/([a-z0-9-]{1,40})(?:\/([A-Za-z0-9_-]{1,200}))?\/?$/);
  const given =
    m?.[2] ?? String(req.headers.authorization ?? '').match(/^Bearer\s+(\S+)$/i)?.[1] ?? '';
  const c = m ? getConnectionConfig('webhook', m[1]) : null;
  // the same answer for an unknown hook and a wrong secret
  if (!c || !c.secret || !given || !sameSecret(given, c.secret)) {
    if (tooMany(`bad:${ip}`, 20)) return say(429, 'slow down');
    return say(404, 'not found');
  }
  if (tooMany(`hook:${c.id}`, 60)) return say(429, 'slow down');

  let raw;
  try {
    raw = await readBody(req);
  } catch {
    return say(413, 'too large');
  }
  const type = String(req.headers['content-type'] ?? '').toLowerCase();
  let body = raw;
  if (type.includes('application/x-www-form-urlencoded')) {
    // Slack's older form: payload={json}
    const p = new URLSearchParams(raw);
    body = p.get('payload') ?? p.get('text') ?? p.get('message') ?? raw;
    try {
      body = JSON.parse(body);
    } catch {
      /* plain text */
    }
  } else if (type.includes('json') || /^\s*[{[]/.test(raw)) {
    try {
      body = JSON.parse(raw);
    } catch {
      return say(400, 'invalid JSON');
    }
  }
  const alert = hookAlert(body);
  if (!alert) return say(400, 'no text');
  const key = `webhook/${c.id}`;
  const f = await feed(key);
  add(key, f, [alert]);
  reportStatus('webhook', c.id, { ok: true });
  return say(200, 'ok'); // what Slack's own webhooks answer
}

/* ---------- reading the channels ---------- */

const POLLERS = { slack: pollSlack, discord: pollDiscord };

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    for (const kind of Object.keys(POLLERS)) {
      for (const conn of connectionsOf(kind)) {
        const c = getConnectionConfig(kind, conn.id);
        if (!isComplete(kind, c)) continue;
        const key = `${kind}/${c.id}`;
        const f = await feed(key);
        if (Date.now() < f.nextAt) continue;
        try {
          await POLLERS[kind](key, c);
          f.fails = 0;
          f.nextAt = 0;
          reportStatus(kind, c.id, { ok: true });
        } catch (e) {
          f.fails = (f.fails ?? 0) + 1;
          const wait = e.retryAfter
            ? e.retryAfter * 1000
            : Math.min(30 * 60_000, POLL_MS * 2 ** Math.min(f.fails, 6));
          f.nextAt = Date.now() + wait;
          reportStatus(kind, c.id, { ok: false, error: e.message, until: f.nextAt });
          if (f.fails === 1) console.warn(`alerts: ${key}: ${e.message}`);
        }
      }
    }
  } finally {
    ticking = false;
  }
}

const sourceKeys = () =>
  ALERT_KINDS.flatMap((kind) => connectionsOf(kind).map((c) => `${kind}/${c.id}`));

for (const kind of ALERT_KINDS)
  onConnectionChange(kind, async () => {
    slackChannels.clear();
    // a removed connection takes its alerts with it
    const live = new Set(sourceKeys());
    for (const key of [...feeds.keys()])
      if (key.startsWith(`${kind}/`) && !live.has(key)) {
        feeds.delete(key);
        unlink(fileOf(key)).catch(() => {});
      }
    for (const key of live) {
      const f = feeds.get(key);
      if (f) f.nextAt = 0;
    }
    if (kind !== 'webhook') void tick();
  });

if (process.env.ALERTS_POLL !== '0') {
  setTimeout(() => void tick(), 3000).unref();
  setInterval(() => void tick(), POLL_MS).unref();
}

/* ---------- read state, per profile ---------- */

/** profile → source key → { upTo: newest alert time read with "mark all", ids: [read one by one] } */
let readState = null;
let readSaveTimer = null;
const READ_FILE = join(DIR, 'read.json');

async function reads() {
  if (readState) return readState;
  try {
    readState = JSON.parse(await readFile(READ_FILE, 'utf8')) ?? {};
  } catch {
    readState = {};
  }
  return readState;
}

function saveReads() {
  clearTimeout(readSaveTimer);
  readSaveTimer = setTimeout(() => {
    atomicWrite(READ_FILE, readState).catch((e) =>
      console.warn("alerts: can't save read.json:", e.message),
    );
  }, 300);
}

const isUnread = (r, item) => !(r && (item.at <= r.upTo || r.ids?.includes(item.id)));

/* ---------- HTTP ---------- */

function json(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function sources() {
  return ALERT_KINDS.flatMap((kind) =>
    connectionsOf(kind).map((c) => ({
      key: `${kind}/${c.id}`,
      kind,
      kindName: KINDS[kind].name,
      name: c.name,
    })),
  );
}

const cleanProfile = (p) =>
  String(p ?? '')
    .trim()
    .slice(0, 80) || 'Default';

const askedSources = (raw) =>
  String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[a-z]+\/[a-z0-9-]{1,40}$/.test(s));

export async function handleAlerts(req, res) {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;

  if (path === '/alerts/sources' && req.method === 'GET') return json(res, 200, { sources: sources() });

  if (path === '/alerts/feed' && req.method === 'GET') {
    const live = new Set(sourceKeys());
    const keys = askedSources(url.searchParams.get('sources'));
    const want = keys.length ? keys.filter((k) => live.has(k)) : [...live];
    const limit = Math.max(1, Math.min(MAX_SHOW, Number(url.searchParams.get('limit')) || 20));
    const profile = cleanProfile(url.searchParams.get('profile'));
    // unread=1: only the unread ones (the header's alert pill)
    const unreadOnly = url.searchParams.get('unread') === '1';
    const r = (await reads())[profile] ?? {};
    const names = Object.fromEntries(sources().map((s) => [s.key, s.name]));
    let all = [];
    let unread = 0;
    for (const key of want) {
      const f = await feed(key);
      for (const i of f.items) {
        const u = isUnread(r[key], i);
        if (u) unread++;
        else if (unreadOnly) continue;
        all.push({ ...i, source: key, sourceName: names[key], unread: u });
      }
    }
    all.sort((a, b) => b.at - a.at);
    return json(res, 200, {
      items: all.slice(0, limit),
      unread,
      missing: keys.filter((k) => !live.has(k)),
      configured: live.size > 0,
    });
  }

  if (path === '/alerts/read' && req.method === 'POST') {
    const site = req.headers['sec-fetch-site'];
    if ((site && site !== 'same-origin') || req.headers['x-haview'] !== '1')
      return json(res, 403, { ok: false, error: 'Cross-site request refused.' });
    let body;
    try {
      body = JSON.parse((await readBody(req, 50_000)) || '{}');
    } catch {
      return json(res, 400, { ok: false, error: 'Invalid JSON.' });
    }
    const live = new Set(sourceKeys());
    const profile = cleanProfile(body.profile);
    const state = await reads();
    const mine = (state[profile] ??= {});
    // { items: [{ source, id }] } marks those; { sources: [...] } marks everything in them
    const one = Array.isArray(body.items)
      ? body.items.slice(0, 500).filter((i) => i && live.has(String(i.source)))
      : null;
    const keys = one
      ? [...new Set(one.map((i) => String(i.source)))]
      : body.sources === '*'
        ? [...live]
        : (Array.isArray(body.sources) ? body.sources : askedSources(body.sources))
          .map(String)
          .filter((k) => live.has(k));
    for (const key of keys) {
      const f = await feed(key);
      const r = (mine[key] ??= { upTo: 0, ids: [] });
      if (!one) {
        r.upTo = Math.max(r.upTo, ...f.items.map((i) => i.at), 0);
        r.ids = [];
      } else {
        const known = new Set(f.items.map((i) => i.id));
        for (const i of one)
          if (String(i.source) === key && known.has(String(i.id)) && !r.ids.includes(String(i.id)))
            r.ids.push(String(i.id));
        // only ids still newer than upTo matter
        const keep = new Set(f.items.filter((i) => i.at > r.upTo).map((i) => i.id));
        r.ids = r.ids.filter((id) => keep.has(id)).slice(-KEEP);
      }
    }
    saveReads();
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { ok: false, error: 'Not found' });
}

/** tests only */
export const __tick = tick;
