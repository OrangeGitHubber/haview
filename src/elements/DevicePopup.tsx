import { useEffect, useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { fmtDateTime } from '../lib/datetime';
import EntityCard from './EntityCard';
import { ClimateControls, LightControls, MediaControls } from './EntityDetailsModal';
import { hasExtraControls } from './lightCaps';
import type { GridElement } from '../grid/types';
import { settings } from '../lib/settings';
import { DeviceDetails } from './DeviceDetails';
import styles from './elements.module.css';

/** "just now", "4 min ago", "2 h ago", else the date and time */
function ago(iso: string | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDateTime(new Date(t), { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/**
 * A device opened from the page header (alert pill, pill list) or the alert
 * ribbon: its own entity card, big, so it reads and works exactly like on
 * the pages (tap to lock/unlock, switch on/off; Wet/Dry, Open/Closed…),
 * then where it is, when it last changed, and the extra controls a light,
 * thermostat or player has.
 */
export function DevicePopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const [place, setPlace] = useState<EntityPlace | null>(null);
  // re-render each 30 s so "changed 4 min ago" stays true
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let alive = true;
    placesOf([entityId])
      .then((p) => alive && setPlace(p[entityId] ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [entityId]);

  const domain = entityId.split('.')[0];
  const element: GridElement = {
    id: `popup-${entityId}`,
    type: 'entity',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    // the big card stays a classic card, also with EnvView row cards on
    options: { entityId, fontScale: 140, layout: 'classic' },
  };
  // "Basement · Basement" when the room is named after its floor: say it once
  const where = [...new Set([place?.area, place?.floor].filter(Boolean))].join(' · ');
  const changed = ago(entity?.last_changed);

  if (settings.value.devicePopup === 'details')
    return (
      <Modal onClose={onClose} maxWidth={560} label={displayName(entity, entityId)}>
        <DeviceDetails entityId={entityId} entity={entity} place={place} onClose={onClose} />
      </Modal>
    );

  return (
    <Modal onClose={onClose} maxWidth={460} label={displayName(entity, entityId)}>
      <header class={styles.detailHeader}>
        <span>{displayName(entity, entityId)}</span>
        <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.detailBody}>
        <div class={styles.popCard}>
          <EntityCard pageId="" element={element} editing={false} />
        </div>
        {(where || changed) && (
          <p class={styles.popMeta}>
            {where && <span>{where}</span>}
            {changed && <span>Changed {changed}</span>}
          </p>
        )}
        {entity && domain === 'light' && hasExtraControls(entity) && (
          <LightControls entity={entity} />
        )}
        {entity && domain === 'climate' && <ClimateControls entity={entity} />}
        {entity && domain === 'media_player' && <MediaControls entity={entity} />}
      </div>
    </Modal>
  );
}
