import { useEffect, useRef, useState } from 'preact/hooks';
import { getSignedUrl } from '../../lib/ha/signedPath';
import { connectionStatus } from '../../lib/ha/connection';
import { haBase } from '../../lib/config';

const REFRESH_MS = 10_000;
const STALE_AFTER_MISSES = 3;

/** a kept frame older than this is shown with the "stale" mark until it is replaced */
const KEPT_FRESH_MS = 60_000;
/** how long a replaced frame's blob stays valid for an <img> still using it */
const REVOKE_AFTER_MS = 60_000;

/**
 * The last good frame per camera, kept across page switches so a page comes
 * back with pictures instead of "Loading…". Held as blobs: an image URL could
 * be fetched again, or its token could have expired.
 */
const lastFrame = new Map<string, { src: string; at: number }>();

function keepFrame(entityId: string, src: string) {
  const old = lastFrame.get(entityId);
  lastFrame.set(entityId, { src, at: Date.now() });
  if (old) setTimeout(() => URL.revokeObjectURL(old.src), REVOKE_AFTER_MS);
}

const isOld = (entityId: string) => {
  const kept = lastFrame.get(entityId);
  return !!kept && Date.now() - kept.at > KEPT_FRESH_MS;
};

async function fetchFrame(url: string): Promise<string> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const src = URL.createObjectURL(await r.blob());
  try {
    await preload(src);
  } catch (e) {
    URL.revokeObjectURL(src);
    throw e;
  }
  return src;
}

function preload(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('image failed'));
    img.src = url;
  });
}

/**
 * Auto-refreshing camera snapshot. Frames are preloaded off-DOM and only
 * swapped in on success (no flicker; a failed fetch keeps the last good
 * frame). Refreshing pauses while the tab is hidden or HA is disconnected.
 * The first frame is fetched right away, with the last known one showing
 * until it arrives; `staggerMs` only offsets the refreshes after that, so a
 * grid doesn't keep firing all its requests in one burst.
 */
export function useSnapshot(
  entityId: string,
  staggerMs: number,
  picture?: string,
  /** refresh interval; the live view asks for ~2 s while it has no video */
  refreshMs: number = REFRESH_MS,
) {
  const [src, setSrc] = useState<string | null>(() => lastFrame.get(entityId)?.src ?? null);
  const [stale, setStale] = useState(() => isOld(entityId));
  const missed = useRef(0);

  useEffect(() => {
    let disposed = false;
    let interval: number | undefined;

    async function tick() {
      if (disposed || document.hidden || connectionStatus.peek() !== 'connected') return;
      try {
        // Prefer the camera's entity_picture (carries its own access token —
        // the same URL HA's UI uses); fall back to a signed camera_proxy path.
        // Both are fetched through the reverse proxy (same origin).
        let base: string;
        if (picture && picture.includes('token=') && picture.startsWith('/')) {
          base = haBase() + picture;
        } else {
          base = await getSignedUrl(`/api/camera_proxy/${entityId}`, 300);
        }
        const url = `${base}${base.includes('?') ? '&' : '?'}t=${Date.now()}`;
        const frame = await fetchFrame(url);
        // kept even if the page was left meanwhile: the next visit shows it
        keepFrame(entityId, frame);
        if (disposed) return;
        missed.current = 0;
        setStale(false);
        setSrc(frame);
      } catch {
        missed.current += 1;
        if (!disposed && missed.current >= STALE_AFTER_MISSES) setStale(true);
      }
    }

    tick();
    const startTimer = setTimeout(() => {
      if (staggerMs > 0) tick();
      interval = window.setInterval(tick, refreshMs);
    }, staggerMs);

    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      disposed = true;
      clearTimeout(startTimer);
      if (interval !== undefined) clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [entityId, staggerMs, picture, refreshMs]);

  return { src, stale };
}
