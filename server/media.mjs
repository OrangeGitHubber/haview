import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DATA } from './config-store.mjs';

/**
 * /config/media: background photos uploaded from Settings → Appearance.
 * The browser resizes each photo and makes a blurred copy before uploading,
 * so files are small and the device never blurs anything. Stored in
 * DATA_DIR/media next to the profiles; behind the same sign-in as /config.
 *
 *   POST   /config/media          body = the image (image/jpeg|webp|png) → { ok, url }
 *   GET    /config/media/<name>   the file (names are random and never reused,
 *                                 so it can be cached for good)
 *   DELETE /config/media/<name>
 */
const MEDIA_DIR = join(DATA, 'media');
const MAX_BYTES = 8 * 1024 * 1024;
const NAME = /^[a-f0-9]{24}\.(jpg|webp|png)$/;
const EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };
const TYPE = { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' };

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BYTES) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function handleMedia(req, res, url) {
  const name = url.startsWith('/config/media/') ? url.slice('/config/media/'.length) : '';

  if (req.method === 'GET' && NAME.test(name)) {
    let buf;
    try {
      buf = await readFile(join(MEDIA_DIR, name));
    } catch {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPE[name.split('.').pop()],
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
    res.end(buf);
    return;
  }

  // changes come from the app's own fetch() only (same check as /unifi)
  if (req.headers['x-haview'] !== '1') {
    res.writeHead(403).end('Forbidden');
    return;
  }

  if (req.method === 'POST' && url === '/config/media') {
    const type = String(req.headers['content-type'] || '').split(';')[0].trim();
    const ext = EXT[type];
    if (!ext) {
      json(res, 415, { ok: false, error: 'Only JPEG, WebP or PNG images.' });
      return;
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      json(res, 413, { ok: false, error: 'The image is larger than 8 MB.' });
      return;
    }
    if (body.length === 0) {
      json(res, 400, { ok: false, error: 'Empty upload.' });
      return;
    }
    await mkdir(MEDIA_DIR, { recursive: true });
    const file = `${randomBytes(12).toString('hex')}.${ext}`;
    await writeFile(join(MEDIA_DIR, file), body);
    json(res, 200, { ok: true, url: `/config/media/${file}` });
    return;
  }

  if (req.method === 'DELETE' && NAME.test(name)) {
    await unlink(join(MEDIA_DIR, name)).catch(() => {});
    json(res, 200, { ok: true });
    return;
  }

  res.writeHead(404).end('Not found');
}
