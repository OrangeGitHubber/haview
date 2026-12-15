import {
  getConnection,
  setConnection,
  normalizeHassUrl,
  listProfiles,
  readProfile,
  writeProfile,
  deleteProfile,
  readShared,
  writeShared,
} from './config-store.mjs';
import { handleMedia } from './media.mjs';
import { handlePin } from './pin.mjs';

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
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

/** /config/* API. Currently just the shared HA connection (profiles in C3). */
export async function handleConfig(req, res) {
  const url = (req.url || '').split('?')[0];

  if (url === '/config/pin' || url.startsWith('/config/pin/')) {
    await handlePin(req, res, url);
    return;
  }

  if (url === '/config/media' || url.startsWith('/config/media/')) {
    await handleMedia(req, res, url);
    return;
  }

  if (url === '/config/connection') {
    if (req.method === 'GET') {
      const conn = await getConnection();
      // never expose the token
      json(res, 200, { configured: !!conn, hassUrl: conn ? conn.hassUrl : undefined });
      return;
    }
    if (req.method === 'PUT') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      const hassUrl = normalizeHassUrl(body && body.hassUrl);
      const token = String((body && body.token) || '').trim();
      if (!hassUrl || !token) {
        json(res, 400, { ok: false, error: 'Both a URL and a token are required.' });
        return;
      }
      // validate against HA from the container (no CORS server-side)
      let r;
      try {
        r = await fetch(hassUrl + '/api/', { headers: { Authorization: `Bearer ${token}` } });
      } catch {
        json(res, 200, {
          ok: false,
          error: `Could not reach Home Assistant at ${hassUrl}. Check the URL (with http/https and port) and that HA is reachable from the dashboard container.`,
        });
        return;
      }
      if (r.status === 401 || r.status === 403) {
        json(res, 200, {
          ok: false,
          error: 'Home Assistant rejected the token. Create a fresh long-lived token (Profile → Security) and paste it exactly.',
        });
        return;
      }
      if (!r.ok) {
        json(res, 200, { ok: false, error: `Home Assistant returned ${r.status} for /api/.` });
        return;
      }
      await setConnection(hassUrl, token);
      json(res, 200, { ok: true });
      return;
    }
    res.writeHead(405).end('Method not allowed');
    return;
  }

  // settings every profile shares (e.g. 'pills' = header alert-pill rules)
  if (url.startsWith('/config/shared/')) {
    const key = decodeURIComponent(url.slice('/config/shared/'.length));
    if (req.method === 'GET') {
      json(res, 200, await readShared(key));
      return;
    }
    if (req.method === 'PUT') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      try {
        await writeShared(key, body);
      } catch {
        json(res, 400, { ok: false, error: 'Unknown shared setting.' });
        return;
      }
      json(res, 200, { ok: true });
      return;
    }
    res.writeHead(405).end('Method not allowed');
    return;
  }

  if (url === '/config/profiles' && req.method === 'GET') {
    json(res, 200, await listProfiles());
    return;
  }

  if (url.startsWith('/config/profiles/')) {
    const name = decodeURIComponent(url.slice('/config/profiles/'.length));
    if (req.method === 'GET') {
      const p = await readProfile(name);
      if (!p) {
        res.writeHead(404).end('Not found');
        return;
      }
      json(res, 200, p);
      return;
    }
    if (req.method === 'PUT') {
      let body;
      try {
        body = await readJson(req);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid JSON.' });
        return;
      }
      try {
        await writeProfile(name, body);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid profile name.' });
        return;
      }
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'DELETE') {
      await deleteProfile(name);
      json(res, 200, { ok: true });
      return;
    }
    res.writeHead(405).end('Method not allowed');
    return;
  }

  res.writeHead(404).end('Not found');
}
