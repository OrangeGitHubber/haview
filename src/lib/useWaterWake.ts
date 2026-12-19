import { useEffect, useRef, useState } from 'preact/hooks';
import { navigate } from './router';

/**
 * Water alarm takeover. The moment water is detected (the alert turns on, or
 * a sensor turns wet), jump to the main (first) page, from any page, room or
 * Settings, so the alarm shows on the screen people know. Returns true while
 * the screen must stay awake: while the alarm shows, and for `holdMs` after
 * it ends (someone may still be dealing with it), so the night dim and
 * screensaver don't snap straight back.
 */
export function useWaterWake(
  wet: boolean,
  onPrimary: boolean,
  primaryId: string | undefined,
  holdMs: number,
): boolean {
  const [holding, setHolding] = useState(false);
  const was = useRef(false);

  useEffect(() => {
    const started = wet && !was.current;
    const cleared = !wet && was.current;
    was.current = wet;
    if (started && !onPrimary && primaryId) navigate(primaryId);
    if (cleared && holdMs > 0) {
      setHolding(true);
      const t = setTimeout(() => setHolding(false), holdMs);
      return () => clearTimeout(t);
    }
    if (wet) setHolding(false);
  }, [wet]);

  return wet || holding;
}
