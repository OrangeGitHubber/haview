import { settings, updatePluginOptions } from '../../lib/settings';

/** per profile, so a wall screen can behave differently from a phone */
export interface EnvViewOptions {
  /** what a tap on a service does; holding always shows its details */
  tap: 'open' | 'details';
  size: 's' | 'm' | 'l';
  /** a line at the top with everything that is offline */
  offlineFirst: boolean;
}

export function envviewOptions(): EnvViewOptions {
  const o = settings.value.plugins.envview?.options ?? {};
  return {
    tap: o.tap === 'details' ? 'details' : 'open',
    size: o.size === 's' || o.size === 'l' ? o.size : 'm',
    offlineFirst: o.offlineFirst !== false,
  };
}

export const setEnvviewOptions = (patch: Partial<EnvViewOptions>) =>
  updatePluginOptions('envview', patch as Record<string, unknown>);
