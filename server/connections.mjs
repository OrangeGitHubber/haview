/**
 * Connections: every outside service haview talks to, in one place
 * (Settings → Connections). Home Assistant is required; the rest are optional.
 *
 *   GET    /config/connections                     → every kind, its connections and their state
 *   PUT    /config/connections/<kind>/<id|new>     → { name?, values, secrets } checks it, then saves it
 *   POST   /config/connections/<kind>/<id>/test    → checks the saved connection again
 *   DELETE /config/connections/<kind>/<id>         → forgets it (not Home Assistant)
 *
 * Rules (see docs/connections.md):
 *  - A connection is saved only after it works (each module registers a test).
 *  - Passwords, tokens and keys are write-only: nothing here ever sends one
 *    back to a browser. The page only learns that one is saved, and since when.
 *  - Changing an address forgets the secrets saved for it, so a changed
 *    address can't be used to collect a saved password: they must be typed again.
 *  - Settings in the container (env vars, *_FILE) win. Such a connection is
 *    shown as "set by the container" and can't be changed here.
 *  - Changing anything needs an admin login (HAVIEW_ADMIN_EMAILS, or
 *    TRAFFIC_BLOCK_EMAILS from before; nobody when neither is set), the PIN
 *    (guardWrite in server.mjs) and "confirm it's you" with a passkey or an
 *    authenticator code in the last 10 minutes (stepup.mjs, auth.mjs
 *    reauthUntil). Only Home Assistant's very first setup is exempt.
 *
 * Stored in /data/connections/<kind>.json (mode 600), one file per kind,
 * written atomically. The older files (connection.json, plugins/envview.json)
 * are read once to move them over and are left in place, so an older haview
 * started on the same /data still finds them.
 */
