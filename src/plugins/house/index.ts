import type { PluginDef } from '../types';

export const house: PluginDef = {
  id: 'house',
  name: 'House',
  hint: 'Adds a page with a 3D model of your home: which lights are on, which doors are open. Needs a scan of your home on the haview server',
  icon: 'home',
  page: () => import('./HousePage'),
  settings: () => import('./HouseSettings'),
};
