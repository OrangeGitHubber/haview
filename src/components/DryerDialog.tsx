import { useEffect } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { DryerDrawing } from './DryerDrawing';
import { clearDryer, fmtRun, isHeating, type Dryer } from '../lib/ha/dryer';
import { useMinuteTick } from '../lib/alertsFeed';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { fmtTime } from '../lib/datetime';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

const at = (d: Date | null) => (d ? fmtTime(d, { hour: 'numeric', minute: '2-digit' }) : '');

/**
 * Behind the dryer pill. Running: since when and when it last heated. Done:
 * how long it ran, and Clear, the same as on the banner. Closes by itself like
 * the other pill lists, and once there is nothing left to show.
 */
export function DryerDialog({ dryer, onClose }: { dryer: Dryer | null; onClose: () => void }) {
  useMinuteTick();
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  useEffect(() => {
    if (!dryer) onClose();
  }, [!dryer]);
  if (!dryer) return null;
  const running = dryer.state === 'running';
  const lines = running
    ? [dryer.since && `started ${at(dryer.since)}`, dryer.lastHeat && `last heat ${at(dryer.lastHeat)}`]
    : [dryer.since && `since ${at(dryer.since)}`, dryer.minutes > 0 && `ran ${fmtRun(dryer.minutes)}`];
  return (
    <Modal onClose={onClose} maxWidth={440} label="Dryer">
      <header class={opt.header}>
        <span>{running ? 'Dryer is running' : 'Dryer is done'}</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <div class={`${styles.batRow} ${styles.dryerRow}`}>
          <DryerDrawing
            state={!running ? 'done' : isHeating(dryer) ? 'dry' : 'cool'}
            class={styles.dryerArt}
          />
          <span class={styles.batName}>
            {running
              ? dryer.since
                ? `Running for ${fmtRun((Date.now() - dryer.since.getTime()) / 60_000)}`
                : 'Running'
              : 'Take out the laundry'}
            <small>{lines.filter(Boolean).join(' · ')}</small>
          </span>
        </div>
        <div class={styles.batFoot}>
          <span class={opt.dim}>
            {running
              ? 'It counts as done after 5 minutes without heat.'
              : 'Clear stops the reminders and the banner on every screen.'}
          </span>
          {!running && (
            <button
              type="button"
              class={styles.allOff}
              onClick={() => {
                clearDryer();
                onClose();
              }}
            >
              <MdiIcon names={['mdi:check']} />
              Clear
            </button>
          )}
        </div>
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
