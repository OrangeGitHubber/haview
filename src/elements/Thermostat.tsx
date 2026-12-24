import { useState } from 'preact/hooks';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity, useEntitiesByDomain } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { MdiIcon } from '../components/MdiIcon';
import { TitleIcon } from './TitleIcon';
import { stateTone } from './EntityCard';
import { ACTION_LABEL, actionOf, currentOf, deg, humidityOf, modeLabel, targetText } from './thermostatModel';
import {
  ActionChip,
  ActivityStrip,
  comfortText,
  SensorList,
  ThermostatPopup,
  useThermostatParts,
} from './ThermostatPopup';
import { withPicked } from './setPoints';
import { useVacations, vacationFact } from './vacationModel';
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

  const picked = Array.isArray(o.entityIds) ? o.entityIds.filter((x) => typeof x === 'string') : [];
  const ids = picked.length ? picked : all.map((e) => e.entity_id);
  const many = ids.length > 1;
  const title = o.title?.trim() || 'Thermostats';
  // one thermostat: the card is coloured like its device card (State colours)
  const single = ids.length === 1 ? useEntity(ids[0]).value : undefined;
  const tone = single ? stateTone(single) : null;

  return (
    <div
      class={`${el.card} ${styles.card}`}
      data-tile={tile ?? undefined}
      data-tone={tone ?? undefined}
      style={tone ? { '--tone': `var(--tone-${tone})` } : undefined}
    >
      {(many || o.title?.trim()) && (
        <div class={el.graphHead}>
          <span class={el.titleRow}>
            <TitleIcon name="thermometer" />
            <span class={`${el.name} card-title`} data-fit-ignore>
              {title}
            </span>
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
              nameIsTitle={!many}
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
  nameIsTitle,
  showSensors,
  showHistory,
}: {
  id: string;
  editing: boolean;
  showName: boolean;
  /** one thermostat: its name is the card's title (hidden with titles, title colour).
      Several: each name says which one it is, so it always shows */
  nameIsTitle: boolean;
  showSensors: boolean;
  showHistory: boolean;
}) {
  const entity = useEntity(id).value;
  const [open, setOpen] = useState(false);
  const parts = useThermostatParts(id);
  const comfort = parts.comfortSelect ? useEntity(parts.comfortSelect).value : undefined;
  const outdoor = parts.outdoorTemp ? useEntity(parts.outdoorTemp).value : undefined;
  const vacation = vacationFact(useVacations(id)?.vacations);

  if (!entity) {
    return (
      <div class={styles.panel} data-action="unknown">
        <span class={`${styles.name}${nameIsTitle ? ' card-title' : ''}`}>{id}</span>
        <p class={styles.note}>Not found in Home Assistant.</p>
      </div>
    );
  }

  const action = actionOf(entity);
  const name = displayName(entity, id);
  const now = currentOf(entity);
  const hum = humidityOf(entity);
  const target = targetText(withPicked(entity));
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
          {showName && (
            <span class={`${styles.name}${nameIsTitle ? ' card-title' : ''}`}>{name}</span>
          )}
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
              {vacation && <span class={`${styles.fact} ${styles.vacFact}`}>{vacation}</span>}
              {outside !== null && <span class={styles.fact}>Outside {deg(outside)}</span>}
            </span>
          </span>
        </span>
        {showHistory && <ActivityStrip entity={entity} />}
        {showSensors && parts.spots.length > 0 && <SensorList parts={parts} />}
      </button>
      {open && <ThermostatPopup entityId={id} onClose={() => setOpen(false)} />}
    </>
  );
}
