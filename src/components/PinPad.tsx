import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { pinPrompt, unlock } from '../lib/pin';
import styles from './pinPad.module.css';

/** Big on-screen keypad; the server checks the PIN and rate-limits tries. */
export function PinPad({
  note,
  why,
  onCancel,
  onUnlocked,
}: {
  note: string;
  /** what it is for, in the change history: "changing blocks" */
  why: string;
  onCancel: () => void;
  onUnlocked: () => void;
}) {
  const [pin, setPinState] = useState('');
  // the PIN as typed so far, read by keys pressed faster than a re-render
  const pinRef = useRef('');
  const setPin = (v: string) => {
    pinRef.current = v;
    setPinState(v);
  };
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (value: string) => {
    if (!value || busy) return;
    setBusy(true);
    try {
      await unlock(value, why);
      onUnlocked();
    } catch (e) {
      setErr((e as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  // the key buttons, to flash the one pressed (by tap, click or keyboard)
  const keyEls = useRef(new Map<string, HTMLButtonElement>());
  const flash = (k: string) => {
    const el = keyEls.current.get(k);
    if (!el || typeof el.animate !== 'function') return;
    el.animate(
      [
        {
          background: 'var(--accent)',
          borderColor: 'var(--accent)',
          color: 'var(--on-accent, #1d1206)',
          transform: 'scale(0.94)',
        },
        { transform: 'scale(1)' },
      ],
      { duration: 260, easing: 'ease-out' },
    );
  };

  const press = (k: string) => {
    flash(k);
    setErr(null);
    const cur = pinRef.current;
    if (k === '⌫') setPin(cur.slice(0, -1));
    else if (k === 'OK') void submit(cur);
    else if (cur.length < 12) setPin(cur + k);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // the physical key, so the number pad works with NumLock off too (it
      // then sends End, ArrowDown, PageDown… as e.key)
      const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)?.[1] ?? (/^[0-9]$/.test(e.key) ? e.key : null);
      let k: string | null = null;
      if (digit) k = digit;
      else if (e.key === 'Backspace' || e.key === 'Delete' || e.code === 'NumpadDecimal') k = '⌫';
      else if (e.key === 'Enter' || e.code === 'NumpadEnter') k = 'OK';
      if (!k) return;
      // keeps Enter from also clicking the focused key button, and digits out
      // of any text box behind the dialog
      e.preventDefault();
      if (k === 'OK' && !pinRef.current) return;
      press(k);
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
              ref={(el) => {
                if (el) keyEls.current.set(k, el);
                else keyEls.current.delete(k);
              }}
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
      why={p.reason.replace(/ needs the PIN\.$/, '')}
      note={`${p.reason} It stays unlocked for 5 minutes after the last change.`}
      onCancel={() => p.done(false)}
      onUnlocked={() => p.done(true)}
    />
  );
}
