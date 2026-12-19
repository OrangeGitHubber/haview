import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { settings } from '../lib/settings';
import { callSvc } from '../lib/ha/service';
import type { EntityPlace } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { fmtTime } from '../lib/datetime';
import { MdiIcon } from '../components/MdiIcon';
import { HistoryStrip } from '../components/HistoryStrip';
import { stripFacts, stripKindOf, useStripHistory } from '../lib/ha/stripHistory';
import { entityIcon, stateText, stateTone } from './EntityCard';
import { LightControls, MediaControls } from './DeviceControls';
import { StripBar, ThermostatControls, totalsList } from './ThermostatPopup';
import { ACTION_LABEL } from './thermostatModel';
import { useActionHistory } from './useActionHistory';
import { VacuumDetailControls } from './VacuumPopup';
import { hasExtraControls } from './lightCaps';
import { reading, relativeTime } from './roomFace';
import styles from './deviceDetails.module.css';
import th from './thermostat.module.css';

function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

/** the one thing the main button does, or null (lights with their own controls, thermostats, players) */
export function mainAction(e: HassEntity): { label: string; run: () => void; confirm?: string } | null {
  const id = e.entity_id;
  const domain = id.split('.')[0];
  if (e.state === 'unavailable') return null;
  // a light with its own controls has its own on/off button there
  if (domain === 'light' && hasExtraControls(e)) return null;
  switch (domain) {
    case 'light':
    case 'switch':
    case 'input_boolean':
    case 'fan':
      return {
        label: e.state === 'on' ? 'Turn off' : 'Turn on',
        run: () => callSvc('homeassistant', 'toggle', undefined, { entity_id: id }),
      };
    case 'lock':
      return e.state === 'locked'
        ? {
            label: 'Unlock',
            confirm: 'Tap again to unlock',
            run: () => callSvc('lock', 'unlock', undefined, { entity_id: id }),
          }
        : { label: 'Lock', run: () => callSvc('lock', 'lock', undefined, { entity_id: id }) };
    case 'cover':
      return e.state === 'closed'
        ? {
            label: 'Open',
            confirm: 'Tap again to open',
            run: () => callSvc('cover', 'open_cover', undefined, { entity_id: id }),
          }
        : {
            label: 'Close',
            run: () => callSvc('cover', 'close_cover', undefined, { entity_id: id }),
          };
    case 'scene':
    case 'script':
      return { label: 'Run', run: () => callSvc(domain, 'turn_on', undefined, { entity_id: id }) };
    case 'button':
      return {
        label: 'Press',
        run: () => callSvc('button', 'press', undefined, { entity_id: id }),
      };
    default:
      return null;
  }
}

/**
 * EnvView's details dialog for one device (settings.devicePopup 'details'):
 * icon, name and a coloured status line; the main action and the extra
 * controls; the last 24 hours as half-hour blocks; then a few facts.
 */
