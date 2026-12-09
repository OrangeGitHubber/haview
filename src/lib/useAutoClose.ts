import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Close a popup by itself after `secs` seconds (0 = never). Any tap anywhere
 * on the screen restarts the countdown: inside the popup, but also in a
 * dialog opened on top of it (light controls, nickname), which is portalled
 * outside the popup's DOM. Returns a counter that changes on each restart,
 * to key the countdown bar so its animation starts over.
 */
export function useAutoClose(secs: number, onClose: () => void): number {
  const [round, setRound] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!secs) return;
    const bump = () => setRound((r) => r + 1);
    // capture: dialogs stop propagation of their own clicks
    document.addEventListener('pointerdown', bump, true);
    return () => document.removeEventListener('pointerdown', bump, true);
  }, [secs]);

  useEffect(() => {
    if (!secs) return;
    const t = setTimeout(() => closeRef.current(), secs * 1000);
    return () => clearTimeout(t);
  }, [secs, round]);

  return round;
}
