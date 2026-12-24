import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { devices, entityEntries, ensureRegistries } from '../lib/ha/registries';
import { usePlace, whereText } from '../lib/ha/areaOf';
import { displayName } from '../lib/names';
import { MdiIcon } from '../components/MdiIcon';
import { Modal } from '../components/Modal';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import hs from '../components/pageHeader.module.css';
import { ClimateControls } from './DeviceControls';
import { VacationForm, VacationList } from './VacationParts';
import { useVacations, vacationFact, type Vacation } from './vacationModel';
import {
  ACTION_ICON,
  ACTION_LABEL,
  actionOf,
  cap,
  currentOf,
  deg,
  dur,
  humidityOf,
  partsOf,
  totalsOf,
  type Action,
  type ActionSpan,
  type SensorSpot,
  type ThermostatParts,
} from './thermostatModel';
import { justHeld } from './setPoints';
import { useActionHistory } from './useActionHistory';
import { RunTime } from './RunTime';
import el from './elements.module.css';
import styles from './thermostat.module.css';

/**
 * The parts of one thermostat (the Thermostats widget, its popup): what it is
 * doing, the 24 h activity, the room sensors, and the popup itself. The popup
 * is THE thermostat popup: the widget, a climate device card and the header
 * pills (DevicePopup) all open this one, so a thermostat looks and works the
 * same wherever it is tapped.
 */

/** the thermostat's sensors and comfort setting, from HA's device registry */
export function useThermostatParts(id: string): ThermostatParts {
  useEffect(() => ensureRegistries(), []);
  // reading the registries + every related entity's state here subscribes the caller to them
  return partsOf(id, devices.value, entityEntries.value, (x) => useEntity(x).value);
}

/** ecobee comfort setting (Home / Away / Sleep) or the climate's own preset (Hold, Away) */
export function comfortText(entity: HassEntity, comfort: HassEntity | undefined): string | null {
  // set points just changed by hand: no longer Home / Sleep / Away
  if (comfort && justHeld(entity.entity_id)) return null;
  if (comfort && comfort.state && comfort.state !== 'unknown' && comfort.state !== 'unavailable')
    return cap(comfort.state);
  const p = entity.attributes.preset_mode;
  return typeof p === 'string' && p && p !== 'none' ? cap(p.replace(/_/g, ' ')) : null;
}

/** the action colour, for a popup's --tone (idle and off stay neutral) */
export function actionTone(action: Action): string | undefined {
  switch (action) {
    case 'heat':
      return 'var(--tone-heat)';
    case 'cool':
      return 'var(--tone-cool)';
    case 'fan':
      return 'var(--tone-fan, #3fb8a5)';
    case 'dry':
      return 'var(--tone-dry, #b58be0)';
    case 'unknown':
      return 'var(--red)';
    default:
      return undefined;
  }
}

export function ActionChip({ action }: { action: Action }) {
  return (
    <span class={styles.chip} data-action={action}>
      <MdiIcon names={[ACTION_ICON[action]]} class={styles.chipIcon} />
      {ACTION_LABEL[action]}
    </span>
  );
}

const STRIP_HOURS = 24;
const STRIP_ACTIONS: Action[] = ['heat', 'cool', 'fan', 'dry'];

/** time per action over the strip, longest-running actions only (≥ 1 min) */
export function totalsList(spans: ActionSpan[]): [Action, number][] {
  const totals = totalsOf(spans);
  return STRIP_ACTIONS.filter((a) => (totals[a] ?? 0) >= 60_000).map((a) => [a, totals[a] ?? 0]);
}

/** "Heating 6 h 10 min": the duration never breaks across lines */
const nb = (s: string) => s.replace(/ /g, ' ');

export function StripBar({ spans, big = false }: { spans: ActionSpan[]; big?: boolean }) {
  const end = Date.now();
  const start = end - STRIP_HOURS * 3_600_000;
  return (
    <span class={`${styles.bar}${big ? ` ${styles.barBig}` : ''}`} aria-hidden="true">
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
  );
}

/** the panel's 24 h line: coloured blocks, then "Last 24 h: Heating 6 h 10 min · …" */
export function ActivityStrip({ entity }: { entity: HassEntity }) {
  const spans = useActionHistory(entity, STRIP_HOURS);
  if (!spans.length) return null;
  const parts = totalsList(spans).map(([a, ms]) =>
    nb(`${ACTION_LABEL[a].replace(' only', '')} ${dur(ms)}`),
  );
  return (
    <span class={styles.strip}>
      <StripBar spans={spans} />
      <span class={styles.stripText}>
        {parts.length ? `Last 24 h: ${parts.join(' · ')}` : 'Last 24 h: no heating or cooling'}
      </span>
    </span>
  );
}

