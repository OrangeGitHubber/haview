import type { PluginDef } from '../types';

export const envview: PluginDef = {
  id: 'envview',
  name: 'EnvView',
  hint: 'A page with your servers, apps and devices in their groups, with what is online. Comes from your EnvView server',
  icon: 'services',
  page: () => import('./EnvViewPage'),
  settings: () => import('./EnvViewSettings'),
};
