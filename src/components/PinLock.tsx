import { useEffect, useState } from 'preact/hooks';
import { askPin, lock, pinInfo, unlockUntil } from '../lib/pin';
import { navigate } from '../lib/router';
import { settings } from '../lib/settings';
import styles from './pinPad.module.css';

/** "Unlocked · 4 min · Lock" while this screen may make changes */
export function UnlockedBadge() {
  const until = unlockUntil.value;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => tick((t) => t + 1), 15_000);
    return () => clearInterval(id);
  }, [until]);
  if (!pinInfo.value?.required || until <= Date.now()) return null;
  const mins = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return (
    <button
      class={styles.badge}
      onClick={() => void lock()}
      title="Changes need the PIN again after 5 minutes without a change. Tap to lock now."
    >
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