import { readFileSync } from 'node:fs';
import { readFile, writeFile, mkdir, rename, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const env = process.env;
const DATA = env.DATA_DIR || '/data';
const DIR = join(DATA, 'connections');
const FORMAT = 1;

/* ---------- the kinds of connection ---------- */

/**
 * field kinds: 'url' (an address; changing it forgets the secrets), 'text',
 * 'secret' (write-only), 'bool'.
 * env: field key → container variable; a secret also reads <VAR>_FILE.
 */
export const KINDS = {
  ha: {
    name: 'Home Assistant',
    required: true,
    multi: false,
    hint: 'Everything on the dashboard comes from Home Assistant. Required.',
    fields: [
      {
        key: 'url',
        label: 'Address',
        kind: 'url',
        required: true,
        placeholder: 'http://192.168.1.10:8123',
      },
      {
        key: 'token',
        label: 'Long-lived access token',
        kind: 'secret',
        required: true,
        help: 'In Home Assistant: your profile → Security → Long-lived access tokens → Create token.',
      },
    ],
    usedBy: ['The whole dashboard'],
  },
  envview: {
    name: 'EnvView',
    multi: true,
    hint: 'Shows the board of an EnvView server on a page of its own. Add one for every EnvView you want to see.',
    fields: [
      {
        key: 'url',
        label: 'Address',
        kind: 'url',
        required: true,
        placeholder: 'http://192.168.1.10:7577',
      },
      {
        key: 'key',
        label: 'Access key',
        kind: 'secret',
        required: true,
        placeholder: 'evk_…',
        help: 'In EnvView 1.5.21 or newer: Settings → Other apps → Access keys. A key can only read the board.',
      },
    ],
    usedBy: ['EnvView pages (Settings → Plugins)'],
  },
  plex: {
    name: 'Plex',
    multi: false,
    hint: 'What was added lately and what is playing.',
    fields: [
      {
        key: 'url',
        label: 'Address',
        kind: 'url',
        required: true,
        placeholder: 'http://192.168.1.20:32400',
      },
      {
        key: 'token',
        label: 'Plex token',
        kind: 'secret',
        required: true,
        help: 'Open any item in Plex Web → ⋯ → Get info → View XML; the token is the X-Plex-Token at the end of that address. It is your Plex account token, so keep it to haview.',
      },
    ],
    env: { url: 'PLEX_URL', token: 'PLEX_TOKEN' },
    usedBy: ['Recently added', 'Now playing', 'Plex column in the FW tile'],
  },
  campus: {
    name: 'Infinite Campus',
    multi: false,
    hint: "School assignments, with the parent login. After a refused login haview waits an hour before trying again, so the account can't lock.",
    fields: [
      {
        key: 'url',
        label: 'Address',
        kind: 'url',
        required: true,
        placeholder: 'https://campus.yourdistrict.org',
      },
      {
        key: 'district',
        label: 'District',
        kind: 'text',
        required: true,
        placeholder: 'fulton',
      },
      {
        key: 'username',
        label: 'Parent username',
        kind: 'text',
        required: true,
      },
      { key: 'password', label: 'Password', kind: 'secret', required: true },
    ],
    env: {
      url: 'CAMPUS_URL',
      district: 'CAMPUS_DISTRICT',
      username: 'CAMPUS_USERNAME',
      password: 'CAMPUS_PASSWORD',
    },
    usedBy: ['Assignments'],
  },
  unifi: {
    name: 'UniFi',
    multi: false,
    hint: 'Your UniFi console: network traffic, blocking apps, device names and pictures.',
    fields: [
      {
        key: 'url',
        label: 'Console address',
        kind: 'url',
        required: true,
        placeholder: 'https://192.168.1.1',
      },
      { key: 'site', label: 'Site', kind: 'text', placeholder: 'default' },
      {
        key: 'username',
        label: 'Local username',
        kind: 'text',
        required: true,
        help: 'A local account without two-factor. A view-only role is enough to look; blocking apps needs an admin.',
      },
      { key: 'password', label: 'Password', kind: 'secret', required: true },
      {
        key: 'apiKey',
        label: 'Network API key (optional)',
        kind: 'secret',
        help: 'UniFi Network → Settings → Control Plane → Integrations. Gives apps their names instead of numbers.',
      },
      {
        key: 'verifyTls',
        label: 'Check the certificate',
        kind: 'bool',
        help: 'Turn on only when the console has a real certificate.',
      },
    ],
    env: {
      url: 'UNIFI_HOST',
      site: 'UNIFI_SITE',
      username: 'UNIFI_USERNAME',
      password: 'UNIFI_PASSWORD',
      apiKey: 'UNIFI_API_KEY',
      verifyTls: 'UNIFI_VERIFY_TLS',
    },
    usedBy: [
      'Network traffic (FW tile)',
      'Blocking apps',
      'Device names and pictures',
      'Plex player names',
    ],
  },
  unraid: {
    name: 'Unraid',
    multi: false,
    hint: "haview's own view of your Unraid server. Separate from any EnvView, which uses its own key.",
    fields: [
      {
        key: 'url',
        label: 'Address',
        kind: 'url',
        required: true,
        placeholder: 'http://192.168.1.10',
      },
      {
        key: 'apiKey',
        label: 'API key',
        kind: 'secret',
        required: true,
        help: 'Unraid → Settings → Management Access → API Keys → Create. Give it the Viewer role: haview only reads.',
      },
    ],
    env: { url: 'UNRAID_URL', apiKey: 'UNRAID_API_KEY' },
    usedBy: ['Unraid'],
  },
  slack: {
    name: 'Slack',
    multi: true,
    hint: 'Reads a Slack channel for the System alerts card: everything posted there shows up, whoever posted it. haview only reads; it never posts or marks anything read in Slack.',
    fields: [
      {
        key: 'channel',
        label: 'Channel',
        kind: 'text',
        required: true,
        placeholder: '#homelab-alerts or C0123ABCD',
        help: 'The name, or the ID from the channel details (bottom of the About tab). Invite the app to the channel: /invite @yourapp.',
      },
      {
        key: 'token',
        label: 'Bot token',
        kind: 'secret',
        required: true,
        placeholder: 'xoxb-…',
        help: 'api.slack.com/apps → Create New App → OAuth & Permissions → Bot Token Scopes: channels:history and channels:read (groups:history and groups:read for a private channel) → Install to Workspace → Bot User OAuth Token.',
      },
    ],
    usedBy: ['System alerts'],
  },
  discord: {
    name: 'Discord',
    multi: true,
    hint: 'Reads a Discord channel for the System alerts card: everything posted there shows up. haview only reads.',
    fields: [
      {
        key: 'channel',
        label: 'Channel ID',
        kind: 'text',
        required: true,
        placeholder: '123456789012345678',
        help: 'Discord: User Settings → Advanced → Developer Mode on, then right-click the channel → Copy Channel ID.',
      },
      {
        key: 'token',
        label: 'Bot token',
        kind: 'secret',
        required: true,
        help: 'discord.com/developers → New Application → Bot: Reset Token, and turn on Message Content Intent. Invite the bot to your server with View Channel and Read Message History.',
      },
    ],
    usedBy: ['System alerts'],
  },
  webhook: {
    name: 'Incoming webhook',
    multi: true,
    hint: 'An address anything can post alerts to (Slack- or Discord-style JSON, or plain text) for the System alerts card. For when there is no Slack or Discord channel to read.',
    fields: [
      {
        key: 'secret',
        label: 'Secret',
        kind: 'secret',
        required: true,
        generate: true,
        help: 'Part of the address, so only senders that know it can post. Copy it before you save: haview never shows it again.',
      },
    ],
    usedBy: ['System alerts'],
  },
  changes: {
    name: 'Change messages',
    multi: false,
    hint: 'Posts a message each time the PIN is entered on a screen: which screen, and what was changed. It goes through Home Assistant, so the chat app has to be set up there (for example its Slack integration).',
    fields: [
      {
        key: 'action',
        label: 'Home Assistant action',
        kind: 'text',
        required: true,
        placeholder: 'notify.my_slack',
        help: 'A notify.… action, or a script.… that takes event, title, icon, message, source, channel and alert.',
      },
      {
        key: 'channel',
        label: 'Channel',
        kind: 'text',
        placeholder: '#house-notifications',
        help: 'Where to post, if the action can post to more than one place.',
      },
    ],
    env: { action: 'CHANGES_ACTION', channel: 'CHANGES_CHANNEL' },
    usedBy: ['History'],
  },
};

/* ---------- what the modules register ---------- */

/** kind → async (config) => { ok: true, summary?, features? } | { ok: false, error } */
const testers = {};
/** kind → [fn(kind)] called after a connection of that kind changed */
const listeners = {};
/** `${kind}/${id}` → { ok, at, error?, until? } last thing a module saw */
const status = {};

export function registerTest(kind, fn) {
  testers[kind] = fn;
}

/** kind → (connection) => [{ label, value, copy? }] extra lines on its card in Settings */
const infos = {};
export function registerInfo(kind, fn) {
  infos[kind] = fn;
}

/** [fn(req, email, kind, text)] called when someone added, changed or removed one (history.mjs) */
const editListeners = [];
export function onConnectionEdit(fn) {
  editListeners.push(fn);
}
const edited = (...a) => Promise.all(editListeners.map((fn) => fn(...a)));

export function onConnectionChange(kind, fn) {
  (listeners[kind] ??= []).push(fn);
}

/** a module tells how its last use of a connection went (shown in Settings) */
export function reportStatus(kind, id, s) {
  status[`${kind}/${id}`] = { ...s, at: Date.now() };
}

function changed(kind) {
  for (const fn of listeners[kind] ?? []) {
    try {
      fn(kind);
    } catch (e) {
      console.warn(`connections: ${kind} listener failed:`, e.message);
    }
  }
}

/* ---------- container settings ---------- */

function envValue(name, kind) {
  const direct = env[name];
  if (direct !== undefined && direct.trim() !== '') return direct.trim();
  if (kind !== 'secret' || !env[name + '_FILE']) return undefined;
  try {
    return readFileSync(env[name + '_FILE'], 'utf8').trim();
  } catch {
    console.warn(`connections: can't read ${name}_FILE (${env[name + '_FILE']}).`);
    return '';
  }
}

/** the connection the container sets for this kind, or null */
function fromEnv(kind) {
  const def = KINDS[kind];
  if (!def.env) return null;
  const values = {};
  const secrets = {};
  let any = false;
  for (const f of def.fields) {
    const name = def.env[f.key];
    if (!name) continue;
    if (env[name] !== undefined || env[name + '_FILE'] !== undefined) any = true;
    const v = envValue(name, f.kind);
    if (v === undefined) continue;
    if (f.kind === 'secret') secrets[f.key] = v;
    else if (f.kind === 'bool') values[f.key] = /^(1|true|yes)$/i.test(v);
    else values[f.key] = v;
  }
  if (!any) return null;
  return {
    id: 'env',
    name: def.name,
    source: 'container',
    values,
    secrets,
    savedAt: null,
  };
}

/* ---------- the store ---------- */

/** kind → [{ id, name, values, secrets, secretsAt, savedAt, savedBy }] saved in haview */
const saved = {};

async function readKind(kind) {
  try {
    const raw = JSON.parse(await readFile(join(DIR, `${kind}.json`), 'utf8'));
    return Array.isArray(raw?.connections) ? raw.connections.filter((c) => c && c.id) : [];
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`connections: can't read ${kind}.json:`, e.message);
    return null;
  }
}

