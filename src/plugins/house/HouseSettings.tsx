import type { SettingsKit } from '../types';
import { houseOptions, setHouseOptions, type ExtraButton } from './options';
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
          hint="A script or scene of Home Assistant, such as a Goodnight scene, with a name of your own on the button. haview only starts it: what it does is set in Home Assistant"
          wide
        >
          {o.extra.map((b) => (
            <Extra
              key={b.id}
              button={b}
              onName={(name) =>
                setHouseOptions({ extra: o.extra.map((x) => (x.id === b.id ? { ...x, name } : x)) })
              }
              onRemove={() => setHouseOptions({ extra: o.extra.filter((x) => x.id !== b.id) })}
            />
          ))}
          <EntityChooser
            key={o.extra.length}
            current=""
            emptyLabel="Add a script or scene"
            startClosed
            filter={(en) => /^(script|scene)\./.test(en.entity_id) && !o.extra.some((x) => x.id === en.entity_id)}
            onPick={(id) => setHouseOptions({ extra: [...o.extra, { id, name: '' }] })}
          />
        </Row>
      )}
    </>
  );
}

function Extra({
  button,
  onName,
  onRemove,
}: {
  button: ExtraButton;
  onName: (name: string) => void;
  onRemove: () => void;
}) {
  const name = displayName(useEntity(button.id).value, button.id);
  return (
    <label class={styles.stackField}>
      {name}
      <span class={styles.modeRow}>
        <input
          type="text"
          value={button.name}
          placeholder="Name on the button"
          maxLength={24}
          onInput={(e) => onName((e.target as HTMLInputElement).value)}
        />
        <button type="button" class={styles.modeBtn} onClick={onRemove} aria-label={`Remove ${name}`}>
          Remove
        </button>
      </span>
    </label>
  );
}
