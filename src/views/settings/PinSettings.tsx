import { useState } from 'preact/hooks';
import { changePin, lock, pinInfo, unlockUntil } from '../../lib/pin';
import styles from './settings.module.css';

/**
 * Settings → System → PIN: one PIN for every change from any screen
 * (firewall blocks and settings). Kept by the server (server/pin.mjs).
 */
export function PinSettings() {
  const info = pinInfo.value;
  const [open, setOpen] = useState(false);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!info) return <p class={styles.dim}>Checking…</p>;

  const run = async (pin: string, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await changePin(pin);
      setMsg({ ok: true, text: done });
      setOpen(false);
      setA('');
      setB('');
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!/^[0-9]{4,12}$/.test(a)) return setMsg({ ok: false, text: 'Use 4 to 12 digits.' });
    if (a !== b) return setMsg({ ok: false, text: 'The two PINs are not the same.' });
    void run(a, info.required ? 'PIN changed. Other screens need the new PIN.' : 'PIN set. Every screen now needs it for changes.');
  };

  const digits = (set: (v: string) => void) => (e: Event) =>
    set((e.target as HTMLInputElement).value.replace(/[^0-9]/g, '').slice(0, 12));

  return (
    <>
      <p class={styles.dim}>
        {info.required
          ? 'Every screen asks for this PIN before Settings, page editing, card settings or a firewall block. One PIN unlocks everything on that screen for 5 minutes after the last change.'
          : 'No PIN: anyone signed in can change settings and firewall blocks from any screen.'}
      </p>
      {info.source === 'env' && (
        <p class={styles.dim}>
          This PIN is set in the container (<code>TRAFFIC_PIN</code>), so it can only be changed there.
        </p>
      )}
      {info.source !== 'env' && !info.canChange && (
        <p class={styles.dim}>Only the logins allowed to block apps can change the PIN.</p>
      )}

      {info.source !== 'env' && info.canChange && !open && (
        <div class={styles.buttonRow}>
          <button class={styles.primaryBtn} onClick={() => setOpen(true)}>
            {info.required ? 'Change PIN…' : 'Set a PIN…'}
          </button>
          {info.required && info.source === 'default' && (
            <button
              class={styles.fileBtn}
              disabled={busy}
              onClick={() => {
                if (confirm('Remove the PIN? Anyone signed in could then change settings and blocks.'))
                  void run('', 'PIN removed.');
              }}
            >
              Remove PIN
            </button>
          )}
          {info.required && unlockUntil.value > 0 && (
            <button class={styles.fileBtn} onClick={() => void lock()}>
              Lock this screen now
            </button>
          )}
        </div>
      )}

      {open && (
        <div class={styles.fieldRow}>
          <label class={styles.field}>
            <span>New PIN (4–12 digits)</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={a}
              onInput={digits(setA)}
            />
          </label>
          <label class={styles.field}>
            <span>New PIN again</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={b}
              onInput={digits(setB)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
          </label>
          <div class={styles.buttonRow}>
            <button class={styles.primaryBtn} disabled={busy || !a || !b} onClick={save}>
              Save PIN
            </button>
            <button class={styles.fileBtn} onClick={() => (setOpen(false), setA(''), setB(''), setMsg(null))}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {msg && <p class={msg.ok ? styles.msgOk : styles.msgErr}>{msg.text}</p>}
    </>
  );
}
