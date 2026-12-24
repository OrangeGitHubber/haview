import type { FunctionComponent } from 'preact';
import type { GridElement, TileSize } from './types';
import type { FitRange } from './useTextFit';

/**
 * Element types placeable on a grid page. Loaders MUST be module-level
 * constants (AsyncView caches on loader identity). Widget components take no
 * props and read settings signals directly; the entity card reads
 * element.options.entityId — hence FunctionComponent<any>.
 */

// <any>: heterogeneous element props, see above
type AnyComponent = FunctionComponent<any>;

export interface ElementProps {
  pageId: string;
  element: GridElement;
  editing: boolean;
}

export interface ElementDef {
  type: string;
  /** label in the Add dialog and unknown-type fallback */
  title: string;
  load: () => Promise<{ default: AnyComponent }>;
  /**
   * Optional per-instance options editor, shown via a gear badge in page
   * edit mode. Receives { pageId, element, onClose } and renders a Modal.
   */
  optionsLoader?: () => Promise<{ default: AnyComponent }>;
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
  /** tile sizes this type supports in the Tiles layout, smallest first */
  tiles: TileSize[];
  /** tile size when added to (or moved onto) a Tiles page */
  defaultTile: TileSize;
  /** any W×H footprint (drag the corner to any size, or Custom in the size
      picker): only for widgets that fit their content to whatever box they get */
  freeSize?: boolean;
  /** Tiles layout text fit (useTextFit): the range the tile's text may
      shrink/grow to fit; false = the widget sizes its own text. Default
      DEFAULT_FIT (shrink only). */
  fit?: FitRange | false;
}

