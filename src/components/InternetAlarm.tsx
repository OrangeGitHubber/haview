import { useState } from 'preact/hooks';
import { useInternetAlarmOn } from '../lib/ha/internet';
import { useEntity } from '../lib/ha/entities';
import { useWaterAlarmOn } from '../lib/ha/water';
import { callSvc } from '../lib/ha/service';
import { fmtTime } from '../lib/datetime';
import { settings } from '../lib/settings';
import { MdiIcon } from './MdiIcon';
import styles from './packageAlarm.module.css';

/**
 * Internet alarm (settings.internetAlarm): Home Assistant turns internetEntity
 * on when the house moves to its backup internet connection, and off when the
 * normal one is back. Meanwhile the screen glows and pulses purple with a
 * banner; the banner's text is the entity's name. "Got it" (two taps, like
 * the package alarm) turns the entity off, which clears every screen. Water
 * goes before this one, and this one before the package alarm.
 */
export function InternetAlarm() {
  const id = settings.value.internetEntity;
  const e = useEntity(id).value;
  const on = useInternetAlarmOn();
  const water = useWaterAlarmOn();
  const [armed, setArmed] = useState(false);
  if (!on || water || !e) return null;
  const since = new Date(e.last_changed);
  const clear = () => {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    void callSvc('input_boolean', 'turn_off', undefined, { entity_id: id });
  };
  const name = e.attributes.friendly_name;
  return (
    <>
      <div class={`${styles.glow} ${styles.internet}`} aria-hidden="true" />
      <div class={`${styles.banner} ${styles.internet}`} role="alert">
        <MdiIcon names={['mdi:signal-4g', 'mdi:web-off']} class={styles.icon} />
        <span class={styles.title}>
          {typeof name === 'string' && name ? name : 'Internet is on the backup'}
        </span>
        {!Number.isNaN(since.getTime()) && (
          <span class={styles.since}>
            since {fmtTime(since, { hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
        <button
          type="button"
          class={armed ? `${styles.clear} ${styles.armed}` : styles.clear}
          onClick={clear}
        >
          {armed ? 'Tap again to clear' : 'Got it'}
        </button>
      </div>
    </>
  );
}