/** the popup's 24 h section, laid out like the device popup's (DevicePopup) */
function ActivityBlock({ entity }: { entity: HassEntity }) {
  const spans = useActionHistory(entity, STRIP_HOURS);
  if (!spans.length) return null;
  const list = totalsList(spans);
  return (
    <>
      <div>
        <div class={el.popStripHead}>
          <span>Last 24 hours</span>
          {list.length > 0 && (
            <span class={el.popKey}>
              {list.map(([a]) => (
                <span key={a}>
                  <i class={styles.keyDot} data-action={a} />
                  {ACTION_LABEL[a]}
                </span>
              ))}
            </span>
          )}
        </div>
        <StripBar spans={spans} big />
        <div class={el.popLegend}>
          <span>24 h ago</span>
          <span>12 h</span>
          <span>now</span>
        </div>
      </div>
      <dl class={el.popTiles}>
        {list.length ? (
          list.map(([a, ms]) => (
            <div key={a}>
              <dt>{ACTION_LABEL[a]}</dt>
              <dd>{dur(ms)}</dd>
            </div>
          ))
        ) : (
          <div>
            <dt>Last 24 hours</dt>
            <dd>No heating or cooling</dd>
          </div>
        )}
      </dl>
    </>
  );
}

export function SensorList({ parts }: { parts: ThermostatParts }) {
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

/** the countdown bar of a popup that closes by itself (useAutoClose) */
export function CloseTimer({ secs, round }: { secs: number; round: number }) {
  if (secs <= 0) return null;
  return (
    <div
      key={round}
      class={`${hs.wxTimer} ${hs.listTimer}`}
      style={{ animationDuration: `${secs}s` }}
      aria-hidden="true"
    />
  );
}

type Tab = 'control' | 'vacation' | 'history' | 'rooms';

/**
 * The thermostat popup, in the device popup's card style (DevicePopup): a
 * colour bar in the action's colour, name + room, the reading big with what
 * it is doing, then one tab at a time: the controls, the vacations, the
 * history or the room sensors.
 * Closes by itself like the pill lists (header.weatherClose).
 */
export function ThermostatPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  const parts = useThermostatParts(entityId);
  const comfort = parts.comfortSelect ? useEntity(parts.comfortSelect).value : undefined;
  const where = whereText(usePlace(entityId));
  const name = displayName(entity, entityId);
  const action = actionOf(entity);
  const tone = actionTone(action);
  const hum = entity ? humidityOf(entity) : null;
  const preset = entity ? comfortText(entity, comfort) : null;
  const planned = useVacations(entityId);
  // the vacation being added ('new') or changed: its form takes the popup over
  const [form, setForm] = useState<Vacation | 'new' | null>(null);
  const running = planned?.vacations.some((v) => v.running);
  const line = entity
    ? [
        entity.state === 'off' ? 'Off' : running ? vacationFact(planned?.vacations) : preset,
        hum !== null ? `${Math.round(hum)}% humidity` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Not found in Home Assistant';
  // one thing at a time: what you'd touch first, the rest a tap away
  const [tab, setTab] = useState<Tab>('control');
  const tabs: [Tab, string][] = [
    ['control', 'Control'],
    ...(planned ? [['vacation', 'Vacation'] as [Tab, string]] : []),
    ['history', 'History'],
    ...(parts.spots.length > 0 ? [['rooms', 'Rooms'] as [Tab, string]] : []),
  ];
  const shown = tabs.some(([t]) => t === tab) ? tab : 'control';
  // never closes by itself on a half-filled form
  const secs = form ? 0 : settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);

  if (form && planned && entity) {
    return (
      <Modal key="vacation" onClose={onClose} maxWidth={480} label={`${name}: vacation`}>
        <VacationForm
          entity={entity}
          planned={planned}
          vacation={form === 'new' ? null : form}
          onDone={() => setForm(null)}
          onClose={onClose}
        />
      </Modal>
    );
  }

  return (
    <Modal key="main" onClose={onClose} maxWidth={480} label={name}>
      <div class={el.pop} style={tone ? { '--tone': tone } : undefined}>
        <header class={el.popHead}>
          <div class={el.popTitle}>
            <h2>{name}</h2>
            {where && <span>{where}</span>}
          </div>
          <button class={el.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div class={el.popBody}>
          <div class={styles.face}>
            <strong>{entity ? deg(currentOf(entity)) : '–'}</strong>
            <span class={styles.faceText}>
              <ActionChip action={action} />
              <span>{line}</span>
            </span>
          </div>
          {entity && (
            <>
              <div class={styles.tabs} role="tablist" aria-label="Thermostat">
                {tabs.map(([t, label]) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={shown === t}
                    onClick={() => setTab(t)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div class={styles.tabBody} role="tabpanel">
                {shown === 'control' && (
                  <ClimateControls
                    entity={entity}
                    comfort={comfort}
                    clearHold={parts.clearHold}
                    hideCurrent
                  />
                )}
                {shown === 'vacation' && planned && (
                  <VacationList planned={planned} onOpen={setForm} />
                )}
                {shown === 'history' && (
                  <>
                    <ActivityBlock entity={entity} />
                    <RunTime entity={entity} />
                  </>
                )}
                {shown === 'rooms' && <SensorList parts={parts} />}
              </div>
            </>
          )}
        </div>
      </div>
      <CloseTimer secs={secs} round={round} />
    </Modal>
  );
}

/** ClimateControls with the thermostat's comfort setting, for the details
    popup (DeviceDetails), whose header already shows the room temperature */
export function ThermostatControls({ entity }: { entity: HassEntity }) {
  const parts = useThermostatParts(entity.entity_id);
  const comfort = parts.comfortSelect ? useEntity(parts.comfortSelect).value : undefined;
  return (
    <ClimateControls entity={entity} comfort={comfort} clearHold={parts.clearHold} hideCurrent />
  );
}
