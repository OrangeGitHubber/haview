import { useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { useWaterAlert, useWetSensors } from '../lib/ha/water';
import { displayName } from '../lib/names';
import { MdiIcon } from './MdiIcon';
import { WaterAlert } from './WaterAlert';
import { DevicePopup } from '../elements/DevicePopup';
import styles from './waterAlarm.module.css';

/**
 * Water leak alarm (settings.waterAlarm), over every page, the night dim and
 * the screensaver. While Home Assistant keeps its "water detected" helper on,
 * the big alert (WaterAlert) covers the screen until someone clears it.
 * Without that helper, or after clearing it too soon, a watched moisture
 * sensor that reads wet still makes the whole screen glow and pulse red, with
 * a banner that names the sensor(s). That can't be dismissed: it goes away by
 * itself once the sensor reads dry. Tap a name for the sensor's card (room,
 * when it changed).
 */
export function WaterAlarm() {
  const wet = useWetSensors();
  const alert = useWaterAlert();
  const [details, setDetails] = useState<string | null>(null);
  if (alert) return <WaterAlert alert={alert} wet={wet} />;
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
