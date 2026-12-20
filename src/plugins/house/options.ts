import { settings, updatePluginOptions } from '../../lib/settings';

/** per profile, so a wall screen can behave differently from a phone */
export interface HouseOptions {
  /** what a tap on a light does; holding always shows its details */
  tap: 'switch' | 'details';
  furniture: boolean;
}

export function houseOptions(): HouseOptions {
  const o = settings.value.plugins.house?.options ?? {};
  return { tap: o.tap === 'details' ? 'details' : 'switch', furniture: o.furniture !== false };
}

export const setHouseOptions = (patch: Partial<HouseOptions>) =>
  updatePluginOptions('house', patch as Record<string, unknown>);
