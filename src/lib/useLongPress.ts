import { useRef } from 'preact/hooks';

const HOLD_MS = 600;
const SLOP_PX = 10;

/**
 * Press-and-hold on a card. Returns handlers to spread on the element. After
 * a long press, the click that follows (finger lifted) is swallowed so the
 * card doesn't also toggle. The browser's own long-press menu is suppressed.
 */
export function useLongPress(onLong: (() => void) | null) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<[number, number] | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  };

  if (!onLong) return {};
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      fired.current = false;
      start.current = [e.clientX, e.clientY];
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        fired.current = true;
        start.current = null;
        onLong();
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s[0], e.clientY - s[1]) > SLOP_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: Event) => e.preventDefault(),
    onClickCapture: (e: Event) => {
      if (fired.current) {
        fired.current = false;
        // stopImmediate: the card's own onClick sits on this same element
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
  };
}