async function writeKind(kind) {
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  const file = join(DIR, `${kind}.json`);
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify({ format: FORMAT, connections: saved[kind] }, null, 1), {
    mode: 0o600,
  });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

/** move the files of older haview versions over, once */
async function migrate(kind) {
  const now = new Date().toISOString();
  if (kind === 'ha') {
    try {
      const c = JSON.parse(await readFile(join(DATA, 'connection.json'), 'utf8'));
      if (c?.hassUrl && c?.token)
        return [
          {
            id: 'main',
            name: KINDS.ha.name,
            values: { url: c.hassUrl },
            secrets: { token: c.token },
            secretsAt: { token: now },
            savedAt: now,
            savedBy: 'moved from connection.json',
          },
        ];
    } catch {
      /* nothing to move */
    }
  }
  if (kind === 'envview') {
    try {
      const c = JSON.parse(await readFile(join(DATA, 'plugins', 'envview.json'), 'utf8'));
      if (c?.url && c?.key)
        return [
          {
            // 'main' keeps the existing EnvView page and its options working
            id: 'main',
            name: 'EnvView',
            values: { url: c.url },
            secrets: { key: c.key },
            secretsAt: { key: now },
            savedAt: now,
            savedBy: 'moved from plugins/envview.json',
          },
        ];
    } catch {
      /* nothing to move */
    }
  }
  return null;
}

