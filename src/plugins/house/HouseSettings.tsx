import type { SettingsKit } from '../types';
import { houseOptions, setHouseOptions } from './options';
import { EntityChooser } from '../../elements/EntityChooser';
import { useEntity } from '../../lib/ha/entities';
import { displayName } from '../../lib/names';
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
          hint="A script or scene of Home Assistant, such as a Goodnight script. haview only starts it: what it does is set in Home Assistant"
          wide
        >
          {o.extra.map((id) => (
            <Extra key={id} id={id} onRemove={() => setHouseOptions({ extra: o.extra.filter((x) => x !== id) })} />
          ))}
          <EntityChooser
            key={o.extra.length}
            current=""
            emptyLabel="Add a script or scene"
            startClosed
            filter={(en) => /^(script|scene)\./.test(en.entity_id) && !o.extra.includes(en.entity_id)}
            onPick={(id) => setHouseOptions({ extra: [...o.extra, id] })}
          />
        </Row>
      )}
    </>
  );
}

function Extra({ id, onRemove }: { id: string; onRemove: () => void }) {
  const name = displayName(useEntity(id).value, id);
  return (
    <div class={styles.modeRow}>
      <span>{name}</span>
      <button class={styles.modeBtn} onClick={onRemove} aria-label={`Remove ${name}`}>
        Remove
      </button>
    </div>
  );
}
