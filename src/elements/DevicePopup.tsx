import { useEffect, useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { usePlace, whereText } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { fmtTime } from '../lib/datetime';
import { MdiIcon } from '../components/MdiIcon';
import { HistoryStrip } from '../components/HistoryStrip';
import { stripFacts, stripKindOf, useStripHistory } from '../lib/ha/stripHistory';
import { entityIcon, stateText, stateTone } from './EntityCard';
import { reading, relativeTime } from './roomFace';
import { LightControls, MediaControls } from './DeviceControls';
import { hasExtraControls } from './lightCaps';
import { settings } from '../lib/settings';
import { DeviceDetails, mainAction } from './DeviceDetails';
import { useAutoClose } from '../lib/useAutoClose';
import { CloseTimer, ThermostatPopup } from './ThermostatPopup';
import { VacuumPopup } from './VacuumPopup';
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
  // a thermostat gets the thermostat popup (the same one the Thermostats
  // widget opens), in this card style; the details style keeps its own
  if (entityId.startsWith('climate.') && settings.value.devicePopup !== 'details')
    return <ThermostatPopup entityId={entityId} onClose={onClose} />;
  // the same for a robot vacuum: the popup the Robot vacuums widget opens
  if (entityId.startsWith('vacuum.') && settings.value.devicePopup !== 'details')
    return <VacuumPopup entityId={entityId} onClose={onClose} />;
  return <DeviceCardPopup entityId={entityId} onClose={onClose} />;
}

function DeviceCardPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const place = usePlace(entityId);
  // re-render each 30 s so "Open for 4 min" stays true
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  const domain = entityId.split('.')[0];
  const where = whereText(place);
  const strip = settings.value.historyStrip !== 'off' && !!entity && stripKindOf(entity) !== null;
  const changes = useStripHistory(strip ? entityId : null);
  // a lock or cover asks "tap again" before it unlocks/opens
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => setArmed(false), [entity?.state]);
  // a thermostat or vacuum in the details style closes by itself like its own popup
  const secs =
    domain === 'climate' || domain === 'vacuum' ? settings.value.header.weatherClose : 0;
  const round = useAutoClose(secs, onClose);

  if (settings.value.devicePopup === 'details')
    return (
      <Modal onClose={onClose} maxWidth={560} label={displayName(entity, entityId)}>
        <DeviceDetails entityId={entityId} entity={entity} place={place} onClose={onClose} />
        <CloseTimer secs={secs} round={round} />
      </Modal>
    );

  const name = displayName(entity, entityId);
  const tone = entity ? stateTone(entity) : null;
  const toneVar =
    tone && tone !== 'off' ? `var(--tone-${tone})` : tone === 'off' ? 'var(--text-dim)' : undefined;
  const icon = entity ? entityIcon(entity) : null;
  const big = entity ? reading(entity) : null;
  const word = entity ? stateText(entity) : 'Not found';
  const bri = entity?.attributes.brightness;
  const level =
    domain === 'light' && entity?.state === 'on' && typeof bri === 'number'
      ? `${Math.round((bri / 255) * 100)} %`
      : '';
  const act = entity ? mainAction(entity) : null;
  const t = entity ? Date.parse(entity.last_changed) : NaN;
  const has = Number.isFinite(t);
  const facts = strip ? stripFacts(changes, entity) : null;
  const def = entity ? stripKindOf(entity) : null;
  const activeWord =
    def?.kind === 'open' ? (domain === 'lock' ? 'Unlocked' : 'Open') : def?.kind === 'ok' ? 'Active' : 'On';
  const offWord = def?.kind === 'open' ? (domain === 'lock' ? 'Locked' : 'Closed') : 'Off';
  const tiles: [string, string][] = [];
  const since = has
    ? Date.now() - t < 20 * 3_600_000
      ? `since ${fmtTime(new Date(t), { hour: 'numeric', minute: '2-digit' })}`
      : `since ${relativeTime(t)}`
    : '';
  if (facts?.activeMs) tiles.push([`${activeWord} today`, span(facts.activeMs)]);
  if (facts?.times) tiles.push([`${def?.kind === 'open' ? 'Opened' : 'Changed'} today`, `${facts.times}×`]);

  return (
    <Modal onClose={onClose} maxWidth={460} label={name}>
      <div class={styles.pop} style={toneVar ? { '--tone': toneVar } : undefined}>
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
          <button
            type="button"
            class={styles.popHero}
            data-tone={tone ?? undefined}
            data-act={act ? '' : undefined}
            disabled={!act}
            onClick={() => {
              if (!act) return;
              if (act.confirm && !armed) return setArmed(true);
              setArmed(false);
              act.run();
            }}
          >
            {icon && (
              <span class={styles.popIcon}>
                <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
              </span>
            )}
            <span class={styles.popState}>
              <strong>{big ? `${big.value}${big.unit ? ` ${big.unit}` : ''}` : word}</strong>
              {(level || has) && (
                <span>
                  {[level, has && !big ? `for ${span(Date.now() - t)}` : '', since]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </span>
            {act && (
              <span class={styles.popAct} data-armed={armed && act.confirm ? '' : undefined}>
                {armed && act.confirm ? act.confirm : act.label}
              </span>
            )}
          </button>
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
          {entity && domain === 'media_player' && <MediaControls entity={entity} />}
        </div>
      </div>
    </Modal>
  );
}
