import { useEffect, useRef, useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { clearWaterAlert, useSilentWaterSensors, type WaterAlert as Alert } from '../lib/ha/water';
import { minuteTick } from '../lib/clock';
import { fmtDate, fmtTime, startOfDay } from '../lib/datetime';
import { displayName } from '../lib/names';
import { MdiIcon } from './MdiIcon';
import styles from './waterAlert.module.css';

/** the second tap has to come this soon */
const ARM_MS = 4000;
/** Home Assistant said yes: the alert should be gone by then */
const GONE_MS = 4000;

/**
 * "Water detected" over the whole screen, above a pulsing red background. It
 * stays, also once the sensor is dry, until someone taps Clear alert twice (so
 * a brush past the screen doesn't clear it). That turns the helper off in Home
 * Assistant, which takes the alert off every screen; when it fails the alert
 * stays and says why. The page behind can't be used meanwhile.
 */
export function WaterAlert({ alert, wet }: { alert: Alert; wet: string[] }) {
  const [step, setStep] = useState<'idle' | 'armed' | 'busy'>('idle');
  const [error, setError] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();
  const alive = useRef(true);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // not the button: a stray Enter or space must not clear anything
    root.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      window.clearTimeout(timer.current);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  const after = (ms: number, then: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(then, ms);
  };
  const failed = (why: string) => {
    if (!alive.current) return;
    setStep('idle');
    setError(why);
  };
  const clear = () => {
    if (step === 'busy') return;
    if (step === 'idle') {
      setStep('armed');
      after(ARM_MS, () => setStep('idle'));
      return;
    }
    setStep('busy');
    setError('');
    window.clearTimeout(timer.current);
    clearWaterAlert(alert.entityId)
      .then(() => {
        // the helper turning off takes this whole alert away
        if (alive.current)
          after(GONE_MS, () => failed('Home Assistant still says the alert is on.'));
      })
      .catch((e: Error) => failed(e.message));
  };

  return (
    <div
      ref={root}
      class={styles.over}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="water-alert-title"
      aria-describedby="water-alert-text"
      tabIndex={-1}
    >
      <div class={styles.pulse} aria-hidden="true" />
      <div class={styles.panel}>
        <div class={styles.body}>
          <MdiIcon names={['mdi:water-alert']} class={styles.icon} />
          <h2 id="water-alert-title" class={styles.title}>
            Water detected
          </h2>
          <div id="water-alert-text" class={styles.text}>
            {alert.info && (
              <p class={alert.info.length > 90 ? `${styles.info} ${styles.long}` : styles.info}>
                {alert.info}
              </p>
            )}
            <p class={styles.facts}>
              {!Number.isNaN(alert.since.getTime()) && <span>since {sinceText(alert.since)}</span>}
              <SensorState wet={wet} />
            </p>
          </div>
        </div>
        <div class={styles.foot}>
          {error && (
            <p class={styles.error} role="alert">
              <strong>Not cleared.</strong> {error}
            </p>
          )}
          <button
            type="button"
            class={step === 'armed' ? `${styles.clear} ${styles.armed}` : styles.clear}
            disabled={step === 'busy'}
            onClick={clear}
          >
            {step === 'armed' ? 'Tap again to clear' : step === 'busy' ? 'Clearing…' : 'Clear alert'}
          </button>
          <p class={styles.small}>Clears it on every screen. The water valve stays as it is.</p>
        </div>
      </div>
    </div>
  );
}

/** what the sensors say now: the alert itself stays either way */
function SensorState({ wet }: { wet: string[] }) {
  const silent = useSilentWaterSensors().length;
  if (wet.length)
    return (
      <span class={`${styles.state} ${styles.wet}`}>
        <MdiIcon names={['mdi:water']} class={styles.stateIcon} />
        <span>
          Still wet:{' '}
          {wet.map((id, i) => (
            <Name key={id} id={id} first={i === 0} />
          ))}
        </span>
      </span>
    );
  return (
    <span class={styles.state}>
      <MdiIcon names={['mdi:water-off', 'mdi:water']} class={styles.stateIcon} />
      <span>
        {silent
          ? `No sensor reads wet now, ${silent} ${silent === 1 ? 'gives' : 'give'} no reading`
          : 'The sensor is dry now'}
      </span>
    </span>
  );
}

function Name({ id, first }: { id: string; first: boolean }) {
  const e = useEntity(id).value;
  return (
    <>
      {first ? '' : ', '}
      {displayName(e, id)}
    </>
  );
}

/** "3:49 PM", with the day in front when that wasn't today */
function sinceText(d: Date): string {
  const time = fmtTime(d, { hour: 'numeric', minute: '2-digit' });
  if (d.getTime() >= startOfDay(new Date(minuteTick.value)).getTime()) return time;
  return `${fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}
