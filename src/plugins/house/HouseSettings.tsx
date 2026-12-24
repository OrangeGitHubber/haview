import type { SettingsKit } from '../types';
import { houseOptions, setHouseOptions } from './options';
import { StartButtonsEditor } from '../../elements/StartButtonsEditor';
import styles from '../../views/settings/settings.module.css';

/** Settings → Plugins → House */
export default function HouseSettings({ Row, Toggle }: SettingsKit) {
  const o = houseOptions();
  return (
    <>
      <h2 class={styles.subhead}>House page (this profile)</h2>
      <Row
        label="Tapping a light"
        hint="Holding a light always shows its details: brightness, colour and when it last changed"
      >
        <div class={styles.modeRow}>
          {(
            [
              ['switch', 'Switch it'],
              ['details', 'Show details'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${styles.modeBtn}${o.tap === v ? ` ${styles.modeActive}` : ''}`}
              aria-pressed={o.tap === v}
              onClick={() => setHouseOptions({ tap: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Furniture" hint="The beds, cabinets and other large things the scan found">
        <Toggle
          label="Furniture"
          checked={o.furniture}
          onChange={(v) => setHouseOptions({ furniture: v })}
        />
      </Row>
      <Row
        label="Quick actions"
        hint="Large buttons under the house: every light off, robots out or home, lock up. Lights, robots starting and scripts ask for a second tap"
      >
        <Toggle label="Quick actions" checked={o.quick} onChange={(v) => setHouseOptions({ quick: v })} />
      </Row>
      {o.quick && (
        <Row
          label="More buttons"
          hint="A scene, script or automation of Home Assistant, such as Goodnight. haview only starts it: what it does is set in Home Assistant"
          wide
        >
          <StartButtonsEditor buttons={o.extra} onChange={(extra) => setHouseOptions({ extra })} />
        </Row>
      )}
    </>
  );
}
