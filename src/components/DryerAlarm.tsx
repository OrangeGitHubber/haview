import { useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { clearDryer, useDryerAlarmOn } from '../lib/ha/dryer';
import { fmtTime } from '../lib/datetime';
import { settings } from '../lib/settings';
import { MdiIcon } from './MdiIcon';
import styles from './packageAlarm.module.css';

/**
 * Dryer alarm (settings.dryerAlarm): from the end of a load until someone
 * clears it, the screen glows and pulses teal with a banner, like the package
 * alarm; the banner's text is the helper's name. "Clear" (two taps) turns the
 * helper off, on every screen, which also stops Home Assistant's reminders. A
 * new load does the same. The least urgent of the alarms: it waits behind a
 * package, the internet alarm and water.
 */
export function DryerAlarm() {
  const e = useEntity(settings.value.dryerEntity).value;
  const on = useDryerAlarmOn();
  const [armed, setArmed] = useState(false);
  if (!on || !e) return null;
  const since = new Date(e.last_changed);
  const name = e.attributes.friendly_name;
  const clear = () => {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    clearDryer();
  };
  return (
    <>
      <div class={`${styles.glow} ${styles.dryer}`} aria-hidden="true" />
      <div class={`${styles.banner} ${styles.dryer}`} role="status">
        <MdiIcon names={['mdi:tumble-dryer']} class={styles.icon} />
        <span class={styles.title}>{typeof name === 'string' && name ? name : 'Dryer is done'}</span>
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
          {armed ? 'Tap again to clear' : 'Clear'}
        </button>
      </div>
    </>
  );
}
