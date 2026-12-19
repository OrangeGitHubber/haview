import {
  getConnection,
  listProfiles,
  readProfile,
  writeProfile,
  deleteProfile,
  readShared,
  writeShared,
  safeName,
} from './config-store.mjs';
import { handleMedia } from './media.mjs';
import { handlePin } from './pin.mjs';
import { handleHistory, recordChange, recordPills, recordProfile } from './history.mjs';
import { handleConnections, saveConnection, isAdmin, connectionsOf, NOT_ADMIN } from './connections.mjs';
import { getSession, reauthUntil, setReauthCookie } from './auth.mjs';
import { handleStepup } from './stepup.mjs';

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

  if (url === '/config/history') {
    await handleHistory(req, res, { email: (await getSession(req))?.email, readBody: readJson });
    return;
  }

  if (url === '/config/media' || url.startsWith('/config/media/')) {
    await handleMedia(req, res, url);
    return;
  }

  if (url === '/config/connections' || url.startsWith('/config/connections/')) {
    await handleConnections(req, res, url, (await getSession(req))?.email, await reauthUntil(req));
    return;
  }

  if (url === '/config/stepup' || url.startsWith('/config/stepup/')) {
    await handleStepup(req, res, url, {
      email: (await getSession(req))?.email,
      freshUntil: await reauthUntil(req),
      confirm: (r, email) => setReauthCookie(r, email),
    });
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
      // the first-time setup screen; Settings → Connections uses /config/connections
      const first = connectionsOf('ha').length === 0;
      const email = (await getSession(req))?.email;
      if (!first && !isAdmin(email)) {
        json(res, 403, { ok: false, error: NOT_ADMIN() });
        return;
      }
      if (!first && !((await reauthUntil(req)) > Date.now())) {
        json(res, 401, { ok: false, reauth: true, error: 'Confirm it\u2019s you first (Settings → Connections).' });
        return;
      }
      const [code, out] = await saveConnection(
        'ha',
        first ? 'new' : connectionsOf('ha')[0].id,
        { values: { url: body?.hassUrl }, secrets: { token: body?.token } },
        email,
      );
      json(res, code, out);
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
      const old = await readShared(key).catch(() => null);
      try {
        await writeShared(key, body);
      } catch {
        json(res, 400, { ok: false, error: 'Unknown shared setting.' });
        return;
      }
      void recordPills(req, (await getSession(req))?.email, old, body);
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
      const old = await readProfile(name);
      let saved;
      try {
        saved = await writeProfile(name, body);
      } catch {
        json(res, 400, { ok: false, error: 'Invalid profile name.' });
        return;
      }
      void recordProfile(req, (await getSession(req))?.email, saved, old, body);
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'DELETE') {
      await deleteProfile(name);
      void recordChange(req, (await getSession(req))?.email, {
        kind: 'profile',
        text: `Dashboard “${safeName(name)}” deleted`,
      });
      json(res, 200, { ok: true });
      return;
    }
    res.writeHead(405).end('Method not allowed');
    return;
  }

  res.writeHead(404).end('Not found');
}
