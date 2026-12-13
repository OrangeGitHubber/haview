import { useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import type { GridElement } from '../grid/types';
import GraphCard, { GRAPH_WINDOWS } from './GraphCard';
import opt from '../components/options.module.css';
import styles from './elements.module.css';

/** A sensor's full history graph, opened by tapping its card on a room page. */
export function GraphPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const [hours, setHours] = useState(24);
  const name = displayName(entity, entityId);
  const element: GridElement = {
    id: `graph-${entityId}`,
    type: 'graph',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    options: { entityId, hours, title: 'Now', holdLast: true },
  };
  return (
    <Modal onClose={onClose} maxWidth={720} label={`${name} history`}>
      <header class={styles.detailHeader}>
        <span>{name}</span>
        <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.detailBody}>
        <div class={opt.seg}>
          {GRAPH_WINDOWS.map((w) => (
            <button
              key={w.hours}
              class={`${opt.segBtn}${hours === w.hours ? ` ${opt.segActive}` : ''}`}
              onClick={() => setHours(w.hours)}
              aria-pressed={hours === w.hours}
            >
              {w.label}
            </button>
          ))}
        </div>
        <div class={styles.popGraph}>
          <GraphCard pageId="" element={element} editing={false} />
        </div>
      </div>
    </Modal>
  );
}
