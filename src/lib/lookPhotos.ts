/**
 * Background photo uploads (Settings → Background & weather). The heavy work happens
 * here, once, in the browser that uploads: the photo is resized to screen
 * size and a blurred copy is made, so the kiosk only ever shows still images.
 */
import { pinFetch } from './pin';

/** longest edge of the sharp copy (covers a 1440p screen) */
const SHARP_EDGE = 2560;
/** the blurred copy is small: blur hides the lost detail */
const BLUR_EDGE = 960;
/** blur radius at BLUR_EDGE size (about the mock-up's 14 px at full screen) */
const BLUR_PX = 9;

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This browser cannot process images.');
  return [c, ctx];
}

function toJpeg(c: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), 'image/jpeg', quality),
  );
}

function fit(w: number, h: number, edge: number): [number, number] {
  const k = Math.min(1, edge / Math.max(w, h));
  return [Math.round(w * k), Math.round(h * k)];
}

/** the sharp and blurred JPEG copies of an image file; `sharpEdge` is
    smaller for room card photos, which never fill the screen */
export async function preparePhoto(
  file: File,
  sharpEdge = SHARP_EDGE,
): Promise<{ sharp: Blob; blur: Blob }> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error('That file is not an image this browser can read.');
  });
  try {
    const [sw, sh] = fit(img.width, img.height, sharpEdge);
    const [sc, sctx] = canvasOf(sw, sh);
    sctx.drawImage(img, 0, 0, sw, sh);
    const sharp = await toJpeg(sc, 0.85);

    const [bw, bh] = fit(img.width, img.height, BLUR_EDGE);
    const [bc, bctx] = canvasOf(bw, bh);
    bctx.filter = `blur(${BLUR_PX}px) saturate(1.1)`;
    // drawn past the edges, so the blur has real pixels there instead of
    // fading to a dark rim
    const m = BLUR_PX * 3;
    bctx.drawImage(img, -m, -m, bw + 2 * m, bh + 2 * m);
    const blur = await toJpeg(bc, 0.8);
    return { sharp, blur };
  } finally {
    img.close();
  }
}

export async function uploadMedia(blob: Blob): Promise<string> {
  const r = await pinFetch('/config/media', {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'image/jpeg', 'X-Haview': '1' },
    body: blob,
  });
  const body = (await r.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null;
  if (!r.ok || !body?.url) throw new Error(body?.error || `Upload failed (${r.status}).`);
  return body.url;
}

export async function deleteMedia(url: string): Promise<void> {
  await pinFetch(url, { method: 'DELETE', headers: { 'X-Haview': '1' } }).catch(() => {});
}
