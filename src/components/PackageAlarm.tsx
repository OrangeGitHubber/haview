import { useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { useInternetAlarmOn } from '../lib/ha/internet';
import { useWaterAlarmOn } from '../lib/ha/water';
import { callSvc } from '../lib/ha/service';
import { fmtTime } from '../lib/datetime';
import { settings } from '../lib/settings';
import { MdiIcon } from './MdiIcon';
import styles from './packageAlarm.module.css';

/**
 * Package alarm (settings.packageAlarm): while the package entity (by default
 * input_boolean.package_at_front_door, turned on by the HA automation
 * "Doorbell Package Detected Announcement") is on, the screen glows and pulses
 * brown with a banner, the same way the water alarm glows red. The camera
 * can't tell when a package is picked up, so the banner's "Picked up" button
 * turns the entity off (two taps, so a brush past the screen doesn't clear
 * it). A water or internet alarm goes first: the package glow hides meanwhile.
 */
export function PackageAlarm() {
  const s = settings.value;
  const e = useEntity(s.packageEntity).value;
  const water = useWaterAlarmOn();
  const internet = useInternetAlarmOn();
  const [armed, setArmed] = useState(false);
  if (!s.packageAlarm || water || internet || e?.state !== 'on') return null;
  const since = new Date(e.last_changed);
  const clear = () => {
    if (!armed) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);
      return;
    }
    setArmed(false);
    const [domain] = s.packageEntity.split('.');
    void callSvc(
      domain === 'input_boolean' ? 'input_boolean' : 'homeassistant',
      'turn_off',
      undefined,
      {
        entity_id: s.packageEntity,
      },
    );
  };
  return (
    <>
      <div class={styles.glow} aria-hidden="true" />
      <div class={styles.banner} role="status">
        <MdiIcon names={['mdi:package-variant-closed']} class={styles.icon} />
        <span class={styles.title}>Package at the front door</span>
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
          {armed ? 'Tap again to clear' : 'Picked up'}
        </button>
      </div>
    </>
  );
}
