import { useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { haName, nicknameOf, setNickname } from '../lib/names';
import opt from '../components/options.module.css';
import styles from './elements.module.css';

/**
 * Give an entity a haview nickname (opened by long-pressing its card). HA's
 * own name is shown for reference and is what "Use the Home Assistant name"
 * goes back to; nothing is changed in Home Assistant.
 */
export function NameDialog({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const ha = haName(entity, entityId);
  const current = nicknameOf(entityId);
  const [value, setValue] = useState(current ?? ha);

  const save = () => {
    setNickname(entityId, value, ha);
    onClose();
  };

  return (
    <Modal onClose={onClose} maxWidth={440} label="Name on this dashboard">
      <header class={opt.header}>
        <span>Name on this dashboard</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <label class={opt.fieldWide}>
          Nickname
          <input
            class={styles.nameInput}
            type="text"
            value={value}
            maxLength={60}
            onInput={(e) => setValue((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
            }}
          />
        </label>
        <p class={opt.dim}>
          Home Assistant calls it <strong>{ha}</strong>. A nickname only changes what this profile's
          cards show; Home Assistant keeps its own name.
        </p>
        {current && (
          <button
            class={opt.linkBtn}
            onClick={() => {
              setNickname(entityId, '', ha);
              onClose();
            }}
          >
            Use the Home Assistant name
          </button>
        )}
        <div class={opt.footerRow}>
          <button class={opt.closeBtn} onClick={onClose}>
            Cancel
          </button>
          <button class={opt.goBtn} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}