export const elementDefs: Record<string, ElementDef> = {
  entity: {
    type: 'entity',
    title: 'Entity card',
    load: () => import('../elements/EntityCard'),
    optionsLoader: () => import('../elements/EntityOptionsEditor'),
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 2, h: 2 },
    tiles: ['s', 'm', 'l'],
    defaultTile: 's',
    freeSize: true,
    fit: { min: 0.8, max: 1 },
  },
  media: {
    type: 'media',
    title: 'Media player',
    load: () => import('../elements/MediaCard'),
    optionsLoader: () => import('../elements/MediaOptionsEditor'),
    defaultSize: { w: 8, h: 6 },
    minSize: { w: 2, h: 2 },
    tiles: ['m', 'l', 'xl'],
    defaultTile: 'm',
    freeSize: true,
  },
  camera: {
    type: 'camera',
    title: 'Cameras',
    load: () => import('../elements/CameraCard'),
    optionsLoader: () => import('../elements/CameraOptionsEditor'),
    defaultSize: { w: 10, h: 8 },
    minSize: { w: 3, h: 3 },
    tiles: ['m', 'l', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
    fit: false,
  },
  clock: {
    type: 'clock',
    title: 'Clock',
    load: () => import('../elements/ClockCard'),
    optionsLoader: () => import('../elements/ClockOptionsEditor'),
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 2, h: 2 },
    tiles: ['s', 'm', 'l', 'w'],
    defaultTile: 'm',
    freeSize: true,
  },
  weather: {
    type: 'weather',
    title: 'Weather',
    load: () => import('../views/main/weather/WeatherWidget'),
    optionsLoader: () => import('../elements/WeatherOptionsEditor'),
    defaultSize: { w: 12, h: 6 },
    minSize: { w: 8, h: 6 },
    tiles: ['m', 'l', 'w', 'xl'],
    defaultTile: 'xl',
    freeSize: true,
    fit: { min: 0.72, max: 1.25 },
  },
  alerts: {
    type: 'alerts',
    title: 'Alert ribbon',
    load: () => import('../elements/AlertRibbon'),
    optionsLoader: () => import('../elements/AlertRibbonOptionsEditor'),
    defaultSize: { w: 24, h: 4 },
    minSize: { w: 4, h: 2 },
    tiles: ['m', 'w', 'bar', 'xl', 'full'],
    defaultTile: 'w',
    freeSize: true,
  },
  graph: {
    type: 'graph',
    title: 'History graph',
    load: () => import('../elements/GraphCard'),
    optionsLoader: () => import('../elements/GraphOptionsEditor'),
    defaultSize: { w: 8, h: 6 },
    // low floor so the compact tile layout can be made small
    minSize: { w: 3, h: 2 },
    tiles: ['s', 'm', 'l', 'w', 'bar', 'xl'],
    defaultTile: 'm',
    freeSize: true,
  },
  presence: {
    type: 'presence',
    title: 'Family presence',
    load: () => import('../views/main/presence/PresenceWidget'),
    optionsLoader: () => import('../views/main/presence/PresenceOptionsEditor'),
    defaultSize: { w: 12, h: 6 },
    minSize: { w: 4, h: 4 },
    tiles: ['s', 'm', 'l', 'w', 'bar', 'xl', 'x8', 'full'],
    defaultTile: 'w',
    fit: false,
    freeSize: true,
  },
  calendar: {
    type: 'calendar',
    title: 'Calendar',
    load: () => import('../views/main/WeekCalendar').then((m) => ({ default: m.WeekCalendar })),
    optionsLoader: () => import('../views/main/CalendarOptionsEditor'),
    defaultSize: { w: 24, h: 8 },
    minSize: { w: 2, h: 4 },
    tiles: ['l', 'xl', 'full'],
    defaultTile: 'full',
    freeSize: true,
  },
  traffic: {
    type: 'traffic',
    title: 'Network traffic matrix',
    load: () => import('../elements/TrafficMatrix'),
    optionsLoader: () => import('../elements/TrafficMatrixOptionsEditor'),
    defaultSize: { w: 16, h: 10 },
    minSize: { w: 6, h: 4 },
    tiles: ['xl', 'full'],
    defaultTile: 'full',
    fit: false,
  },
  recentlyAdded: {
    type: 'recentlyAdded',
    title: 'Recently added (Plex)',
    load: () => import('../elements/RecentlyAdded'),
    optionsLoader: () => import('../elements/RecentlyAddedOptionsEditor'),
    defaultSize: { w: 16, h: 8 },
    minSize: { w: 6, h: 5 },
    tiles: ['l', 'w', 'bar', 'xl', 'full'],
    defaultTile: 'xl',
    freeSize: true,
    fit: false,
  },
  assignments: {
    type: 'assignments',
    title: 'School assignments (Infinite Campus)',
    load: () => import('../elements/Assignments'),
    optionsLoader: () => import('../elements/AssignmentsOptionsEditor'),
    defaultSize: { w: 16, h: 12 },
    minSize: { w: 6, h: 6 },
    tiles: ['l', 'xl', 'full'],
    defaultTile: 'full',
    freeSize: true,
    fit: { min: 0.72, max: 1.15 },
  },
  systemAlerts: {
    type: 'systemAlerts',
    title: 'System alerts (Slack, Discord, webhook)',
    load: () => import('../elements/SystemAlerts'),
    optionsLoader: () => import('../elements/SystemAlertsOptionsEditor'),
    defaultSize: { w: 10, h: 10 },
    minSize: { w: 4, h: 4 },
    tiles: ['m', 'l', 'w', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
    fit: { min: 0.72, max: 1.15 },
  },
  energy: {
    type: 'energy',
    title: 'Energy use',
    load: () => import('../elements/EnergyUse'),
    optionsLoader: () => import('../elements/EnergyUseOptionsEditor'),
    defaultSize: { w: 10, h: 8 },
    minSize: { w: 4, h: 4 },
    tiles: ['m', 'l', 'w', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
  },
  thermostat: {
    type: 'thermostat',
    title: 'Thermostats',
    load: () => import('../elements/Thermostat'),
    optionsLoader: () => import('../elements/ThermostatOptionsEditor'),
    defaultSize: { w: 8, h: 6 },
    minSize: { w: 3, h: 3 },
    tiles: ['m', 'l', 'w', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
    fit: { min: 0.72, max: 1.25 },
  },
  vacuums: {
    type: 'vacuums',
    title: 'Robot vacuums',
    load: () => import('../elements/Vacuums'),
    optionsLoader: () => import('../elements/VacuumsOptionsEditor'),
    defaultSize: { w: 8, h: 6 },
    minSize: { w: 3, h: 3 },
    tiles: ['m', 'l', 'w', 'xl', 'full'],
    defaultTile: 'xl',
    freeSize: true,
    fit: { min: 0.72, max: 1.25 },
  },
  server: {
    type: 'server',
    title: 'Server card',
    load: () => import('../elements/ServerCard'),
    optionsLoader: () => import('../elements/ServerCardOptionsEditor'),
    defaultSize: { w: 8, h: 8 },
    minSize: { w: 3, h: 3 },
    tiles: ['s', 'm', 'l', 'w', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
    fit: false,
  },
  news: {
    type: 'news',
    title: 'News ticker',
    load: () => import('../elements/NewsTicker'),
    optionsLoader: () => import('../elements/NewsTickerOptionsEditor'),
    defaultSize: { w: 24, h: 1 },
    minSize: { w: 6, h: 1 },
    tiles: ['m', 'w', 'line', 'bar', 'xl'],
    defaultTile: 'line',
    freeSize: true,
    fit: false,
  },
  timeline: {
    type: 'timeline',
    title: 'House timeline',
    load: () => import('../elements/Timeline'),
    optionsLoader: () => import('../elements/TimelineOptionsEditor'),
    defaultSize: { w: 8, h: 10 },
    minSize: { w: 3, h: 3 },
    tiles: ['m', 'l', 'w', 'xl', 'full'],
    defaultTile: 'l',
    freeSize: true,
    fit: false,
  },
  headsup: {
    type: 'headsup',
    title: 'Heads-up',
    load: () => import('../elements/HeadsUp'),
    optionsLoader: () => import('../elements/HeadsUpOptionsEditor'),
    defaultSize: { w: 8, h: 5 },
    minSize: { w: 3, h: 2 },
    tiles: ['s', 'm', 'l', 'w', 'xl', 'full'],
    defaultTile: 'm',
    freeSize: true,
    fit: false,
  },
  actions: {
    type: 'actions',
    title: 'Action buttons',
    load: () => import('../elements/ActionButtons'),
    optionsLoader: () => import('../elements/ActionButtonsOptionsEditor'),
    defaultSize: { w: 8, h: 5 },
    minSize: { w: 2, h: 2 },
    tiles: ['s', 'm', 'l', 'w', 'xl', 'full'],
    defaultTile: 'm',
    freeSize: true,
    fit: false,
  },
  popup: {
    type: 'popup',
    title: 'Collection',
    load: () => import('../elements/PopupCard'),
    optionsLoader: () => import('../elements/PopupOptionsEditor'),
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 2, h: 2 },
    tiles: ['s', 'm', 'l'],
    defaultTile: 's',
    freeSize: true,
  },
};
