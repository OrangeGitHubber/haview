import { useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { MdiIcon } from '../components/MdiIcon';
import { useEntity } from '../lib/ha/entities';
import { usePlace, whereText } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { entityIcon, stateText } from './EntityCard';
import { GRAPH_WINDOWS } from './GraphCard';
import { RoomGraph } from './RoomGraph';
import { kindColor, reading, relativeTime } from './roomFace';
import opt from '../components/options.module.css';
import styles from './elements.module.css';
import face from './roomFace.module.css';

/** A sensor's full history graph, opened by tapping its card on a room page. */
export function GraphPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const [hours, setHours] = useState(24);
  const name = displayName(entity, entityId);
  const where = whereText(usePlace(entityId));
  if (!entity) return null;
  const now = reading(entity);
  const icon = entityIcon(entity);
  const changed = Date.parse(entity.last_changed ?? '');
  return (
    <Modal onClose={onClose} maxWidth={720} label={`${name} history`}>
      <div
        class={styles.pop}
        style={{ '--tone': kindColor(entity) ?? 'var(--accent)' } as Record<string, string>}
      >
        <header class={styles.popHead}>
          <div class={styles.popTitle}>
            <h2>{name}</h2>
            {where && <span>{where}</span>}
          </div>
          <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div class={styles.popBody}>
          <div class={face.now}>
            <span class={face.badge}>
              <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
            </span>
            <span class={face.nowValue}>
              {now ? now.value : stateText(entity)}
              {now?.unit && <span class={face.unit}> {now.unit}</span>}
            </span>
            {Number.isFinite(changed) && (
              <span class={face.nowSub}>
                Changed {relativeTime(changed).replace('Just', 'just')}
              </span>
            )}
          </div>
          <RoomGraph key={hours} entity={entity} hours={hours} />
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
        </div>
      </div>
    </Modal>
  );
}
