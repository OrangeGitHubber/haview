/**
 * House plugin: a 3D model of the home. Nothing about a home is in haview's
 * code: the model and its list of lights and doors are files in
 * /data/plugins/house/ on the server, sent only to signed-in screens.
 *
 *   GET /plugins/house/house.json      → what house.json holds, plus `model`: the address of the model
 *   GET /plugins/house/model.glb?v=…   → the model itself
 *
 * See docs/plugins.md for what house.json holds.
 */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DATA } from '../config-store.mjs';

const DIR = join(DATA, 'plugins', 'house');
const MODEL = join(DIR, 'house.glb');
const LIST = join(DIR, 'house.json');

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

/** changes whenever the model file does, so screens can keep their copy until then */
const versionOf = (s) => `${Math.round(s.mtimeMs).toString(36)}-${s.size.toString(36)}`;

const fileOf = async (path) => {
  try {
    const s = await stat(path);
    return s.isFile() ? s : null;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
};

export async function handleHouse(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'read only' });
  const url = new URL(req.url, 'http://haview');
  const model = await fileOf(MODEL);

  if (url.pathname === '/plugins/house/house.json') {
    if (!model) return json(res, 404, { error: 'no-model' });
    let list = {};
    try {
      list = JSON.parse(await readFile(LIST, 'utf8'));
    } catch (err) {
      // a model without a list still shows the house, only without lights
      if (err.code !== 'ENOENT') {
        console.error('house.json can not be read:', err.message);
        return json(res, 500, { error: 'bad-list' });
      }
    }
    return json(res, 200, { ...list, model: `/plugins/house/model.glb?v=${versionOf(model)}` });
  }

  if (url.pathname === '/plugins/house/model.glb') {
    if (!model) return json(res, 404, { error: 'no-model' });
    const current = url.searchParams.get('v') === versionOf(model);
    res.writeHead(200, {
      'Content-Type': 'model/gltf-binary',
      'Content-Length': model.size,
      'Cache-Control': current ? 'private, max-age=31536000, immutable' : 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    // a screen that goes away halfway is not an error worth logging
    await pipeline(createReadStream(MODEL), res).catch((err) => {
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
    });
    return;
  }
  return json(res, 404, { error: 'not found' });
}