let loaded = null;

/** read every kind once at start; server.mjs awaits this before listening */
export function loadConnections() {
  loaded ??= (async () => {
    for (const kind of Object.keys(KINDS)) {
      let list = await readKind(kind);
      if (list === null) {
        list = (await migrate(kind)) ?? [];
        saved[kind] = list;
        if (list.length) {
          await writeKind(kind);
          console.log(
            `connections: moved the ${KINDS[kind].name} connection to connections/${kind}.json`,
          );
        }
      } else saved[kind] = list;
    }
  })();
  return loaded;
}

/* ---------- reading (for the modules) ---------- */

/** every connection of a kind, the container's first */
export function connectionsOf(kind) {
  const out = [];
  const e = fromEnv(kind);
  if (e) out.push(e);
  // with a container setting, a single connection saved here is ignored
  if (!(e && !KINDS[kind].multi))
    for (const c of saved[kind] ?? []) out.push({ ...c, source: 'app' });
  return out;
}

/**
 * The settings of one connection as { id, name, ...values, ...secrets }, or
 * null. Without an id: the first one (what single-connection kinds use).
 */
export function getConnectionConfig(kind, id) {
  const list = connectionsOf(kind);
  const c = id === undefined ? list[0] : list.find((x) => x.id === id);
  if (!c) return null;
  return {
    id: c.id,
    name: c.name,
    source: c.source,
    ...c.values,
    ...c.secrets,
  };
}

