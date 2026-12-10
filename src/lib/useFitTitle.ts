import { useLayoutEffect, useRef } from 'preact/hooks';

/** smallest title size, as a fraction of the normal one */
const MIN_SCALE = 0.7;
const STEP = 0.06;

/**
 * Shrinks a clamped card title a step at a time until all of it fits, so a
 * long name in a small tile (a collection panel, a 1x1 tile) reads in full
 * instead of ending in "…". Stops at MIN_SCALE; past that the clamp's
 * ellipsis takes over as before. Re-checks when the title box resizes.
 */
export function useFitTitle<T extends HTMLElement>(text: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let lastW = -1;
    let lastH = -1;
    const fit = () => {
      if (el.clientWidth === lastW && el.clientHeight === lastH) return;
      el.style.removeProperty('--title-fit');
      let scale = 1;
      while (el.scrollHeight > el.clientHeight + 1 && scale - STEP >= MIN_SCALE - 0.001) {
        scale -= STEP;
        el.style.setProperty('--title-fit', String(scale));
      }
      lastW = el.clientWidth;
      lastH = el.clientHeight;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return ref;
}
