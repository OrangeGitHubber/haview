import { callService } from 'home-assistant-js-websocket';
import { getConnection } from './connection';
import { useEntitiesByDomain, useEntity } from './entities';
import { settings } from '../settings';
import type { HassEntity } from '../types';

/** a moisture sensor that reports rain (irrigation controllers), not a leak */
export function isRainSensor(e: HassEntity): boolean {
  const name = typeof e.attributes.friendly_name === 'string' ? e.attributes.friendly_name : '';
  return /(^|[^a-z])rain([^a-z]|$)/i.test(`${e.entity_id} ${name}`);
}

function isMoisture(e: HassEntity): boolean {
  return e.attributes.device_class === 'moisture';
}

/** every water (moisture) sensor in Home Assistant, plus any other binary
    sensor added to the water alarm by hand in Settings */
export function useWaterSensors(): HassEntity[] {
  const picked = settings.value.waterSensors;
  return useEntitiesByDomain('binary_sensor').value.filter(
    (e) => isMoisture(e) || picked[e.entity_id] === true,
  );
}

/** what Settings can suggest adding: every binary sensor, moisture sensors first */
export function useWaterCandidates(): HassEntity[] {
  const all = useEntitiesByDomain('binary_sensor').value;
  return [...all.filter(isMoisture), ...all.filter((e) => !isMoisture(e))];
}

/** whether the water alarm watches this sensor (settings override, else not rain) */
export function watchesWater(e: HassEntity): boolean {
  const o = settings.value.waterSensors[e.entity_id];
  return o ?? !isRainSensor(e);
}

/** the watched water sensors reading wet right now ([] while the alarm is off) */
export function useWetSensors(): string[] {
  const sensors = useWaterSensors();
  if (!settings.value.waterAlarm) return [];
  return sensors.filter((e) => e.state === 'on' && watchesWater(e)).map((e) => e.entity_id);
}

/** water was detected and nobody cleared it yet */
export interface WaterAlert {
  /** the helper that says so; Clear turns it off */
  entityId: string;
  /** Home Assistant's own sentence: where, and what the mains valve did ('' = none) */
  info: string;
  since: Date;
}

/**
 * The alert that stays until someone clears it. Home Assistant decides: it
 * turns settings.waterAlertEntity on when a leak sensor reports water and
 * writes the sentence in input_text.<same name>_info. null while it is off, or
 * when Home Assistant has no such helper (the wet sensors still show then).
 */
export function useWaterAlert(): WaterAlert | null {
  const id = settings.value.waterAlertEntity;
  const e = useEntity(id).value;
  const text = useEntity(`${id.replace(/^input_boolean\./, 'input_text.')}_info`).value?.state;
  if (!settings.value.waterAlarm || e?.state !== 'on') return null;
  return {
    entityId: id,
    info: text && text !== 'unknown' && text !== 'unavailable' ? text.trim() : '',
    since: new Date(e.last_changed),
  };
}

/** the water alarm has the screen: an alert nobody cleared yet, or a sensor
    that reads wet. The package alarm and camera pop-ups wait meanwhile */
export function useWaterAlarmOn(): boolean {
  const wet = useWetSensors().length > 0;
  return useWaterAlert() !== null || wet;
}

/** the watched sensors that give no reading now */
export function useSilentWaterSensors(): string[] {
  return useWaterSensors()
    .filter((e) => watchesWater(e) && e.state !== 'on' && e.state !== 'off')
    .map((e) => e.entity_id);
}

const CLEAR_TIMEOUT_MS = 8000;

/**
 * Clears the alert in Home Assistant, so on every screen at once. It only ever
 * turns off the input_boolean, never the water valve. Unlike callSvc it rejects
 * with a readable reason when that didn't work. Not sent while disconnected:
 * the library would keep it for after the reconnect, when there may be a new leak.
 */
export async function clearWaterAlert(entityId: string): Promise<void> {
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () => reject(new Error('Home Assistant did not answer.')),
      CLEAR_TIMEOUT_MS,
    );
  });
  const send = async () => {
    const conn = await getConnection();
    if (!conn.connected) throw new Error('No connection to Home Assistant.');
    try {
      await callService(conn, 'input_boolean', 'turn_off', undefined, { entity_id: entityId });
    } catch (e) {
      const why = (e as { message?: string })?.message;
      throw new Error(why ? `Home Assistant refused it: ${why}` : 'The connection was lost.');
    }
  };
  try {
    await Promise.race([send(), late]);
  } finally {
    window.clearTimeout(timer);
  }
}
