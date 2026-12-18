import { useEffect, useState } from 'preact/hooks';
import { askPin, lock, pinInfo, unlockUntil } from '../lib/pin';
import { navigate } from '../lib/router';
import { settings } from '../lib/settings';
import { pageEditing } from '../grid/editMode';
import styles from './pinPad.module.css';

/** minutes this screen stays unlocked (null = locked, or no PIN), ticking */
function useUnlockedMins(): number | null {
  const until = unlockUntil.value;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => tick((t) => t + 1), 15_000);
    return () => clearInterval(id);
  }, [until]);
  if (!pinInfo.value?.required || until <= Date.now()) return null;
  return Math.max(1, Math.ceil((until - Date.now()) / 60_000));
}

const LOCK_TIP = 'Changes need the PIN again after 5 minutes without a change. Tap to lock now.';

/** "Unlocked · 4 min · Lock" while this screen may make changes. Floats at
    the top (at the bottom on a phone); in edit mode the edit bar shows it */
export function UnlockedBadge() {
  const mins = useUnlockedMins();
  const show = mins !== null && !pageEditing.value;
  // a phone's page keeps room below its last card for the pill
  useEffect(() => {
    if (!show) return;
    const root = document.documentElement;
    root.setAttribute('data-unlocked', '');
    return () => root.removeAttribute('data-unlocked');
  }, [show]);
  if (!show) return null;
  return (
    <button class={styles.badge} onClick={() => void lock()} title={LOCK_TIP}>
      🔓 Unlocked · {mins} min · Lock
    </button>
  );
}

/** the same, as a button in the edit bar */
export function UnlockedChip({ class: cls }: { class?: string }) {
  const mins = useUnlockedMins();
  if (mins === null) return null;
  return (
    <button class={`${styles.chip}${cls ? ` ${cls}` : ''}`} onClick={() => void lock()} title={LOCK_TIP}>
      🔓 Unlocked · {mins} min · Lock
    </button>
  );
}

/** in place of Settings on a locked screen: asks for the PIN straight away */
export function SettingsLocked() {
  const [asked, setAsked] = useState(false);
  const ask = () => {
    setAsked(true);
    void askPin('Opening Settings needs the PIN.').then((ok) => {
      if (!ok) navigate(settings.peek().pages[0]?.id ?? '');
    });
  };
  useEffect(ask, []);
  return (
    <div class={styles.locked}>
      <h1 class="view-title">🔒 Settings are locked</h1>
      <p>Changes on this screen need the PIN.</p>
      {asked && (
        <button class={styles.btn} onClick={ask}>
          Enter PIN
        </button>
      )}
    </div>
  );
}
