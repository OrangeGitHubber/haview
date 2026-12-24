import { Glyph } from '../components/Glyph';
import { useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { openSettings } from '../views/settings/openSettings';
import { plugins } from './registry';
import grid from '../grid/grid.module.css';
import styles from './pluginPageFab.module.css';

const PENCIL =
  'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.9959.9959 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z';

/**
 * The ✎ on a plugin page (EnvView…). Such a page is the plugin's own board
 * and holds no cards, so there is no layout to edit: the pencil says so and
 * points to the plugin's options, instead of being missing (which looked
 * like editing was broken).
 */
export function PluginPageFab({ pluginId }: { pluginId?: string }) {
  const [open, setOpen] = useState(false);
  const name = plugins.find((p) => p.id === pluginId)?.name ?? 'This plugin';
  return (
    <>
      <button class={grid.fab} onClick={() => setOpen(true)} aria-label="Edit this page">
        <svg viewBox="0 0 24 24">
          <Glyph name="pencil" d={PENCIL} />
        </svg>
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} maxWidth={440} labelledBy="plugin-fab-title">
          <div class={styles.box}>
            <header class={styles.head}>
              <h2 id="plugin-fab-title">This page can't hold cards</h2>
              <button class="hv-close" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </header>
            <p>
              This is the <strong>{name}</strong> page: it fills the whole page by itself, so there are
              no cards to add or move here, and a card can't be moved onto it.
            </p>
            <p>
              What a tap does, how it looks and whether this page shows at all are in{' '}
              <strong>Settings → Plugins → {name}</strong>.
            </p>
            <div class={styles.actions}>
              <button class={styles.btn} onClick={() => setOpen(false)}>
                Close
              </button>
              <button
                class={`${styles.btn} ${styles.primary}`}
                onClick={() => {
                  setOpen(false);
                  openSettings('plugins');
                }}
              >
                Open {name} settings
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
