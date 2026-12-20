import { signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { areas, entityEntries, ensureRegistries } from '../lib/ha/registries';
import { usePlace, whereText } from '../lib/ha/areaOf';
import { callSvc } from '../lib/ha/service';
import { helpOf } from '../lib/ha/vacuumHelp';
import { fmtDate, fmtTime, startOfDay } from '../lib/datetime';
import { displayName } from '../lib/names';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { MdiIcon } from '../components/MdiIcon';
import { Modal } from '../components/Modal';
import { stateText } from './EntityCard';
import { dur } from './thermostatModel';
import { CloseTimer } from './ThermostatPopup';
import {
  batteryOf,
  can,
  commandsFor,
  doingOf,
  DOING_ICON,
  DOING_LABEL,
  LOCATE,
  partsOf,
  problemOf,
  roomsOf,
  type Clean,
  type CommandInfo,
  type Day,
  type Doing,
  type Rooms,
  type VacuumParts,
} from './vacuumModel';
import { useCleanHistory, type CleanHistory } from './useCleanHistory';
import el from './elements.module.css';
import styles from './vacuum.module.css';

/**
 * The parts of one robot vacuum (the Robot vacuums widget, its popup): the
 * battery ring, what it is doing, its buttons, the week of cleans, and the
 * popup itself. The popup is THE vacuum popup: the widget, a vacuum's device
 * card and the header pills (DevicePopup) all open this one.
 */

export interface VacuumView {
  entity: HassEntity | undefined;
  parts: VacuumParts;
  doing: Doing;
  battery: number | null;
  charging: boolean;
  problem: string | null;
  needs: string[];
}

/** everything a vacuum's face shows, live */
export function useVacuum(id: string): VacuumView {
  useEffect(() => ensureRegistries(), []);
  const entity = useEntity(id).value;
  const help = helpOf(entity);
  // reading the registry + every related entity's state here subscribes the caller to them
  const read = (x: string) => useEntity(x).value;
  const parts = partsOf(id, entityEntries.value, read);
  const charging = parts.charging ? read(parts.charging)?.state === 'on' : false;
  return {
    entity,
    parts,
    charging,
    doing: doingOf(entity, charging, help),
    battery: entity ? batteryOf(entity, parts.battery ? read(parts.battery) : undefined) : null,
    problem: entity ? problemOf(entity, help) : null,
    needs: parts.needs.filter((n) => read(n.id)?.state === 'on').map((n) => n.label),
  };
}

/** the state's colour, for --tone (docked and stopped stay neutral) */
export function doingTone(d: Doing): string | undefined {
  switch (d) {
    case 'cleaning':
      return 'var(--accent)';
    case 'returning':
    case 'charging':
      return 'var(--green)';
    case 'paused':
      return 'var(--yellow)';
    case 'error':
    case 'offline':
      return 'var(--red)';
    default:
      return undefined;
  }
}

/* ---------- commands ---------- */

interface Pending {
  info: CommandInfo;
  at: number;
}

/** the command each vacuum was last given and hasn't confirmed yet: shared, so
    a tap in the popup also shows on the card */
const pendings = signal<Record<string, Pending | undefined>>({});
/** a robot may first have to fill its tank or undock */
const PENDING_MS = 60_000;
const LOCATE_MS = 4_000;

function setPending(id: string, p: Pending | undefined): void {
  pendings.value = { ...pendings.value, [id]: p };
}

function usePending(id: string, doing: Doing): Pending | undefined {
  const p = pendings.value[id];
  useEffect(() => {
    if (!p) return;
    if (p.info.done.includes(doing)) return setPending(id, undefined);
    const left = p.at + (p.info.cmd === 'locate' ? LOCATE_MS : PENDING_MS) - Date.now();
    const t = setTimeout(() => setPending(id, undefined), Math.max(0, left));
    return () => clearTimeout(t);
  }, [id, p, doing]);
  return p;
}

export function CommandButtons({
  entity,
  doing,
  disabled = false,
  big = false,
}: {
  entity: HassEntity;
  doing: Doing;
  disabled?: boolean;
  /** the popup's row: bigger, with Find it */
  big?: boolean;
}) {
  const id = entity.entity_id;
  const pending = usePending(id, doing);
  const list = commandsFor(entity, doing);
  if (big && doing !== 'offline' && can(entity, 'locate')) list.push(LOCATE);
  // the tapped button stays in place until the vacuum says it listened
  if (pending && !list.some((c) => c.cmd === pending.info.cmd) && !pending.info.done.includes(doing))
    list.unshift(pending.info);
  if (!list.length) return null;
  return (
    <span class={`${styles.buttons}${big ? ` ${styles.buttonsBig}` : ''}`}>
      {list.map((c) => {
        const busy = pending?.info.cmd === c.cmd;
        return (
          <button
            key={c.cmd}
            type="button"
            class={styles.cmd}
            data-cmd={c.cmd}
            data-busy={busy ? '' : undefined}
            disabled={disabled || busy}
            title={c.label}
            onClick={() => {
              setPending(id, { info: c, at: Date.now() });
              void callSvc('vacuum', c.service, undefined, { entity_id: id });
            }}
          >
            <MdiIcon names={c.icon} class={styles.cmdIcon} />
            <span class={styles.cmdText}>{busy ? c.busy : c.label}</span>
          </button>
        );
      })}
    </span>
  );
}

/* ---------- face ---------- */

const R = 42;
const ROUND = 2 * Math.PI * R;

/** the robot inside a ring that is as full as its battery */
export function BatteryRing({
  battery,
  doing,
  charging,
}: {
  battery: number | null;
  doing: Doing;
  charging: boolean;
}) {
  const level = battery === null ? undefined : battery <= 15 ? 'low' : battery <= 35 ? 'mid' : 'ok';
  return (
    <span
      class={styles.ring}
      data-doing={doing}
      role="img"
      aria-label={battery === null ? 'Battery unknown' : `Battery ${battery}%`}
    >
      <svg viewBox="0 0 100 100" class={styles.ringSvg}>
        <circle cx="50" cy="50" r={R} class={styles.ringTrack} />
        {battery !== null && battery > 0 && (
          <circle
            cx="50"
            cy="50"
            r={R}
            class={styles.ringFill}
            data-level={level}
            stroke-dasharray={`${(battery / 100) * ROUND} ${ROUND}`}
          />
        )}
      </svg>
      <MdiIcon
        names={
          doing === 'error'
            ? ['mdi:robot-vacuum-alert', 'mdi:robot-vacuum']
            : doing === 'offline'
              ? ['mdi:robot-vacuum-off', 'mdi:robot-vacuum']
              : ['mdi:robot-vacuum']
        }
        class={styles.ringIcon}
      />
      {battery !== null && (
        <span class={styles.pct} data-level={level}>
          {charging && battery < 100 && (
            <MdiIcon names={['mdi:lightning-bolt', 'mdi:flash']} class={styles.pctBolt} />
          )}
          {battery}%
        </span>
      )}
    </span>
  );
}

export function DoingChip({ doing }: { doing: Doing }) {
  return (
    <span class={styles.chip} data-doing={doing}>
      <MdiIcon names={DOING_ICON[doing]} class={styles.chipIcon} />
      {DOING_LABEL[doing]}
    </span>
  );
}

/** "today 2:10 PM", "yesterday 9 AM", "Monday 2:10 PM", "Dec 2" */
function dayTime(t: number): [string, string] {
  const d = new Date(t);
  const time = ` ${fmtTime(d, { hour: 'numeric', minute: '2-digit' })}`;
  const days = Math.round((startOfDay().getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (days <= 0) return ['today', time];
  if (days === 1) return ['yesterday', time];
  if (days < 7) return [fmtDate(d, { weekday: 'long' }), time];
  return [fmtDate(d, { month: 'short', day: 'numeric' }), ''];
}

/** the line, and the part of it that small panels leave out */
export type StatusLine = [line: string, more: string];

function lastCleanText(history: CleanHistory, reported: HassEntity | undefined): StatusLine {
  const c: Clean | undefined = history.cleans[history.cleans.length - 1];
  const t = c ? c.start : Date.parse(reported?.state ?? '');
  if (Number.isFinite(t) && t > 0) {
    const [day, time] = dayTime(t);
    return [`Last clean ${day}`, c ? `${time}, ${dur(c.ms)}` : time];
  }
  if (!history.loaded) return ['', ''];
  // new in HA, or it was offline: the week says nothing about before that
  return [history.whole ? 'No cleans in the last 7 days' : 'No cleans seen yet', ''];
}

/** one line under the state: how long it has been at it, what's wrong, or the last clean */
export function useStatusLine(view: VacuumView, history: CleanHistory): StatusLine {
  // "for 23 min" stays true
  const [, tick] = useState(0);
  const moving = view.doing === 'cleaning' || view.doing === 'paused';
  useEffect(() => {
    if (!moving) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [moving]);
  const reported = view.parts.lastClean ? useEntity(view.parts.lastClean).value : undefined;

  if (view.problem) return [view.problem, ''];
  switch (view.doing) {
    case 'offline':
      return ['Not reachable right now', ''];
    case 'error':
      return ['It stopped and needs a hand', ''];
    case 'cleaning':
    case 'paused': {
      const c = history.cleans[history.cleans.length - 1];
      const since = Date.parse(view.entity?.last_changed ?? '');
      // a clean only counts after a minute: until then the last one in the week is an older clean
      const ms =
        c && view.doing === 'cleaning' && !(c.end <= since)
          ? c.ms
          : Number.isFinite(since)
            ? Date.now() - since
            : null;
      if (ms === null) return ['', ''];
      return [
        `${view.doing === 'cleaning' ? 'Cleaning for' : 'Paused for'} ${ms < 60_000 ? 'less than a minute' : dur(ms)}`,
        '',
      ];
    }
    case 'returning':
      return ['On its way to the dock', ''];
    default:
      return lastCleanText(history, reported);
  }
}

export function NeedChips({ needs }: { needs: string[] }) {
  if (!needs.length) return null;
  return (
    <span class={styles.needs}>
      {needs.map((n) => (
        <span key={n} class={styles.need}>
          <MdiIcon
            names={[/water|tank/i.test(n) ? 'mdi:water-alert' : 'mdi:delete-empty', 'mdi:alert']}
            class={styles.needIcon}
          />
          {n}
        </span>
      ))}
    </span>
  );
}

/** a bar per day: how long it cleaned that day, today last */
export function WeekBars({ days, big = false }: { days: Day[]; big?: boolean }) {
  // half an hour fills half the height: a short clean never looks like a big one
  const top = Math.max(60 * 60_000, ...days.map((d) => d.ms));
  return (
    <span class={`${styles.week}${big ? ` ${styles.weekBig}` : ''}`} aria-hidden={!big}>
      {days.map((d, i) => (
        <span
          key={d.at}
          class={styles.day}
          data-today={i === days.length - 1 ? '' : undefined}
          title={`${fmtDate(new Date(d.at), { weekday: 'long' })}: ${d.ms ? dur(d.ms) : 'no clean'}`}
        >
          {big && <span class={styles.dayMin}>{d.ms ? dur(d.ms) : ''}</span>}
          <span class={styles.dayTrack}>
            {d.ms > 0 && (
              <span class={styles.dayBar} style={{ height: `${Math.max(12, (d.ms / top) * 100)}%` }} />
            )}
          </span>
          <span class={styles.dayName}>
            {fmtDate(new Date(d.at), { weekday: big ? 'short' : 'narrow' })}
          </span>
        </span>
      ))}
    </span>
  );
}

/* ---------- popup ---------- */

function RoomPicker({ entity, rooms }: { entity: HassEntity; rooms: Rooms }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 5000);
    return () => clearTimeout(t);
  }, [sent]);
  const toggle = (id: string) =>
    setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const go = () => {
    const target = { entity_id: entity.entity_id };
    if (rooms.how === 'area')
      void callSvc('vacuum', 'clean_area', { cleaning_area_id: picked }, target);
    else void callSvc('sharkiq', 'clean_room', { rooms: picked }, target);
    setPicked([]);
    setSent(true);
  };
  return (
    <>
      <span class={el.ccLabel}>Rooms</span>
      <div class={el.modeRow} role="group" aria-label="Rooms to clean">
        {rooms.list.map((r) => (
          <button
            key={r.id}
            type="button"
            class={`${el.modeBtn}${picked.includes(r.id) ? ` ${el.modeActive}` : ''} ${styles.plain}`}
            aria-pressed={picked.includes(r.id)}
            onClick={() => toggle(r.id)}
          >
            {r.name}
          </button>
        ))}
        {(picked.length > 0 || sent) && (
          <button
            type="button"
            class={el.resumeBtn}
            data-done={sent && !picked.length ? '' : undefined}
            disabled={!picked.length}
            onClick={go}
          >
            {picked.length
              ? `Clean ${picked.length === 1 ? 'this room' : `these ${picked.length} rooms`}`
              : '✓ Sent'}
          </button>
        )}
      </div>
    </>
  );
}

/** the buttons, suction and rooms (the vacuum popup and the details popup) */
export function VacuumControls({ view }: { view: VacuumView }) {
  const { entity, parts, doing } = view;
  if (!entity || doing === 'offline') return null;
  const speeds = can(entity, 'fanSpeed')
    ? (Array.isArray(entity.attributes.fan_speed_list)
        ? entity.attributes.fan_speed_list
        : []
      ).filter((s: unknown): s is string => typeof s === 'string')
    : [];
  const rooms = roomsOf(entity, parts, areas.value);
  return (
    <>
      <CommandButtons entity={entity} doing={doing} big />
      {(speeds.length > 0 || rooms) && (
        <div class={el.climate}>
          {speeds.length > 0 && (
            <>
              <span class={el.ccLabel}>Suction</span>
              <div class={el.modeRow} role="group" aria-label="Suction">
                {speeds.map((s) => {
                  const on =
                    s.toLowerCase() === String(entity.attributes.fan_speed ?? '').toLowerCase();
                  return (
                    <button
                      key={s}
                      type="button"
                      class={`${el.modeBtn}${on ? ` ${el.modeActive}` : ''}`}
                      aria-pressed={on}
                      onClick={() =>
                        callSvc(
                          'vacuum',
                          'set_fan_speed',
                          { fan_speed: s },
                          { entity_id: entity.entity_id },
                        )
                      }
                    >
                      {s.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {rooms && <RoomPicker entity={entity} rooms={rooms} />}
        </div>
      )}
    </>
  );
}

/** VacuumControls for the details popup (DeviceDetails) */
export function VacuumDetailControls({ entityId }: { entityId: string }) {
  const view = useVacuum(entityId);
  return (
    <>
      <NeedChips needs={view.needs} />
      <VacuumControls view={view} />
    </>
  );
}

/** "1774 Missions" under "Cleans in total": the label already says what it counts */
const COUNT_UNIT = /^(missions?|cycles?|cleans?)$/i;

function StatTile({ id, label }: { id: string; label: string }) {
  const e = useEntity(id).value;
  if (!e || e.state === 'unavailable' || e.state === 'unknown') return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{COUNT_UNIT.test(String(e.attributes.unit_of_measurement ?? '')) ? e.state : stateText(e)}</dd>
    </div>
  );
}

/** the last 7 days: a bar per day, then the totals */
export function WeekBlock({ history }: { history: CleanHistory }) {
  if (!history.loaded) return null;
  const n = history.cleans.length;
  const ms = history.days.reduce((t, d) => t + d.ms, 0);
  return (
    <div>
      <div class={el.popStripHead}>
        <span>Last 7 days</span>
        <span>{n ? `${n} ${n === 1 ? 'clean' : 'cleans'} · ${dur(ms)}` : 'No cleans'}</span>
      </div>
      <WeekBars days={history.days} big />
    </div>
  );
}

export function VacuumPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const view = useVacuum(entityId);
  const history = useCleanHistory(view.entity);
  const line = useStatusLine(view, history).join('');
  const where = whereText(usePlace(entityId));
  const name = displayName(view.entity, entityId);
  const tone = doingTone(view.doing);
  const mop = view.parts.mopPlate ? useEntity(view.parts.mopPlate).value : undefined;
  // closes by itself like the thermostat popup and the pill lists
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);

  return (
    <Modal onClose={onClose} maxWidth={480} label={name}>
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
          <div class={`${el.popHero} ${styles.hero}`}>
            <BatteryRing battery={view.battery} doing={view.doing} charging={view.charging} />
            <span class={el.popState}>
              <strong>{view.entity ? DOING_LABEL[view.doing] : 'Not found'}</strong>
              {line && <span>{line}</span>}
              {mop?.state === 'on' && <span>Mop plate on: Start mops the floor</span>}
            </span>
          </div>
          <NeedChips needs={view.needs} />
          <VacuumControls view={view} />
          <WeekBlock history={history} />
          {view.parts.stats.length > 0 && (
            <dl
              class={el.popTiles}
              // four to a row, or three when four would leave one or two over
              style={
                view.parts.stats.length % 4
                  ? { gridTemplateColumns: 'repeat(auto-fit, minmax(8.25rem, 1fr))' }
                  : undefined
              }
            >
              {view.parts.stats.map((s) => (
                <StatTile key={s.id} id={s.id} label={s.label} />
              ))}
            </dl>
          )}
        </div>
      </div>
      <CloseTimer secs={secs} round={round} />
    </Modal>
  );
}
