import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { pinPrompt, unlock } from '../lib/pin';
import styles from './pinPad.module.css';

/** Big on-screen keypad; the server checks the PIN and rate-limits tries. */
export function PinPad({
  note,
  onCancel,
  onUnlocked,
}: {
  note: string;
  onCancel: () => void;
  onUnlocked: () => void;
}) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (value: string) => {
    if (!value || busy) return;
    setBusy(true);
    try {
      await unlock(value);
      onUnlocked();
    } catch (e) {
      setErr((e as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const press = (k: string) => {
    setErr(null);
    if (k === '⌫') setPin((p) => p.slice(0, -1));
    else if (k === 'OK') void submit(pin);
    else if (pin.length < 12) setPin((p) => p + k);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') press('OK');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <Modal onClose={onCancel} maxWidth={340} labelledBy="pin-title">
      <div class={styles.dialog}>
        <h2 id="pin-title" class={styles.title}>
          🔒 Enter PIN
        </h2>
        <p class={styles.note}>{note}</p>
        <div class={styles.dots} aria-live="polite">
          {pin.length ? '●'.repeat(pin.length) : <span class={styles.hint}>—</span>}
        </div>
        {err && <p class={styles.err}>{err}</p>}
        <div class={styles.grid}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => (
            <button
              key={k}
              class={`${styles.key}${k === 'OK' ? ` ${styles.ok}` : ''}`}
              disabled={busy || (k === 'OK' && !pin)}
              onClick={() => press(k)}
              aria-label={k === '⌫' ? 'Delete' : k === 'OK' ? 'Unlock' : k}
            >
              {k}
            </button>
          ))}
        </div>
        <div class={styles.buttons}>
          <button class={styles.btn} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Mounted once in the Shell: shows the keypad whenever something asks for the PIN. */
export function PinPromptHost() {
  const p = pinPrompt.value;
  if (!p) return null;
  return (
    <PinPad
      note={`${p.reason} It stays unlocked for 5 minutes after the last change.`}
      onCancel={() => p.done(false)}
      onUnlocked={() => p.done(true)}
    />
  );
}
