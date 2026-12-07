import { useEffect } from 'preact/hooks';
import { navigate } from './router';

/**
 * Kiosk "go home": while the screen shows anything other than the primary
 * (first) page — another page, a hidden room page, or Settings — go back to
 * the primary page after `minutes` with no touch. Any tap, key or scroll
 * restarts the countdown. 0 minutes = off.
 *
 * Only deliberate inputs count (not pointermove): kiosk browsers emit phantom
 * pointer moves that would otherwise keep a page open forever (see useIdle).
 */
export function useReturnHome(onPrimary: boolean, primaryId: string | undefined, minutes: number) {
  useEffect(() => {
    if (onPrimary || !primaryId || minutes <= 0) return;
    const ms = minutes * 60_000;
    let timer = window.setTimeout(go, ms);
    function go() {
      navigate(primaryId!);
    }
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(go, ms);
    };
    const events = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'input'];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true, capture: true });
    return () => {
      clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset, { capture: true });
    };
  }, [onPrimary, primaryId, minutes]);
}
