import { useLayoutEffect } from 'preact/hooks';
import type { RefObject } from 'preact';

/**
 * Text fit for Tiles pages: every tile's type ramp (--fs-*, --tu in
 * grid.module.css) is multiplied by --fit. This picks, per tile, the largest
 * --fit in [min, max] at which nothing in the tile is clipped: no scroll box
 * or overflow:hidden box holds more than it shows, no ellipsis cuts text, and
 * the tile's own content doesn't spill. Lists that hide entries behind
 * "+N more" (ClampedList) count as clipped, so their text shrinks first and
 * the pill only appears once the text is at its minimum.
 *
 * min/max are shares of the tile's normal text size: { min: 0.72, max: 1 }
 * only ever shrinks (device cards side by side stay alike); a max above 1
 * lets roomy widgets grow into their space.
 *
 * Opt out inside a widget with data-fit-skip on a subtree (a ticker that
 * scrolls on purpose, a list the user expanded to scroll), or data-fit-ignore
 * on one box whose own scrolling is meant (its contents still count).
 */
export interface FitRange {
  min: number;
  max: number;
}

export const DEFAULT_FIT: FitRange = { min: 0.72, max: 1 };

/** steps of the binary search: 1/64 of the range, below what the eye sees */
const STEPS = 6;

function candidates(root: HTMLElement): HTMLElement[] {
  // the tile itself (first) only counts downwards: widgets bleed sideways on
  // purpose (a side-scroller's negative margin)
  const out: HTMLElement[] = [root];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    if (el.closest('[data-fit-skip]') || el.hasAttribute('data-fit-ignore')) continue;
    if (el instanceof SVGElement) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') continue;
    if (
      cs.overflowX !== 'visible' ||
      cs.overflowY !== 'visible' ||
      cs.textOverflow === 'ellipsis'
    ) {
      out.push(el);
    }
  }
  return out;
}

function clipped(list: HTMLElement[]): boolean {
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    if (!el.isConnected) continue;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w === 0 && h === 0) continue;
    if (el.scrollHeight > h + 1 || (i > 0 && el.scrollWidth > w + 1)) return true;
  }
  return false;
}

function search(root: HTMLElement, list: HTMLElement[], { min, max }: FitRange): number {
  const set = (v: number) => root.style.setProperty('--fit', v.toFixed(3));
  set(max);
  if (!clipped(list)) return max;
  set(min);
  if (clipped(list)) return min;
  let lo = min;
  let hi = max;
  for (let i = 0; i < STEPS; i++) {
    const mid = (lo + hi) / 2;
    set(mid);
    if (clipped(list)) hi = mid;
    else lo = mid;
  }
  set(lo);
  return lo;
}

/** The --fit a tile's content ended up with (1 outside a fitted tile). */
export function fitOf(el: Element | null | undefined): number {
  const host = el?.closest('[data-fit-host]');
  if (!host) return 1;
  return parseFloat(getComputedStyle(host).getPropertyValue('--fit')) || 1;
}

/** Fit the text of the tile content `ref` (the element the tokens live on). */
export function useTextFit(ref: RefObject<HTMLElement>, range: FitRange | null): void {
  const min = range?.min;
  const max = range?.max;
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (min === undefined || max === undefined) {
      root.style.removeProperty('--fit');
      root.removeAttribute('data-fit-host');
      return;
    }
    root.setAttribute('data-fit-host', '');
    const r = { min, max };
    let list: HTMLElement[] = [];
    let raf = 0;
    let timer = 0;
    let last = 0;
    const run = () => {
      raf = 0;
      last = performance.now();
      list = candidates(root);
      search(root, list, r);
    };
    const schedule = () => {
      if (raf) return;
      // at most about once a second for a busy tile (a playing media card)
      const wait = 700 - (performance.now() - last);
      if (wait > 0) {
        if (!timer)
          timer = window.setTimeout(() => {
            timer = 0;
            schedule();
          }, wait);
        return;
      }
      raf = requestAnimationFrame(run);
    };
    const ro = new ResizeObserver(() => {
      // a resize always gets a full pass right away
      if (!raf) raf = requestAnimationFrame(run);
    });
    ro.observe(root);
    const mo = new MutationObserver((recs) => {
      // new or removed elements: a full pass; changed text only: a pass when
      // something got clipped (a clock or timer ticking costs next to nothing)
      if (recs.some((m) => m.type === 'childList')) schedule();
      else if (clipped(list)) schedule();
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    raf = requestAnimationFrame(run);
    return () => {
      ro.disconnect();
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      root.style.removeProperty('--fit');
      root.removeAttribute('data-fit-host');
    };
  }, [ref, min, max]);
}
