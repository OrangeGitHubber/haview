/**
 * Optional plugins, server side: /plugins/<id>/... goes to that plugin's
 * handler (already behind the sign-in, see server.mjs). The browser side is
 * src/plugins/. See docs/plugins.md.
 */
import { handleEnvview } from './envview.mjs';
import { handleHouse } from './house.mjs';

const plugins = {
  envview: handleEnvview,
  house: handleHouse,
};

export async function handlePlugins(req, res) {
  const id = (req.url || '').split('?')[0].split('/')[2] ?? '';
  const handler = Object.hasOwn(plugins, id) ? plugins[id] : null;
  if (!handler) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'unknown plugin' }));
    return;
  }
  return handler(req, res);
}
