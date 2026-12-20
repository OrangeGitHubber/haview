import type { PluginDef } from './types';
import { envview } from './envview';
import { house } from './house';

/** Every plugin this haview knows. Nothing of a plugin is loaded until it is
    turned on (Settings → Plugins) and its page or settings are opened. */
export const plugins: PluginDef[] = [envview, house];

const missing = () => import('./MissingPlugin');

/** AsyncView caches on the loader's identity, so always hand out the same one. */
export function pluginPageLoader(id: string | undefined) {
  return plugins.find((p) => p.id === id)?.page ?? missing;
}
