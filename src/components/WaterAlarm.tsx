import { useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { useWetSensors } from '../lib/ha/water';
import { displayName } from '../lib/names';
import { MdiIcon } from './MdiIcon';
import { DevicePopup } from '../elements/DevicePopup';
import styles from './waterAlarm.module.css';

/**
 * Water leak alarm (settings.waterAlarm): while any watched moisture sensor
 * reads wet, the whole screen glows and pulses red and a banner names the
 * sensor(s), over every page, the night dim and the screensaver. It can't
 * be dismissed: it goes away by itself once the sensor reads dry. Tap a
 * name for the sensor's card (room, when it changed).
 */
export function WaterAlarm() {
  const wet = useWetSensors();
  const [details, setDetails] = useState<string | null>(null);
  if (!wet.length) return null;
  return (
    <>
      <div class={styles.glow} aria-hidden="true" />
      <div class={styles.banner} role="alert">
        <MdiIcon names={['mdi:water-alert']} class={styles.icon} />
        <span class={styles.title}>Water detected</span>
        <span class={styles.names}>
          {wet.map((id) => (
            <Name key={id} id={id} onOpen={() => setDetails(id)} />
          ))}
        </span>
      </div>
      {details && <DevicePopup entityId={details} onClose={() => setDetails(null)} />}
    </>
  );
}

function Name({ id, onOpen }: { id: string; onOpen: () => void }) {
  const e = useEntity(id).value;
  return (
    <button type="button" class={styles.name} onClick={onOpen}>
      {displayName(e, id)}
    </button>
  );
}
