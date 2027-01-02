import { settings } from '../settings';
import { callSvc } from './service';
import { useEntity } from './entities';
import { useInternetAlarmOn } from './internet';
import { useWaterAlarmOn } from './water';

/**
 * The clothes dryer, from Home Assistant's package dryer (docs/dryer.md).
 *
 * HA decides, from the dryer's power use: `binary_sensor.dryer_running` is on
 * while a load runs (`started`, `last_heat`), and settings.dryerEntity
 * (input_boolean.dryer_done) is on from the end of a load until someone taps
 * Clear or the dryer starts again. HA's Alexa reminders follow the same helper.
 */
export const DRYER_RUNNING = 'binary_sensor.dryer_running';

export interface Dryer {
  state: 'running' | 'done';
  /** running: when the load started; done: when HA called it done */
  since: Date | null;
  /** running: the last time the heater was seen on */
  lastHeat: Date | null;
  /** done: how long the load ran, in minutes (0 = not known) */
  minutes: number;
}

const date = (v: unknown): Date | null => {
  const d = typeof v === 'string' && v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** null = idle and nothing to take out, or Home Assistant has no dryer package */
export function useDryer(): Dryer | null {
  const run = useEntity(DRYER_RUNNING).value;
  const done = useEntity(settings.value.dryerEntity).value;
  const a = run?.attributes ?? {};
  if (run?.state === 'on')
    return {
      state: 'running',
      since: date(a.started) ?? date(run.last_changed),
      lastHeat: date(a.last_heat),
      minutes: 0,
    };
  if (done?.state !== 'on') return null;
  const n = Number(a.minutes);
  return {
    state: 'done',
    since: date(done.last_changed),
    lastHeat: null,
    minutes: Number.isFinite(n) && n > 0 ? Math.round(n) : 0,
  };
}

/**
 * The heater is on, or in one of its normal short pauses (under a minute here).
 * False after longer without heat: a cool-down, or the dryer has stopped.
 */
export function isHeating(d: Dryer): boolean {
  return d.state === 'running' && d.lastHeat !== null && Date.now() - d.lastHeat.getTime() < 90_000;
}

/** Clear: off in Home Assistant, so on every screen, and the reminders stop */
export function clearDryer(): void {
  void callSvc('input_boolean', 'turn_off', undefined, {
    entity_id: settings.value.dryerEntity,
  });
}

/** the "Dryer is done" banner has the screen; water, internet and a package go first */
export function useDryerAlarmOn(): boolean {
  const s = settings.value;
  const e = useEntity(s.dryerEntity).value;
  const pack = useEntity(s.packageEntity).value;
  const water = useWaterAlarmOn();
  const internet = useInternetAlarmOn();
  return (
    s.dryerAlarm && e?.state === 'on' && !water && !internet && !(s.packageAlarm && pack?.state === 'on')
  );
}

/** 42 → "42 min", 75 → "1 h 15 min" */
export function fmtRun(min: number): string {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