/** every required field has a value */
export function isComplete(kind, cfg) {
  if (!cfg) return false;
  return KINDS[kind].fields.every(
    (f) => !f.required || (cfg[f.key] !== undefined && cfg[f.key] !== ''),
  );
}

/* ---------- checking input ---------- */

/** "host:7577/" → "http://host:7577"; null when it isn't a web address */
export function cleanUrl(raw, defaultScheme = 'http') {
  let u = String(raw ?? '').trim();
  if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `${defaultScheme}://${u}`;
  try {
    const p = new URL(u);
    if (p.protocol !== 'http:' && p.protocol !== 'https:') return null;
    if (p.username || p.password) return null;
    return (p.origin + p.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** plain http only inside the home: anything else would send the secret in the clear */
function isLocalHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.home') ||
    h.endsWith('.lan') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  )
    return true;
  if (!h.includes('.') && !h.includes(':')) return true; // a bare container or host name
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return h === '::1' || h.startsWith('fd') || h.startsWith('fe80');
}

const SCHEME = { unifi: 'https' };

/**
 * Merge what the page sent with what is saved. Returns [error] or
 * [null, { name, values, secrets, secretsAt }].
 */
function merge(kind, old, body) {
  const def = KINDS[kind];
  const now = new Date().toISOString();
  const inValues = body?.values && typeof body.values === 'object' ? body.values : {};
  const inSecrets = body?.secrets && typeof body.secrets === 'object' ? body.secrets : {};
  const values = {};
  for (const f of def.fields) {
    if (f.kind === 'secret') continue;
    const v = inValues[f.key];
    if (f.kind === 'bool') values[f.key] = v === true;
    else if (f.kind === 'url') {
      if (v === undefined || String(v).trim() === '') {
        if (f.required) return [`Enter the ${f.label.toLowerCase()}.`];
        continue;
      }
      const u = cleanUrl(v, SCHEME[kind]);
      if (!u)
        return [
          `The ${f.label.toLowerCase()} isn't a web address, for example ${f.placeholder ?? 'http://192.168.1.10'}.`,
        ];
      if (u.startsWith('http://') && !isLocalHost(new URL(u).hostname))
        return [
          `Use https:// for ${new URL(u).hostname}: with http:// the key would cross the internet unencrypted.`,
        ];
      values[f.key] = u;
    } else {
      const s = String(v ?? '')
        .trim()
        .slice(0, 200);
      if (!s) {
        if (f.required) return [`Enter the ${f.label.toLowerCase()}.`];
        continue;
      }
      if (/[\x00-\x1f]/.test(s))
        return [`The ${f.label.toLowerCase()} has characters it can't have.`];
      values[f.key] = s;
    }
  }
  // a new address (or a new account on it) forgets every saved secret
  const addressMoved =
    !!old &&
    def.fields.some(
      (f) =>
        (f.kind === 'url' || f.key === 'username') &&
        (old.values?.[f.key] ?? '') !== (values[f.key] ?? ''),
    );
  const secrets = {};
  const secretsAt = {};
  for (const f of def.fields) {
    if (f.kind !== 'secret') continue;
    const given = String(inSecrets[f.key] ?? '').trim();
    if (inSecrets[f.key] === null) continue; // "remove" for an optional secret
    if (given) {
      if (given.length > 4096 || /[\x00-\x1f\x7f]/.test(given))
        return [`The ${f.label.toLowerCase()} doesn't look right.`];
      secrets[f.key] = given;
      secretsAt[f.key] = now;
    } else if (old?.secrets?.[f.key] && !addressMoved) {
      secrets[f.key] = old.secrets[f.key];
      secretsAt[f.key] = old.secretsAt?.[f.key] ?? old.savedAt;
    } else if (f.required) {
      return [
        old?.secrets?.[f.key]
          ? `The address changed, so enter the ${f.label.toLowerCase()} again. haview doesn't send a saved one to a new address.`
          : `Enter the ${f.label.toLowerCase()}.`,
      ];
    }
  }
  let name = String(body?.name ?? '')
    .trim()
    .slice(0, 40);
  if (/[\x00-\x1f<>]/.test(name)) return ['Use a plain name.'];
  if (!def.multi) name = def.name;
  else if (!name) name = old?.name || def.name;
  return [null, { name, values, secrets, secretsAt }];
}

/* ---------- who may change connections ---------- */

function adminEmails() {
  return String(env.HAVIEW_ADMIN_EMAILS || env.TRAFFIC_BLOCK_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** only the logins on the admin list; with no list, nobody */
export function isAdmin(email) {
  return !!email && adminEmails().includes(String(email).toLowerCase());
}

const NOT_ADMIN = () =>
  adminEmails().length
    ? 'Only the logins in HAVIEW_ADMIN_EMAILS may change connections.'
    : 'Nobody may change connections yet: set HAVIEW_ADMIN_EMAILS on the container to your Google login.';

/* ---------- what the page sees ---------- */

function publicView(kind, c) {
  const def = KINDS[kind];
  const values = {};
  const secrets = {};
  for (const f of def.fields) {
    if (f.kind === 'secret') {
      const set = !!c.secrets?.[f.key];
      secrets[f.key] = {
        set,
        since: set ? (c.secretsAt?.[f.key] ?? c.savedAt ?? null) : null,
      };
    } else if (c.values?.[f.key] !== undefined) values[f.key] = c.values[f.key];
  }
  return {
    id: c.id,
    name: c.name,
    source: c.source,
    values,
    secrets,
    savedAt: c.savedAt ?? null,
    savedBy: c.savedBy ?? null,
    complete: isComplete(kind, { ...c.values, ...c.secrets }),
    status: status[`${kind}/${c.id}`] ?? null,
    info: infos[kind]?.(c) ?? [],
  };
}

function overview(email, freshUntil) {
  return {
    canChange: isAdmin(email),
    /** until when this screen's fresh Google sign-in lasts (0 = sign in again first) */
    freshUntil,
    adminListSet: adminEmails().length > 0,
    kinds: Object.entries(KINDS).map(([kind, def]) => ({
      kind,
      name: def.name,
      hint: def.hint,
      required: !!def.required,
      multi: def.multi,
      usedBy: def.usedBy,
      fields: def.fields.map(({ key, label, kind: k, required, placeholder, help, generate }) => ({
        key,
        label,
        kind: k,
        required: !!required,
        placeholder,
        help,
        generate: !!generate,
      })),
      // a container setting hides a single connection saved here
      envOverride: !def.multi && !!fromEnv(kind) && (saved[kind] ?? []).length > 0,
      connections: connectionsOf(kind).map((c) => publicView(kind, c)),
    })),
  };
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
    if (size > 20_000) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

/** run a kind's test; never throws */
async function runTest(kind, cfg) {
  const t = testers[kind];
  if (!t) return { ok: true };
  try {
    const r = await t(cfg);
    return r && typeof r === 'object' ? r : { ok: false, error: 'The check gave no answer.' };
  } catch (e) {
    return { ok: false, error: e?.message || 'The check failed.' };
  }
}

/** first-time setup: Home Assistant may be saved before anyone can unlock */
export { NOT_ADMIN };

export function isFirstSetup(path) {
  return path.startsWith('/config/connections/ha/') && connectionsOf('ha').length === 0;
}

/** the same-origin guard pin.mjs uses for its own changes */
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return req.headers['x-haview'] === '1';
}

/**
 * email: the signed-in login; freshUntil: until when its fresh Google sign-in
 * lasts (both from auth.mjs, passed in to keep imports one-way)
 */
export async function handleConnections(req, res, path, email, freshUntil = 0) {
  await loadConnections();

  if (path === '/config/connections') {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' });
    return json(res, 200, overview(email, freshUntil));
  }

  const m = path.match(/^\/config\/connections\/([a-z]+)\/([a-z0-9-]{1,40})(\/test)?$/);
  const kind = m?.[1];
  if (!m || !Object.hasOwn(KINDS, kind))
    return json(res, 404, { ok: false, error: 'Unknown connection.' });
  const def = KINDS[kind];
  const id = m[2];
  const isTest = !!m[3];

  if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'Cross-site request refused.' });
  const first = isFirstSetup(path);
  if (!first && !isAdmin(email)) return json(res, 403, { ok: false, error: NOT_ADMIN() });
  if (!first && !(freshUntil > Date.now()))
    return json(res, 401, {
      ok: false,
      reauth: true,
      error: 'Confirm it\u2019s you first.',
    });
  if (id === 'env')
    return json(res, 409, {
      ok: false,
      error: 'This connection is set in the container. Change it there.',
    });

  const list = (saved[kind] ??= []);
  const idx = list.findIndex((c) => c.id === id);
  const old = idx >= 0 ? list[idx] : null;

  if (isTest) {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' });
    const cfg = getConnectionConfig(kind, id);
    if (!cfg) return json(res, 404, { ok: false, error: 'Not found.' });
    const r = await runTest(kind, cfg);
    reportStatus(kind, id, r.ok ? { ok: true } : { ok: false, error: r.error });
    return json(res, 200, r);
  }

  if (req.method === 'DELETE') {
    if (def.required)
      return json(res, 409, {
        ok: false,
        error: `${def.name} is required. Change it instead.`,
      });
    if (idx < 0) return json(res, 404, { ok: false, error: 'Not found.' });
    // told before it goes, so removing the messages is itself still in a message
    await edited(req, email, kind, `Connection ${label(def, old.name)} removed`);
    list.splice(idx, 1);
    await writeKind(kind);
    delete status[`${kind}/${id}`];
    console.log(`connections: ${email} removed ${def.name} "${old.name}"`);
    changed(kind);
    return json(res, 200, { ok: true });
  }

  if (req.method !== 'PUT') return json(res, 405, { ok: false, error: 'Method not allowed' });
  let body;
  try {
    body = await readJson(req);
  } catch {
    return json(res, 400, { ok: false, error: 'Invalid JSON.' });
  }
  const [code, out] = await saveConnection(kind, id, body, email);
  if (out.ok)
    void edited(
      req,
      email,
      kind,
      `Connection ${label(def, getConnectionConfig(kind, out.id)?.name)} ${id === 'new' ? 'added' : 'changed'}`,
    );
  return json(res, code, out);
}

const label = (def, name) => (def.multi && name && name !== def.name ? `${def.name} “${name}”` : def.name);

/**
 * Check and save one connection (id 'new' adds one). Also used by the older
 * /config/connection endpoint of the first-time setup screen. → [status, body]
 */
export async function saveConnection(kind, id, body, email) {
  await loadConnections();
  const def = KINDS[kind];
  const list = (saved[kind] ??= []);
  const idx = list.findIndex((c) => c.id === id);
  const old = idx >= 0 ? list[idx] : null;
  if (id === 'new' ? !def.multi && list.length > 0 : idx < 0)
    return [404, { ok: false, error: 'Not found.' }];
  if (id === 'new' && list.length >= 12)
    return [409, { ok: false, error: 'That is the most haview keeps.' }];

  const [err, next] = merge(kind, old, body);
  if (err) return [200, { ok: false, error: err }];

  const newId = id === 'new' ? (def.multi ? randomBytes(4).toString('hex') : 'main') : id;
  const r = await runTest(kind, {
    id: newId,
    name: next.name,
    source: 'app',
    ...next.values,
    ...next.secrets,
  });
  if (!r.ok) return [200, { ok: false, error: r.error }];

  const entry = {
    id: newId,
    ...next,
    savedAt: new Date().toISOString(),
    savedBy: email ?? 'first setup',
  };
  // another save may have changed the list while the test ran
  const at = list.findIndex((c) => c.id === newId);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
  await writeKind(kind);
  reportStatus(kind, newId, { ok: true });
  console.log(
    `connections: ${email ?? 'first setup'} saved ${def.name} "${entry.name}" (${entry.values.url ?? ''})`,
  );
  changed(kind);
  return [200, { ok: true, id: newId, summary: r.summary, features: r.features }];
}
