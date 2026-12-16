/**
 * Unraid: haview's own read-only view of an Unraid server, through its
 * GraphQL API (Unraid 7.2 and newer, or the Unraid Connect plugin). This is
 * separate from any EnvView, which uses a key of its own.
 *
 *   GET /unraid/status   → { configured }
 *   GET /unraid/summary  → { name, version, startedAt, array: { state, used, total } }
 *
 * The address and API key are a connection in Settings → Connections
 * (connections.mjs), or UNRAID_URL and UNRAID_API_KEY[_FILE] in the container.
 * The key should have the Viewer role: haview only reads. The key never
 * reaches a browser.
 */
import {
  registerTest,
  onConnectionChange,
  getConnectionConfig,
  isComplete,
  reportStatus,
} from './connections.mjs';

const CACHE_MS = 30_000;

function conf() {
  const c = getConnectionConfig('unraid');
  return isComplete('unraid', c)
    ? {
        id: c.id,
        url: String(c.url).replace(/\/+$/, ''),
        apiKey: String(c.apiKey),
      }
    : null;
}

export function isUnraidConfigured() {
  return !!conf();
}

/** one GraphQL query; throws an Error whose message can be shown as it is */
async function gql(c, query) {
  let r;
  try {
    r = await fetch(`${c.url}/graphql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-api-key': c.apiKey,
      },
      body: JSON.stringify({ query }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(
      `Can't reach Unraid at ${c.url}. Check the address (with the web UI's port if it isn't 80) and that the haview server can reach it.`,
    );
  }
  if (r.status >= 300 && r.status < 400)
    throw new Error(
      `${c.url} redirects somewhere else. Enter the address it ends up at (often https:// or another port).`,
    );
  if (r.status === 404)
    throw new Error(
      `No Unraid API at ${c.url}. It needs Unraid 7.2 or newer, or the Unraid Connect plugin.`,
    );
  const body = await r.json().catch(() => null);
  if (!body) throw new Error(`${c.url} didn't answer like Unraid (HTTP ${r.status}).`);
  const err = body.errors?.[0];
  if (err) {
    if (
      err.extensions?.code === 'UNAUTHENTICATED' ||
      err.extensions?.originalError?.statusCode === 401
    )
      throw new Error(
        "Unraid doesn't accept this API key. Make a new one: Settings → Management Access → API Keys.",
      );
    if (err.extensions?.code === 'FORBIDDEN')
      throw new Error('This API key may not read that. Give it the Viewer role.');
    throw new Error(`Unraid: ${String(err.message).slice(0, 160)}`);
  }
  if (!r.ok) throw new Error(`Unraid answered ${r.status}.`);
  return body.data;
}

const kb = (v) => (Number.isFinite(Number(v)) ? Number(v) * 1024 : undefined);

async function readSummary(c) {
  const d = await gql(
    c,
    '{ info { os { hostname uptime } } vars { version name } array { state capacity { kilobytes { used total } } } }',
  );
  return {
    name: String(d?.vars?.name || d?.info?.os?.hostname || 'Unraid').slice(0, 60),
    version: d?.vars?.version ? String(d.vars.version).slice(0, 20) : undefined,
    startedAt:
      d?.info?.os?.uptime && !Number.isNaN(Date.parse(d.info.os.uptime))
        ? d.info.os.uptime
        : undefined,
    array: d?.array
      ? {
          state: String(d.array.state || '').slice(0, 20),
          used: kb(d.array.capacity?.kilobytes?.used),
          total: kb(d.array.capacity?.kilobytes?.total),
        }
      : undefined,
  };
}

/** Settings → Connections: the key works, and isn't more than haview needs */
registerTest('unraid', async (raw) => {
  const c = {
    url: String(raw.url).replace(/\/+$/, ''),
    apiKey: String(raw.apiKey),
  };
  const s = await readSummary(c);
  let roles = [];
  try {
    roles = (await gql(c, '{ me { roles } }'))?.me?.roles ?? [];
  } catch {
    /* older API without "me": no role check */
  }
  const admin = roles.map((x) => String(x).toUpperCase()).includes('ADMIN');
  return {
    ok: true,
    summary: `Connected to ${s.name}${s.version ? `, Unraid ${s.version}` : ''}.`,
    features: [
      { name: 'Server and array', ok: true },
      admin
        ? {
            name: 'Read-only key',
            ok: false,
            note: 'This key is an admin key: it could change your server. haview only reads, so a Viewer key is safer.',
          }
        : { name: 'Read-only key', ok: true },
    ],
  };
});

let cache = null; // { at, data }
let inflight = null;

onConnectionChange('unraid', () => {
  cache = null;
  inflight = null;
});

async function summary() {
  const c = conf();
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.data;
  if (!inflight) {
    const mine = readSummary(c)
      .then((data) => {
        if (inflight === mine) cache = { at: Date.now(), data };
        reportStatus('unraid', c.id, { ok: true });
        return data;
      })
      .catch((e) => {
        reportStatus('unraid', c.id, { ok: false, error: e.message });
        throw e;
      })
      .finally(() => {
        if (inflight === mine) inflight = null;
      });
    inflight = mine;
  }
  return inflight;
}

function json(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export async function handleUnraid(req, res) {
  const path = (req.url || '').split('?')[0];
  if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
  if (path === '/unraid/status') return json(res, 200, { configured: isUnraidConfigured() });
  if (!isUnraidConfigured())
    return json(res, 503, {
      error: 'Unraid is not connected: add it in Settings → Connections.',
    });
  if (path === '/unraid/summary') {
    try {
      return json(res, 200, await summary());
    } catch (e) {
      if (cache) return json(res, 200, { ...cache.data, stale: e.message });
      return json(res, 502, { error: e.message });
    }
  }
  return json(res, 404, { error: 'not found' });
}
