import type { HassEntity } from './types';
import { settings, updateSettings } from './settings';
import { sharedNameOf } from './sharedPills';

/**
 * Entity names. Home Assistant's friendly name is the source; a profile can
 * give an entity a haview nickname (settings.entityNames), which then shows
 * on every card. Long-press a card to set or clear one.
 */

/** the name Home Assistant gives the entity */
export function haName(entity: HassEntity | undefined, entityId: string): string {
  const n = entity?.attributes.friendly_name;
  return typeof n === 'string' && n ? n : entityId;
}

/** the haview nickname, if this profile set one (else the shared pill name
    for an entity on the shared alert pills) */
export function nicknameOf(entityId: string): string | undefined {
  return settings.value.entityNames[entityId] ?? sharedNameOf(entityId);
}

/** what cards show: the nickname, else HA's name */
export function displayName(entity: HassEntity | undefined, entityId: string): string {
  return nicknameOf(entityId) ?? haName(entity, entityId);
}

/** set (or with an empty/HA-equal name, clear) an entity's nickname */
export function setNickname(entityId: string, name: string, ha: string): void {
  const next = { ...settings.peek().entityNames };
  const n = name.trim().slice(0, 60);
  if (!n || n === ha) delete next[entityId];
  else next[entityId] = n;
  updateSettings({ entityNames: next });
}
