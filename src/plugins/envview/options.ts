import { settings, updatePluginOptions } from '../../lib/settings';

/** per profile, so a wall screen can behave differently from a phone */
export interface EnvViewOptions {
  /** what a tap on a service does; holding always shows its details.
      'open' also links to EnvView itself */
  tap: 'open' | 'details';
  /** an Open button in the details */
  openButton: boolean;
  size: 's' | 'm' | 'l';
  /** a line at the top with everything that needs a look */
  offlineFirst: boolean;
}

export function envviewOptions(): EnvViewOptions {
  const o = settings.value.plugins.envview?.options ?? {};
  return {
    tap: o.tap === 'open' ? 'open' : 'details',
    openButton: o.openButton !== false,
    size: o.size === 's' || o.size === 'l' ? o.size : 'm',
    offlineFirst: o.offlineFirst !== false,
  };
}

/** A full-screen browser (a kiosk) has no tabs and no back button: a site that
    opens there can't be closed. No links on such a screen, whatever the profile says. */
export const linksTrap = () => window.matchMedia('(display-mode: fullscreen)').matches;

export const setEnvviewOptions = (patch: Partial<EnvViewOptions>) =>
  updatePluginOptions('envview', patch as Record<string, unknown>);
