import type { PluginDef } from '../types';

export const envview: PluginDef = {
  id: 'envview',
  name: 'EnvView',
  hint: 'Adds a page with your servers, apps and network: what is online, what needs a look, uptime and updates. Needs your own EnvView server. The page only shows things; it changes nothing',
  icon: 'services',
  page: () => import('./EnvViewPage'),
  settings: () => import('./EnvViewSettings'),
};
