import { settings, updatePluginOptions } from '../../lib/settings';

/** a script or scene with a button in the quick actions row */
export interface ExtraButton {
  id: string;
  /** what the button says; '' = the name it has everywhere */
  name: string;
}

/** per profile, so a wall screen can behave differently from a phone */
export interface HouseOptions {
  /** what a tap on a light does; holding always shows its details */
  tap: 'switch' | 'details';
  furniture: boolean;
  /** the row of large buttons under the house */
  quick: boolean;
  /** scripts and scenes with a button of their own in that row */
  extra: ExtraButton[];
}

export function houseOptions(): HouseOptions {
  const o = settings.value.plugins.house?.options ?? {};
  return {
    tap: o.tap === 'details' ? 'details' : 'switch',
    furniture: o.furniture !== false,
    quick: o.quick !== false,
    extra: Array.isArray(o.extra)
      ? o.extra.flatMap((x): ExtraButton[] => {
          // a bare id is a button without a name of its own
          const b = typeof x === 'string' ? { id: x } : ((x ?? {}) as Partial<ExtraButton>);
          return typeof b.id === 'string' && /^(script|scene)\./.test(b.id)
            ? [{ id: b.id, name: typeof b.name === 'string' ? b.name : '' }]
            : [];
        })
      : [],
  };
}

export const setHouseOptions = (patch: Partial<HouseOptions>) =>
  updatePluginOptions('house', patch as Record<string, unknown>);
