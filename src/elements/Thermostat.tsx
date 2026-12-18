import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity, useEntitiesByDomain } from '../lib/ha/entities';
import { devices, entityEntries, ensureRegistries } from '../lib/ha/registries';
import { displayName } from '../lib/names';
import { MdiIcon } from '../components/MdiIcon';
import { Modal } from '../components/Modal';
import { ClimateControls } from './EntityDetailsModal';
import { TitleIcon } from './TitleIcon';
import {
  ACTION_ICON,
  ACTION_LABEL,
  actionOf,
  cap,
  currentOf,
  deg,
  dur,
  humidityOf,
  modeLabel,
  partsOf,
  targetText,
  totalsOf,
  type Action,
  type ActionSpan,
  type SensorSpot,
  type ThermostatParts,
} from './thermostatModel';
import { useActionHistory } from './useActionHistory';
import el from './elements.module.css';
import styles from './thermostat.module.css';

/**
 * Thermostat widget: one panel per thermostat (any HA climate entity) with
 * what it is doing right now — heating, cooling, fan only, idle — the room
 * temperature, the set point(s), humidity, the ecobee comfort setting, a
 * 24 h activity strip, and the remote sensors (temperature + occupied) when
 * the thermostat has any. Tap a panel for the controls.
 */
export interface ThermostatOptions {
  title?: string;
  /** climate entities to show, in this order; empty/missing = every thermostat */
  entityIds?: string[];
  /** the remote sensor list (default on) */
  showSensors?: boolean;
  /** the 24 h heating/cooling/fan strip (default on) */
  showHistory?: boolean;
}

