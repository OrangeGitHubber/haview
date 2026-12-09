import type { HassEntity } from './types';

/**
 * Many lights in Home Assistant are switches: smart wall switches and plugs
 * with a lamp on them (switch.workshop_bench_light, switch.werner_s_desk_lamp_left).
 * A switch counts as a light when its name says so. Device settings next
 * to them ("… LED", "Status light", "Light sensor enabled") are left out by
 * the caller through HA's entity category, so no per-device marking is
 * needed. A switch shown as a light in HA ("Show as → Light") is a light.*
 * entity already.
 */
const LIGHT_WORDS = /\b(lights?|lamps?|lighting|chandelier|sconces?|pendants?|bulbs?)\b/i;

export function isLightSwitch(e: HassEntity): boolean {
  if (!e.entity_id.startsWith('switch.')) return false;
  const name = String(e.attributes.friendly_name ?? e.entity_id.replace(/_/g, ' '));
  return LIGHT_WORDS.test(name);
}

/** a light.* entity that is not a light group (groups count members twice) */
export function isLightEntity(e: HassEntity): boolean {
  return e.entity_id.startsWith('light.') && !Array.isArray(e.attributes.entity_id);
}

/** turn on/off/toggle for either kind (light.* or switch.*) */
export const LIGHT_SERVICE_DOMAIN = 'homeassistant';
