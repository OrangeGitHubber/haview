import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { noteAction } from '../lib/history';
import { withPin } from '../lib/pin';
import { fmtDate, fmtTime } from '../lib/datetime';
import { confirmReplaced, dismissQuestion, type ReplacedQuestion } from '../lib/ha/batteryReplaced';
import { useAutoClose } from '../lib/useAutoClose';
import { settings } from '../lib/settings';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

function when(d: Date): string {
  const today = new Date().toDateString() === d.toDateString();
  const t = fmtTime(d, { hour: 'numeric', minute: '2-digit' });
  return today
    ? `today at ${t}`
    : `${fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' })} at ${t}`;
}

const pct = (v: number | null) => (v === null ? '?' : `${Math.round(v)}%`);

/**
 * Behind the "new batteries?" pill: each device whose battery jumped up,
 * asking whether its batteries were replaced. "Yes" (PIN) presses that
 * device's Battery Notes "Battery replaced" button, the same as pressing it
 * in HA; "No" drops the question. Closing the dialog leaves the question for
 * later. The list comes from HA, so answering on one screen clears it on all.
 */
export function BatteryReplacedDialog({
  questions,
  onClose,
}: {
  questions: ReplacedQuestion[];
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  // answered keys stay hidden until HA's list catches up
  const [answered, setAnswered] = useState<string[]>([]);
  const open = questions.filter((q) => !answered.includes(q.key));

  // closes by itself like the other pill lists; an open question stays
  const secs = busy ? 0 : settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);

  useEffect(() => {
    if (questions.length === 0) onClose();
  }, [questions.length]);

  const run = (q: ReplacedQuestion, fn: (q: ReplacedQuestion) => Promise<void>) => {
    setBusy(q.key);
    setErr('');
    fn(q)
      .then(() => setAnswered((a) => [...a, q.key]))
      .catch((e: unknown) =>
        setErr(
          `Home Assistant refused it: ${(e as { message?: string })?.message ?? String(e)}`.slice(
            0,
            200,
          ),
        ),
      )
      .finally(() => setBusy(null));
  };

  const yes = (q: ReplacedQuestion) =>
    withPin(`Marking the ${q.name} batteries as replaced needs the PIN.`, () =>
      run(q, (x) => confirmReplaced(x).then(() => noteAction({ what: 'batteryReplaced', name: x.name }))),
    );
  const no = (q: ReplacedQuestion) =>
    withPin(`Answering the question about the ${q.name} batteries needs the PIN.`, () =>
      run(q, (x) => dismissQuestion(x).then(() => noteAction({ what: 'batteryNotReplaced', name: x.name }))),
    );

  return (
    <Modal onClose={onClose} maxWidth={520} label="New batteries?">
      <header class={opt.header}>
        <span>Did you replace these batteries?</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        {open.length === 0 ? (
          <p class={opt.dim}>All answered.</p>
        ) : (
          <ul class={styles.batList}>
            {open.map((q) => (
              <li key={q.key} class={`${styles.batRow} ${styles.newRow}`}>
                <MdiIcon names={['mdi:battery-sync-outline']} class={styles.batIcon} />
                <span class={styles.batName}>
                  {q.name}
                  <small>
                    {[q.area, q.batteryType, q.at && when(q.at)].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span class={styles.batLevel}>
                  <b>{pct(q.level)}</b>
                  <small>was {pct(q.previous)}</small>
                </span>
                <span class={styles.newAnswer}>
                  <button
                    type="button"
                    class={`${styles.allOff} ${styles.newYes}`}
                    disabled={busy !== null}
                    onClick={() => yes(q)}
                  >
                    <MdiIcon names={['mdi:check']} />
                    {busy === q.key ? 'Saving…' : 'Yes, replaced'}
                  </button>
                  <button
                    type="button"
                    class={styles.allOff}
                    disabled={busy !== null}
                    onClick={() => no(q)}
                  >
                    No
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {err && <p class={styles.newErr}>{err}</p>}
        <p class={opt.dim}>
          “Yes” presses the device’s Battery replaced button in Battery Notes, so the replaced date
          becomes today. “No” only removes the question. Close to decide later.
        </p>
      </div>
      {secs > 0 && (
        <div
          key={round}
          class={`${styles.wxTimer} ${styles.listTimer}`}
          style={{ animationDuration: `${secs}s` }}
          aria-hidden="true"
        />
      )}
    </Modal>
  );
}
