import { Modal } from '../../components/Modal';
import { pageIcons } from '../../lib/icons';
import styles from './settings.module.css';
import opt from '../../components/options.module.css';

export function IconPickerModal({
  current,
  onPick,
  onClose,
}: {
  current: string;
  onPick: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} maxWidth={340} label="Pick an icon">
      <header class={opt.header}>
        <span>Pick an icon</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.iconGrid}>
        {Object.entries(pageIcons).map(([name, path]) => (
          <button
            key={name}
            class={`${styles.iconChoice}${name === current ? ` ${styles.iconChoiceActive}` : ''}`}
            onClick={() => {
              onPick(name);
              onClose();
            }}
            aria-label={`Icon: ${name}`}
          >
            <svg viewBox="0 0 24 24">
              <path d={path} fill="currentColor" />
            </svg>
          </button>
        ))}
      </div>
    </Modal>
  );
}
