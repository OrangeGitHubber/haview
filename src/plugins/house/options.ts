import { startButtons, type StartButton } from '../../lib/startButtons';
import { settings, updatePluginOptions } from '../../lib/settings';

/** per profile, so a wall screen can behave differently from a phone */
export interface HouseOptions {
  /** what a tap on a light does; holding always shows its details */
  tap: 'switch' | 'details';
  furniture: boolean;
  /** the row of large buttons under the house */
  quick: boolean;
  /** scenes, scripts and automations with a button of their own in that row */
  extra: StartButton[];
}

export function houseOptions(): HouseOptions {
  const o = settings.value.plugins.house?.options ?? {};
  return {
    tap: o.tap === 'details' ? 'details' : 'switch',
    furniture: o.furniture !== false,
    quick: o.quick !== false,
    extra: startButtons(o.extra),
  };
}

export const setHouseOptions = (patch: Partial<HouseOptions>) =>
  updatePluginOptions('house', patch as Record<string, unknown>);
