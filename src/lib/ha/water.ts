import { useEntitiesByDomain } from './entities';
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
