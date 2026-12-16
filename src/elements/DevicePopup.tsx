import { useEffect, useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { fmtTime } from '../lib/datetime';
import { MdiIcon } from '../components/MdiIcon';
import { HistoryStrip } from '../components/HistoryStrip';
import { stripFacts, stripKindOf, useStripHistory } from '../lib/ha/stripHistory';
import { entityIcon, stateText, stateTone } from './EntityCard';
import { relativeTime } from './roomFace';
import EntityCard from './EntityCard';
import { ClimateControls, LightControls, MediaControls } from './EntityDetailsModal';
import { hasExtraControls } from './lightCaps';
import type { GridElement } from '../grid/types';
import { settings } from '../lib/settings';
import { DeviceDetails } from './DeviceDetails';
import styles from './elements.module.css';

/** "2 h 5 min", "40 min", "3 days" */
function span(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return 'under a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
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
  // re-render each 30 s so "Open for 4 min" stays true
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
  const strip = settings.value.historyStrip !== 'off' && !!entity && stripKindOf(entity) !== null;
  const changes = useStripHistory(strip ? entityId : null);

  if (settings.value.devicePopup === 'details')
    return (
      <Modal onClose={onClose} maxWidth={560} label={displayName(entity, entityId)}>
        <DeviceDetails entityId={entityId} entity={entity} place={place} onClose={onClose} />
      </Modal>
    );

  const name = displayName(entity, entityId);
  const tone = entity ? stateTone(entity) : null;
  const toneVar =
    tone && tone !== 'off' ? `var(--tone-${tone})` : tone === 'off' ? 'var(--text-dim)' : undefined;
  const icon = entity ? entityIcon(entity) : null;
  const word = entity ? stateText(entity) : '';
  const t = entity ? Date.parse(entity.last_changed) : NaN;
  const has = Number.isFinite(t);
  const facts = strip ? stripFacts(changes, entity) : null;
  const def = entity ? stripKindOf(entity) : null;
  const activeWord =
    def?.kind === 'open' ? (domain === 'lock' ? 'Unlocked' : 'Open') : def?.kind === 'ok' ? 'Active' : 'On';
  const offWord = def?.kind === 'open' ? (domain === 'lock' ? 'Locked' : 'Closed') : 'Off';
  const tiles: [string, string][] = [];
  if (has) {
    const recent = Date.now() - t < 20 * 3_600_000;
    tiles.push([
      'Since',
      recent ? fmtTime(new Date(t), { hour: 'numeric', minute: '2-digit' }) : relativeTime(t),
    ]);
    tiles.push([`${word} for`, span(Date.now() - t)]);
  }
  if (facts?.times) tiles.push([`${def?.kind === 'open' ? 'Opened' : 'Changed'} today`, `${facts.times}×`]);

  return (
    <Modal onClose={onClose} maxWidth={460} label={name}>
      <div class={styles.pop} style={toneVar ? { '--tone': toneVar } : undefined}>
        <header class={styles.popHead}>
          {icon && (
            <span class={styles.popIcon}>
              <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
            </span>
          )}
          <div class={styles.popTitle}>
            <h2>{name}</h2>
            {where && <span>{where}</span>}
          </div>
          <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div class={styles.popBody}>
          <div class={styles.popCard}>
            <EntityCard pageId="" element={element} editing={false} />
          </div>
          {tiles.length > 0 && (
            <dl class={styles.popTiles}>
              {tiles.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {strip && (
            <div class={styles.popStrip}>
              <div class={styles.popStripHead}>
                <span>Last 24 hours</span>
                <span class={styles.popKey}>
                  <span>
                    <i data-k={def?.kind} />
                    {activeWord}
                  </span>
                  <span>
                    <i />
                    {offWord}
                  </span>
                </span>
              </div>
              <HistoryStrip entityId={entityId} big />
              <div class={styles.popLegend}>
                <span>24 h ago</span>
                <span>12 h</span>
                <span>now</span>
              </div>
            </div>
          )}
          {entity && domain === 'light' && hasExtraControls(entity) && (
            <LightControls entity={entity} />
          )}
          {entity && domain === 'climate' && <ClimateControls entity={entity} />}
          {entity && domain === 'media_player' && <MediaControls entity={entity} />}
        </div>
      </div>
    </Modal>
  );
}