export function DeviceDetails({
  entityId,
  entity,
  place,
  onClose,
}: {
  entityId: string;
  entity: HassEntity | undefined;
  place: EntityPlace | null;
  onClose: () => void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => setArmed(false), [entity?.state]);
  const strip = settings.value.historyStrip !== 'off';
  // a thermostat's strip shows what it was doing (heating, cooling, fan),
  // as in the card-style thermostat popup (shown whatever the History strip
  // setting, like there), not just "mode not off"
  const climate = entityId.startsWith('climate.');
  const hasStrip = !!entity && !climate && stripKindOf(entity) !== null;
  const changes = useStripHistory(strip && hasStrip ? entityId : null);
  const spans = useActionHistory(climate ? entity : undefined);
  const acts = totalsList(spans);

  const name = displayName(entity, entityId);
  if (!entity)
    return (
      <div class={styles.box}>
        <header class={styles.head}>
          <div class={styles.headText}>
            <h2 class={styles.name}>{name}</h2>
            <div class={styles.status}>Not found in Home Assistant</div>
          </div>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
      </div>
    );

  const domain = entityId.split('.')[0];
  const tone = stateTone(entity);
  const toneVar =
    tone && tone !== 'off' ? `var(--tone-${tone})` : tone === 'off' ? 'var(--text-dim)' : undefined;
  const icon = entityIcon(entity);
  const changed = Date.parse(entity.last_changed);
  const since = Number.isFinite(changed)
    ? Date.now() - changed < 20 * 3_600_000
      ? `since ${fmtTime(new Date(changed), { hour: 'numeric', minute: '2-digit' })}`
      : `since ${relativeTime(changed)}`
    : '';
  const big = reading(entity);
  let status = big ? `${big.value}${big.unit ? ` ${big.unit}` : ''}` : stateText(entity);
  const bri = entity.attributes.brightness;
  if (domain === 'light' && entity.state === 'on' && typeof bri === 'number')
    status += ` · ${Math.round((bri / 255) * 100)} %`;
  if (domain === 'media_player' && typeof entity.attributes.media_title === 'string')
    status += ` · ${entity.attributes.media_title}`;
  if (since && !big) status += ` · ${since}`;

  const act = mainAction(entity);
  const facts = strip && hasStrip ? stripFacts(changes, entity) : null;
  const def = stripKindOf(entity);
  const activeWord =
    def?.kind === 'open'
      ? domain === 'lock'
        ? 'Unlocked'
        : 'Open'
      : def?.kind === 'ok'
        ? 'Active'
        : 'On';
  const rows: [string, string][] = [];
  if (place?.area) rows.push(['Room', place.area]);
  if (place?.floor && place.floor !== place.area) rows.push(['Floor', place.floor]);
  if (Number.isFinite(changed)) rows.push(['Last change', relativeTime(changed)]);
  if (facts) {
    rows.push([`${activeWord} today`, facts.activeMs ? duration(facts.activeMs) : 'Not yet']);
    const verb =
      def?.kind === 'open'
        ? domain === 'lock'
          ? 'Unlocked'
          : 'Opened'
        : def?.kind === 'ok'
          ? 'Triggered'
          : 'Turned on';
    if (facts.times) rows.push([verb, `${facts.times}× today`]);
  }
  if (climate && spans.length) {
    if (acts.length) for (const [a, ms] of acts) rows.push([`${ACTION_LABEL[a]}, 24 h`, duration(ms)]);
    else rows.push(['Last 24 hours', 'No heating or cooling']);
  }
  if (big && domain !== 'sensor') rows.push(['Reading', `${big.value} ${big.unit}`.trim()]);

  return (
    <div class={styles.box}>
      <header class={styles.head}>
        <span class={styles.icon} style={toneVar ? { '--tone': toneVar } : undefined}>
          <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
        </span>
        <div class={styles.headText}>
          <h2 class={styles.name}>{name}</h2>
          <div class={styles.status} style={toneVar ? { color: toneVar } : undefined}>
            {status}
          </div>
        </div>
        <button class="hv-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>

      {act && (
        <div class={styles.actions}>
          <button
            class={`${styles.btn} ${styles.primary}`}
            onClick={() => {
              if (act.confirm && !armed) return setArmed(true);
              setArmed(false);
              act.run();
            }}
          >
            {armed && act.confirm ? act.confirm : act.label}
          </button>
        </div>
      )}
      {domain === 'light' && hasExtraControls(entity) && <LightControls entity={entity} />}
      {domain === 'climate' && <ThermostatControls entity={entity} />}
      {domain === 'media_player' && <MediaControls entity={entity} />}
      {domain === 'vacuum' && <VacuumDetailControls entityId={entityId} />}

      {strip && hasStrip && (
        <div>
          <div class={styles.label}>
            Last 24 hours
            <span class={styles.key}>
              <span>
                <i data-k={def?.kind} />
                {activeWord}
              </span>
              <span>
                <i />
                {def?.kind === 'open' ? (domain === 'lock' ? 'Locked' : 'Closed') : 'Off'}
              </span>
            </span>
          </div>
          <HistoryStrip entityId={entityId} big />
          <div class={styles.legend}>
            <span>24 h ago</span>
            <span>12 h</span>
            <span>now</span>
          </div>
        </div>
      )}

      {climate && spans.length > 0 && (
        <div>
          <div class={styles.label}>
            Last 24 hours
            {acts.length > 0 && (
              <span class={styles.key}>
                {acts.map(([a]) => (
                  <span key={a}>
                    <i class={th.keyDot} data-action={a} />
                    {ACTION_LABEL[a]}
                  </span>
                ))}
              </span>
            )}
          </div>
          <StripBar spans={spans} big />
          <div class={styles.legend}>
            <span>24 h ago</span>
            <span>12 h</span>
            <span>now</span>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <dl class={styles.facts}>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}

      <footer class={styles.foot}>
        <button class={styles.btn} onClick={onClose}>
          Close
        </button>
      </footer>
    </div>
  );
}
