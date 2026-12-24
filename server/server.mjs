import { createServer } from 'node:http';
import { serveStatic, isKnownAssetExtension } from './static.mjs';
import { handleConfig } from './api.mjs';
import { handleVersion } from './version.mjs';
import { proxyRest, attachWsProxy } from './ha-proxy.mjs';
import { handleUnifi } from './unifi.mjs';
import { handlePlex } from './plex.mjs';
import { handleCampus } from './campus.mjs';
import { handleUnraid } from './unraid.mjs';
import { handleNews } from './news.mjs';
import { handlePlugins } from './plugins/index.mjs';
import { handleAlerts, handleAlertHook } from './alerts.mjs';
import { guardWrite } from './pin.mjs';
import { loadConnections } from './connections.mjs';
import { announceSetupCode } from './stepup.mjs';
import { loadHistory } from './history.mjs';
import { takeAddress } from './addresses.mjs';
import {
  AUTH_PATHS,
  isAuthConfigured,
  isAuthed,
  handleLogin,
  handleAuthGoogle,
  handleAuthGoogleCallback,
  handleAuthLogout,
} from './auth.mjs';

const PORT = Number(process.env.PORT) || 80;

/** Requests that "look like" API/asset fetches get a plain 401 instead of a
 * redirect when unauthenticated, since redirecting a fetch()/XHR to an HTML
 * login page just produces a confusing opaque response for the caller. */
function looksLikeApiOrAsset(path) {
  return (
    path.startsWith('/config/') ||
    path.startsWith('/ha/') ||
    path.startsWith('/unifi/') ||
    path.startsWith('/plex/') ||
    path.startsWith('/campus/') ||
    path.startsWith('/unraid/') ||
    path.startsWith('/news/') ||
    path.startsWith('/plugins/') ||
    path.startsWith('/alerts/') ||
    path.startsWith('/hook/') ||
    path === '/version' ||
    isKnownAssetExtension(path)
  );
}

const server = createServer((req, res) => {
  if (!takeAddress(req)) {
    res.writeHead(302, { Location: `${req.base}/` }).end();
    return;
  }
  const path = (req.url || '/').split('?')[0];

  const handled = (async () => {
    // Single central fail-closed gate: every route below (including /login
    // and the other auth routes) assumes this has already run, so their own
    // per-handler isAuthConfigured() checks were removed as redundant.
    if (!isAuthConfigured()) return handleLogin(req, res); // serves the "not configured" page

    if (AUTH_PATHS.has(path)) {
      if (path === '/login') return handleLogin(req, res);
      if (path === '/auth/google') return handleAuthGoogle(req, res);
      if (path === '/auth/google/callback') return handleAuthGoogleCallback(req, res);
      if (path === '/auth/logout') return handleAuthLogout(req, res);
    }

    // incoming alert webhooks: senders have no Google login; the secret in the address is the key
    if (path.startsWith('/hook/alerts/')) return handleAlertHook(req, res, path);

    if (!(await isAuthed(req))) {
      if (looksLikeApiOrAsset(path)) {
        res.writeHead(401, { 'Content-Type': 'text/plain' }).end('Unauthorized');
        return;
      }
      res.writeHead(302, { Location: `${req.base}/login` });
      res.end();
      return;
    }

    // one PIN for every settings change (see pin.mjs); /unifi checks its own
    if ((path.startsWith('/config/') || path.startsWith('/plugins/')) && !(await guardWrite(req, res, path))) return;

    return path === '/version'
      ? handleVersion(req, res)
      : path.startsWith('/config/')
        ? handleConfig(req, res)
        : path.startsWith('/ha/')
          ? proxyRest(req, res)
          : path.startsWith('/unifi/')
            ? handleUnifi(req, res)
            : path.startsWith('/plex/')
              ? handlePlex(req, res)
              : path.startsWith('/campus/')
                ? handleCampus(req, res)
                : path.startsWith('/unraid/')
                  ? handleUnraid(req, res)
                  : path.startsWith('/news/')
                    ? handleNews(req, res)
                    : path.startsWith('/plugins/')
                      ? handlePlugins(req, res)
                      : path.startsWith('/alerts/')
                        ? handleAlerts(req, res)
                        : serveStatic(req, res);
  })();

  Promise.resolve(handled).catch((err) => {
    console.error('request failed', err);
    if (!res.headersSent) res.writeHead(500);
    res.end('Server error');
  });
});

// /ha/api/websocket upgrades are handled here
attachWsProxy(server);

// connections are read (and older files moved over) before the first request
await loadConnections();
await loadHistory();
await announceSetupCode();

server.listen(PORT, () => {
  console.log(`haview server listening on :${PORT}`);
});