export default function Thermostat({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as ThermostatOptions;
  const tile = useTile();
  const all = useEntitiesByDomain('climate').value;
  useEffect(() => ensureRegistries(), []);

  const picked = Array.isArray(o.entityIds) ? o.entityIds.filter((x) => typeof x === 'string') : [];
  const ids = picked.length ? picked : all.map((e) => e.entity_id);
  const many = ids.length > 1;
  const title = o.title?.trim() || 'Thermostats';

  return (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      {(many || o.title?.trim()) && (
        <div class={el.graphHead}>
          <span class={el.titleRow}>
            <TitleIcon name="thermometer" />
            <span class={`${el.name} card-title`}>{title}</span>
          </span>
        </div>
      )}
      {ids.length === 0 ? (
        <p class={styles.note}>No thermostats in Home Assistant yet.</p>
      ) : (
        <div class={styles.grid} data-count={Math.min(ids.length, 4)}>
          {ids.map((id) => (
            <Panel
              key={id}
              id={id}
              editing={editing}
              showName={many || !o.title?.trim()}
              showSensors={o.showSensors !== false}
              showHistory={o.showHistory !== false}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Panel({
  id,
  editing,
  showName,
  showSensors,
  showHistory,
}: {
  id: string;
  editing: boolean;
  showName: boolean;
  showSensors: boolean;
  showHistory: boolean;
}) {
  const entity = useEntity(id).value;
  const [open, setOpen] = useState(false);
  // reading the registries + every related entity's state here subscribes the panel to them
  const parts = partsOf(id, devices.value, entityEntries.value, (x) => useEntity(x).value);
  const comfort = parts.comfortSelect ? useEntity(parts.comfortSelect).value : undefined;
  const outdoor = parts.outdoorTemp ? useEntity(parts.outdoorTemp).value : undefined;

  if (!entity) {
    return (
      <div class={styles.panel} data-action="unknown">
        <span class={`${styles.name} card-title`}>{id}</span>
        <p class={styles.note}>Not found in Home Assistant.</p>
      </div>
    );
  }

  const action = actionOf(entity);
  const name = displayName(entity, id);
  const now = currentOf(entity);
  const hum = humidityOf(entity);
  const target = targetText(entity);
  const preset = comfortText(entity, comfort);
  const outside = outdoor && Number.isFinite(Number(outdoor.state)) ? Number(outdoor.state) : null;

  return (
    <>
      <button
        type="button"
        class={styles.panel}
        data-action={action}
        disabled={editing}
        onClick={() => setOpen(true)}
        aria-label={`${name}: ${ACTION_LABEL[action]}`}
      >
        <span class={styles.top}>
          {showName && <span class={`${styles.name} card-title`}>{name}</span>}
          <ActionChip action={action} />
        </span>
        <span class={styles.main}>
          <span class={styles.now}>{deg(now)}</span>
          <span class={styles.side}>
            <span class={styles.set}>
              {modeLabel(entity.state)}
              {target && <strong> {target}</strong>}
            </span>
            <span class={styles.facts}>
              {hum !== null && (
                <span class={styles.fact}>
                  <MdiIcon names={['mdi:water-percent']} class={styles.factIcon} />
                  {Math.round(hum)}%
                </span>
              )}
              {preset && <span class={styles.fact}>{preset}</span>}
              {outside !== null && <span class={styles.fact}>Outside {deg(outside)}</span>}
            </span>
          </span>
        </span>
        {showHistory && <ActivityStrip entity={entity} />}
        {showSensors && parts.spots.length > 0 && <SensorList parts={parts} />}
      </button>
      {open && <ThermostatPopup entity={entity} parts={parts} onClose={() => setOpen(false)} />}
    </>
  );
}

/** ecobee comfort setting (Home / Away / Sleep) or the climate's own preset (Hold, Away) */
function comfortText(entity: HassEntity, comfort: HassEntity | undefined): string | null {
  if (comfort && comfort.state && comfort.state !== 'unknown' && comfort.state !== 'unavailable')
    return cap(comfort.state);
  const p = entity.attributes.preset_mode;
  return typeof p === 'string' && p && p !== 'none' ? cap(p.replace(/_/g, ' ')) : null;
}

function ActionChip({ action }: { action: Action }) {
  return (
    <span class={styles.chip} data-action={action}>
      <MdiIcon names={[ACTION_ICON[action]]} class={styles.chipIcon} />
      {ACTION_LABEL[action]}
    </span>
  );
}

const STRIP_HOURS = 24;

function ActivityStrip({ entity, big = false }: { entity: HassEntity; big?: boolean }) {
  const spans = useActionHistory(entity, STRIP_HOURS);
  if (!spans.length) return null;
  const end = Date.now();
  const start = end - STRIP_HOURS * 3_600_000;
  const totals = totalsOf(spans);
  const parts = (['heat', 'cool', 'fan', 'dry'] as Action[])
    .filter((a) => (totals[a] ?? 0) >= 60_000)
    .map((a) => `${ACTION_LABEL[a].replace(' only', '')} ${dur(totals[a] ?? 0)}`);
  return (
    <span class={`${styles.strip}${big ? ` ${styles.stripBig}` : ''}`}>
      <span class={styles.bar} aria-hidden="true">
        {spans.map((s: ActionSpan, i) =>
          s.action === 'idle' || s.action === 'off' || s.action === 'unknown' ? null : (
            <span
              key={i}
              class={styles.seg}
              data-action={s.action}
              style={{
                left: `${((s.start - start) / (end - start)) * 100}%`,
                width: `${Math.max(((s.end - s.start) / (end - start)) * 100, 0.4)}%`,
              }}
            />
          ),
        )}
      </span>
      <span class={styles.stripText}>
        {parts.length ? `Last 24 h: ${parts.join(' · ')}` : 'Last 24 h: no heating or cooling'}
      </span>
    </span>
  );
}

function SensorList({ parts }: { parts: ThermostatParts }) {
  return (
    <span class={styles.sensors}>
      {parts.spots.map((s) => (
        <SpotRow key={s.deviceId} spot={s} />
      ))}
    </span>
  );
}

function SpotRow({ spot }: { spot: SensorSpot }) {
  const temp = spot.temp ? useEntity(spot.temp).value : undefined;
  const occ = spot.occupancy ? useEntity(spot.occupancy).value : undefined;
  const motion = spot.motion ? useEntity(spot.motion).value : undefined;
  const battery = spot.battery ? useEntity(spot.battery).value : undefined;
  const t = temp && Number.isFinite(Number(temp.state)) ? Number(temp.state) : null;
  const here = occ?.state === 'on' || motion?.state === 'on';
  const known = (occ && occ.state !== 'unavailable') || (motion && motion.state !== 'unavailable');
  const lowBattery = battery && Number(battery.state) <= 20;
  return (
    <span class={styles.spot} data-own={spot.own ? '' : undefined}>
      <span
        class={styles.occ}
        data-on={here ? '' : undefined}
        title={known ? (here ? 'Someone there' : 'Nobody there') : 'No occupancy sensor'}
        aria-label={here ? 'occupied' : 'empty'}
      />
      <span class={styles.spotName}>{spot.name}</span>
      {lowBattery && <MdiIcon names={['mdi:battery-alert']} class={styles.lowBatt} />}
      <span class={styles.spotTemp}>{deg(t)}</span>
    </span>
  );
}

/* ---------- popup ---------- */

function ThermostatPopup({
  entity,
  parts,
  onClose,
}: {
  entity: HassEntity;
  parts: ThermostatParts;
  onClose: () => void;
}) {
  const action = actionOf(entity);
  const comfort = parts.comfortSelect ? useEntity(parts.comfortSelect).value : undefined;
  return (
    <Modal onClose={onClose} maxWidth={520} label={displayName(entity, entity.entity_id)}>
      <div class={styles.pop} data-action={action}>
        <button class="hv-close hv-close-corner" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <h2 class={styles.popTitle}>{displayName(entity, entity.entity_id)}</h2>
        <div class={styles.popHead}>
          <span class={styles.popNow}>{deg(currentOf(entity))}</span>
          <ActionChip action={action} />
        </div>
        <ClimateControls entity={entity} comfort={comfort} hideCurrent />
        <ActivityStrip entity={entity} big />
        {parts.spots.length > 0 && (
          <div class={styles.popSensors}>
            <h3 class={styles.popSub}>Sensors</h3>
            <SensorList parts={parts} />
          </div>
        )}
      </div>
    </Modal>
  );
}
