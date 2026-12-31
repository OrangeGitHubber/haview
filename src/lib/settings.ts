import { storageKey } from './base';
import { effect, signal } from '@preact/signals';
import { applyTheme, applyColorMode } from './themes';
import { askPin, isLocked } from './pin';
import {
  isLookId,
  isMediaUrl,
  normalizeLookPhotos,
  type LookId,
  type LookPhoto,
  type LookPhotos,
  normalizeWeatherLook,
  weatherLook as weatherLookSignal,
  type WeatherLookSettings,
} from './looks';
import type { GridElement, GridRect, TileSize } from '../grid/types';
import { GRID_COLS } from '../grid/types';
import { findFreeSlot } from '../grid/layout';

const TILE_KEYS: TileSize[] = ['s', 'm', 'l', 'w', 'line', 'bar', 'xl', 'x8', 'full'];
import {
  listProfiles,
  loadProfile,
  saveProfile,
  deleteProfile,
  currentProfileName,
  setCurrentProfileName,
} from './profiles';

export interface DoorCamOptions {
  on: boolean;
  /** the chosen UniFi Protect person sensors (binary_sensor.*_person_detected);
      each one's camera is found by name (src/components/DoorCam.tsx cameraFor) */
  triggers: string[];
  /** seconds a camera stays open after it no longer sees a person */
  holdSec: number;
}

export const DOOR_CAM_DEFAULT: DoorCamOptions = {
  on: false,
  triggers: ['binary_sensor.doorbell_pro_person_detected'],
  holdSec: 30,
};

export const DOOR_CAM_HOLD_CHOICES = [10, 30, 60, 120, 300];

const PERSON_SENSOR = /^binary_sensor\.[a-z0-9_]+_person_detected$/;

function normalizeDoorCam(raw: unknown): DoorCamOptions {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
  // earlier shapes: {trigger, camera, holdSec} (27d8fe1), {cams: [...]} (ca673a4)
  const old = Array.isArray(r.cams) ? r.cams.map(obj) : 'trigger' in r ? [r] : null;
  const list = Array.isArray(r.triggers)
    ? r.triggers
    : old
      ? old.map((c) => c.trigger)
      : DOOR_CAM_DEFAULT.triggers;
  const hold = typeof r.holdSec === 'number' ? r.holdSec : old?.[0]?.holdSec;
  return {
    on: r.on === true,
    triggers: [
      ...new Set(list.filter((t): t is string => typeof t === 'string' && PERSON_SENSOR.test(t))),
    ],
    holdSec:
      typeof hold === 'number' && Number.isFinite(hold)
        ? Math.min(Math.max(Math.round(hold), 5), 600)
        : DOOR_CAM_DEFAULT.holdSec,
  };
}


/**
 * All dashboard configuration in one versioned, exportable object.
 * Stored per device (localStorage) so the Docker image stays generic;
 * Export/Import in Settings copies a setup between devices/households.
 * The HA URL + token are deliberately NOT part of this (see config.ts).
 */

export interface PageDef {
  /** hash route: #/<id>; never 'settings' (reserved) */
  id: string;
  title: string;
  /** icon NAME from src/lib/icons.ts */
  icon: string;
  /** 'floor' = a tab built live from a Home Assistant floor (see
      src/lib/ha/floors.ts); it keeps no elements of its own */
  /** 'plugin' = a page drawn by a plugin (src/plugins); it keeps no
      elements either and exists while the plugin is on */
  kind: 'grid' | 'floor' | 'plugin';
  /** plugin id, for kind 'plugin' */
  pluginId?: string;
  /** which of the plugin's connections the page shows (Settings → Connections);
      none = the first one. Part of the page id: plugin-<pluginId>.<conn> */
  pluginConn?: string;
  /** HA floor_id, for kind 'floor' */
  floorId?: string;
  /** the HA floor name last synced into `title`, so a rename in HA follows
      through unless the tab was renamed here */
  floorName?: string;
  /** per-page card-title default (element option > this > system setting) */
  showTitles?: boolean;
  /** scale rows to fill the viewport height (fit to any screen, no scroll) */
  fitHeight?: boolean;
  /** 'tiles' = fixed-size tiles flowing in element order (src/grid/tiles.ts);
      unset = the hand-placed 24-column Free layout */
  layout?: 'tiles';
  /** ignored for kind 'cameras' */
  elements: GridElement[];
  /** optional frosted background image URL ('/' paths resolve against the HA URL) */
  background?: string;
  /** frosted-glass strength 0–100 (blur amount); default 50 */
  backgroundGlass?: number;
  /** true = reachable by id (e.g. a Popup element's target) but not listed in
      the nav sidebar — used for "room" pages meant to be opened from a
      floor page's popup tile rather than navigated to directly */
  hidden?: boolean;
}

/** Per-floor display options for HA floor tabs, keyed by floor_id. Kept
    apart from the pages so turning floor tabs off and on loses nothing. */
export interface FloorOptions {
  /** areas not shown as panels (still listed at the bottom) */
  hiddenAreas?: string[];
  /** area display order; areas not listed follow in HA's order */
  areaOrder?: string[];
  /** entity ids never shown as cards on the floor page */
  hiddenEntities?: string[];
  /** entity ids always shown, first, even past the card limit or type filter */
  pinnedEntities?: string[];
  /** entity domains shown as cards (default CARD_DOMAINS) */
  domains?: string[];
  /** cards per area panel before "+N more"; 0 = all (default 6) */
  maxCards?: number;
  /** summary chips (lights on, temperature, motion…) in area headers */
  chips?: boolean;
  /** 'rooms' (default): a photo card per area that opens the room's page;
      'panels': the older panel per area with its cards inline */
  style?: 'rooms' | 'panels' | 'groups';
  /** room card photos per area id (uploaded, see lookPhotos.ts) */
  areaPhotos?: Record<string, LookPhoto>;
  /** seconds a room keeps showing motion after its sensors clear (default 60) */
  motionHold?: number;
}

/** One plugin in this profile (src/plugins): on or off, and its options.
    Options are checked by the plugin itself when it reads them. */
export interface PluginState {
  on: boolean;
  options: Record<string, unknown>;
}

/** One "show while…" rule (same shape as the alert ribbon's AlertItem). */
export interface HeaderAlert {
  id: string;
  entityId: string;
  op: 'on' | 'off' | 'gt' | 'lt' | 'eq' | 'ne';
  value?: string;
}

export interface HeaderWeather {
  /** '' = the profile's weather entity */
  entityId: string;
  forecastDays: number;
  /** text size, percent */
  fontScale: number;
  /** the popup's sky plays the weather animation (rain, snow, sun, moon) */
  liveSky: boolean;
  /** the next hours as a temperature curve with rain chances, else a plain row */
  hourlyCurve: boolean;
}

export interface LightGroup {
  id: string;
  /** HA label id */
  label: string;
  /** pill text, e.g. "Kids lights" */
  name: string;
}

export interface HeaderOptions {
  /** built-in pills: lights on, locks, open doors/windows */
  lights: boolean;
  locks: boolean;
  open: boolean;
  /** garage doors open (device class garage_door / garage): their own pill,
      left out of the doors pill */
  garage: boolean;
  /** one pill per person watching Plex (from HA's Plex "watching" sensor) */
  plex: boolean;
  /** low batteries (Battery Notes); clearing hides it on that screen until
      the battery-check automation runs again */
  battery: boolean;
  /** prepaid Usenet block running low (HA sensor.usenet_gb_left); stays until
      a new block is added (pill button or HA's script.usenet_new_block) */
  usenet: boolean;
  /** "new batteries?" questions (HA sensor.battery_replaced_questions):
      Yes presses the device's Battery Notes "Battery replaced" button */
  batteryNew: boolean;
  /** a robot vacuum is stuck or needs a hand; goes away once it is moving
      again or on its dock, clearing hides it on that screen until then */
  vacuums: boolean;
  /** a robot vacuum's bin is full; goes away once it was emptied, clearing
      hides it on that screen until then */
  vacuumBin: boolean;
  /** the clothes dryer (HA package dryer): how long the load has been running,
      then "Dryer is done" until it was cleared */
  dryer: boolean;
  /** packages on the way (HA sensor.packages_on_the_way, from shipping emails);
      off until switched on, it needs its own setup */
  packages: boolean;
  /** bell pill while a System alert (Slack, Discord, webhook) is unread on
      this profile; tap to read and mark read */
  systemAlerts: boolean;
  /** per light: true = count it in "lights on", false = never; unset = count
      real lights, not device settings (status LEDs, backlights) */
  lightCount: Record<string, boolean>;
  /** HA label id that makes a switch a light ('' = none); default 'lights' */
  lightLabel: string;
  /** extra light groups by HA label, each with its own pill ("2 kids lights on") */
  lightGroups: LightGroup[];
  /** pills shown only while their rule holds (replaces the alert ribbon).
      This profile's own list; only used when sharedAlerts is off */
  alerts: HeaderAlert[];
  /** use the alert-pill rules every profile shares (lib/sharedPills) */
  sharedAlerts: boolean;
  /** weather popup on tapping the clock/weather; unset = copy the first
      weather card's settings */
  weather?: HeaderWeather;
  /** "Freeze Thu 30°" under the clock while the next days get that cold */
  freeze: boolean;
  /** popup closes by itself after this many seconds (0 = stays open) */
  weatherClose: number;
  /** clock, date and weather text follow the profile's accent colour */
  clockFollowAccent: boolean;
  /** their own colour when clockFollowAccent is off (kept while it's on) */
  clockColor: string;
  /** the big page title under the greeting: shown, hidden on the main page
      only, or hidden everywhere */
  pageTitle: 'show' | 'hideMain' | 'hide';
  /** clock, date and weather: stacked (time over date + weather), one row
      (date, weather, then a bigger time at the right edge) or side (the
      biggest time with date and weather in a small block beside it) */
  clockLayout: 'stacked' | 'row' | 'side';
  /** alert pills as pills beside the house pills, or EnvView's attention
      bar under the header ("2 need a look", with buttons that act) */
  alertStyle: 'pills' | 'bar';
}

export const DEFAULT_HEADER: HeaderOptions = {
  lights: true,
  locks: true,
  open: true,
  garage: true,
  plex: true,
  battery: true,
  usenet: true,
  batteryNew: true,
  vacuums: true,
  vacuumBin: true,
  dryer: true,
  packages: false,
  systemAlerts: true,
  lightCount: {},
  lightLabel: 'lights',
  lightGroups: [],
  alerts: [],
  sharedAlerts: true,
  freeze: true,
  weatherClose: 30,
  clockFollowAccent: true,
  clockColor: '#ffffff',
  pageTitle: 'show',
  clockLayout: 'stacked',
  alertStyle: 'pills',
};

const ALERT_OPS = new Set(['on', 'off', 'gt', 'lt', 'eq', 'ne']);

/** clean up a stored list of alert-pill rules */
export function normalizeAlerts(raw: unknown): HeaderAlert[] {
  return Array.isArray(raw)
    ? raw.flatMap((a): HeaderAlert[] => {
        const x = (a ?? {}) as Record<string, unknown>;
        if (typeof x.id !== 'string' || typeof x.entityId !== 'string') return [];
        const op = ALERT_OPS.has(String(x.op)) ? (x.op as HeaderAlert['op']) : 'on';
        const out: HeaderAlert = { id: x.id, entityId: x.entityId, op };
        if (typeof x.value === 'string') out.value = x.value;
        return [out];
      })
    : [];
}

function normalizeHeader(raw: unknown): HeaderOptions {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const alerts = normalizeAlerts(r.alerts);
  const w =
    r.weather && typeof r.weather === 'object' ? (r.weather as Record<string, unknown>) : null;
  const num = (v: unknown, lo: number, hi: number, d: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), lo), hi) : d;
  return {
    lights: r.lights !== false,
    locks: r.locks !== false,
    open: r.open !== false,
    garage: r.garage !== false,
    plex: r.plex !== false,
    battery: r.battery !== false,
    usenet: r.usenet !== false,
    batteryNew: r.batteryNew !== false,
    vacuums: r.vacuums !== false,
    vacuumBin: r.vacuumBin !== false,
    dryer: r.dryer !== false,
    packages: r.packages === true,
    systemAlerts: r.systemAlerts !== false,
    lightCount: Object.fromEntries(
      Object.entries(
        r.lightCount && typeof r.lightCount === 'object' ? (r.lightCount as object) : {},
      ).filter(([k, v]) => /^(light|switch)\.[a-z0-9_]+$/.test(k) && typeof v === 'boolean'),
    ),
    lightLabel: typeof r.lightLabel === 'string' ? r.lightLabel : DEFAULT_HEADER.lightLabel,
    lightGroups: Array.isArray(r.lightGroups)
      ? r.lightGroups.flatMap((g): LightGroup[] => {
          const x = (g ?? {}) as Record<string, unknown>;
          return typeof x.id === 'string' && typeof x.label === 'string'
            ? [{ id: x.id, label: x.label, name: typeof x.name === 'string' ? x.name : '' }]
            : [];
        })
      : [],
    alerts,
    sharedAlerts: r.sharedAlerts !== false,
    ...(w
      ? {
          weather: {
            entityId: typeof w.entityId === 'string' ? w.entityId : '',
            forecastDays: num(w.forecastDays, 1, 7, 5),
            fontScale: num(w.fontScale, 50, 200, 100),
            liveSky: w.liveSky !== false,
            hourlyCurve: w.hourlyCurve !== false,
          },
        }
      : {}),
    freeze: r.freeze !== false,
    weatherClose: num(r.weatherClose, 0, 600, DEFAULT_HEADER.weatherClose),
    clockFollowAccent: r.clockFollowAccent !== false,
    clockColor:
      typeof r.clockColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.clockColor)
        ? r.clockColor
        : DEFAULT_HEADER.clockColor,
    pageTitle: r.pageTitle === 'hideMain' || r.pageTitle === 'hide' ? r.pageTitle : 'show',
    clockLayout: r.clockLayout === 'row' || r.clockLayout === 'side' ? r.clockLayout : 'stacked',
    alertStyle: r.alertStyle === 'bar' ? 'bar' : 'pills',
  };
}

export interface AppSettings {
  version: 3;
  title: string;
  subtitle: string;
  pages: PageDef[];
  /** Theme id from src/lib/themes.ts; unknown ids fall back to orange visually. */
  theme: string;
  /** custom accent color (any CSS hex) overriding the theme preset's accent;
      '' = use the selected theme */
  accentColor: string;
  /** light/dark handling: follow the OS or force one */
  colorMode: 'auto' | 'dark' | 'light';
  /** card/container background opacity in percent (30–100) */
  cardOpacity: number;
  /** look preset (src/lib/looks.ts); 'classic' = the original orange look */
  look: LookId;
  /** page background when a page has none of its own: plain colour, or a
      photo (or built-in sky) that follows HA's sun phase */
  lookBg: 'flat' | 'photo';
  /** background blur: 'off' shows the sharp photo, 'bg' the copy blurred at
      upload time (no blur work on the device). Live frosted cards are
      cardStyle 'glass' on top of this */
  lookBlur: 'off' | 'bg';
  /** uploaded photos per sun phase, served from /config/media */
  lookPhotos: LookPhotos;
  /** switch the look with the weather (src/lib/looks.ts, components/WeatherLook.tsx) */
  weatherLook: WeatherLookSettings;
  /** haview nicknames per entity id; HA's own name stays the source and
      shows wherever no nickname is set (src/lib/names.ts) */
  entityNames: Record<string, string>;
  /** entity cards tint by state (amber on, green locked, red open...):
      'soft' a light wash, 'strong' a bolder one with a glowing icon */
  stateCards: 'off' | 'soft' | 'strong';
  /** sidebar (original) or a floating dock at the bottom of the screen */
  navStyle: 'sidebar' | 'dock';
  /** a small live line under each page name ("3 lights on", "71° · Heating") */
  navStatus: boolean;
  /** EnvView style (Settings → Look → EnvView style). Each part is its own
      choice; the defaults are the original haview look.
      shapes: 'flat' = EnvView's flat panels with a 1 px line, plain bordered
      buttons and chips, no glow */
  shapes: 'haview' | 'flat' | 'round';
  /** entity cards: 'classic' tiles, or 'row' = EnvView tile (icon square,
      name, one status line) */
  cardLayout: 'classic' | 'row';
  /** 24-hour on/open strip: nowhere, in the device popup, or on row cards too */
  historyStrip: 'off' | 'popup' | 'cards';
  /** icons: haview's filled ones, or thin outlines (components/Glyph.tsx) */
  iconStyle: 'filled' | 'outline';
  /** device popup: the big card ('card') or EnvView's details ('details':
      status line, controls, last 24 hours, facts) */
  devicePopup: 'card' | 'details';
  /** greeting, big clock, date, weather and house status above grid pages */
  pageHeader: 'off' | 'main' | 'all';
  /** what the page header shows: house pills, alert pills, weather popup */
  header: HeaderOptions;
  /** card surface style: 'solid' flat panels, or 'glass' frosted translucent
      cards that blur the background. backdrop-blur is GPU work, so it defaults
      to 'solid' and is opt-in (fine on the wall TV, heavy on a Raspberry Pi) */
  cardStyle: 'solid' | 'glass';
  /** glass frost strength 0–100 — drives both the card fill opacity and the
      backdrop-blur amount; only used when cardStyle is 'glass' */
  glassBlur: number;
  /** default for card titles (per-card option overrides) */
  showTitles: boolean;
  /** CSS color overriding the theme accent for card titles; '' = theme */
  titleColor: string;
  /** width of the left navigation sidebar in px (wide screens) */
  navWidth: number;
  /** manual text/UI scale multiplier in percent (70–200); 100 = auto default */
  uiScale: number;
  /**
   * IANA zone the dashboard renders times in ('' = follow the viewing device).
   *
   * The wall display sits in the house, so the device's own zone is right
   * there and '' is the default. Set it when you check the board from another
   * timezone and want the house's day (clock, calendar times, which day is
   * "today") rather than your own. All-day calendar events ignore this
   * entirely — they're floating dates and read the same everywhere.
   */
  timeZone: string;
  /** show the lower-left refresh button */
  showRefresh: boolean;
  /** poll for new deploys and show a "please refresh" banner */
  checkUpdates: boolean;
  /** dim the display during the configured window */
  nightDim: boolean;
  /** window start/end, 'HH:MM' (may wrap past midnight) */
  nightDimStart: string;
  nightDimEnd: string;
  /** dim strength in percent (10–90) */
  nightDimAmount: number;
  /** minutes of inactivity before dimming resumes after user activity */
  nightDimResume: number;
  /** full-screen swirling screensaver during the night window (burn-in
      protection for always-on wall displays); shares the night window +
      idle trigger with nightDim but toggles independently */
  screensaver: boolean;
  /** screensaver brightness in percent (5–80): how visible the swirl is */
  screensaverBrightness: number;
  /** screensaver motion speed (1–10; higher = faster) */
  screensaverSpeed: number;
  /** screensaver visual richness vs. GPU cost. 'low' = one lightly-blurred
      layer (smooth on a Raspberry Pi / weak GPU); 'high' = extra blurred,
      blended orbiting layers (needs a capable GPU). */
  screensaverIntensity: 'low' | 'medium' | 'high';
  /** troubleshooting: overlay the last input events (type/coords/delta) so a
      display that won't stay dimmed can be diagnosed without devtools */
  idleDebug: boolean;
  /** minutes without a touch before a kiosk on any page other than the
      first (primary) one, or on Settings, goes back to the primary page;
      0 = never */
  returnHomeMinutes: number;
  /** water leak alarm: while waterAlertEntity is on a big red alert covers the
      screen (over the night dim and screensaver) until someone clears it.
      While a moisture sensor reads wet without it the screen glows red with a
      banner, until dry. The page header gets the wet sensor's pill */
  waterAlarm: boolean;
  /** per moisture sensor: true = watch, false = ignore; unset = watch unless
      it's a rain sensor (src/lib/ha/water.ts) */
  waterSensors: Record<string, boolean>;
  /** the helper that means "water was detected and nobody cleared it yet":
      Home Assistant turns it on, haview's Clear turns it off. Only an
      input_boolean, so Clear can never switch a valve. The sentence on the
      alert is input_text.<same name>_info (src/lib/ha/water.ts) */
  waterAlertEntity: string;
  /** package alarm: while packageEntity is on the screen glows brown with a
      banner whose "Picked up" button turns it off (src/components/PackageAlarm.tsx) */
  packageAlarm: boolean;
  /** the on/off entity that means "a package is waiting" (HA automation
      "Doorbell Package Detected Announcement" turns it on) */
  packageEntity: string;
  /** internet alarm: while internetEntity is on the screen glows purple with a
      banner whose "Got it" button turns it off (src/components/InternetAlarm.tsx) */
  internetAlarm: boolean;
  /** the helper that means "the house is on its backup internet": Home
      Assistant turns it on and off, "Got it" turns it off early. Only an
      input_boolean, so the button can never switch a device */
  internetEntity: string;
  /** dryer alarm: while dryerEntity is on the screen glows teal with a banner
      whose "Clear" button turns it off (src/components/DryerAlarm.tsx) */
  dryerAlarm: boolean;
  /** the helper that means "the dryer is done and nobody took it out": Home
      Assistant turns it on, Clear or a new load turns it off. Only an
      input_boolean, so the button can never switch a device */
  dryerEntity: string;
  /** door camera takeover (src/components/DoorCam.tsx): when a camera's
      trigger (a UniFi Protect "person detected" sensor) turns on, a big live
      view of it opens over everything until its holdSec after it clears;
      several at once sit side by side */
  doorCam: DoorCamOptions;
  /** build a nav tab per Home Assistant floor (kind 'floor' pages) */
  floorTabs: boolean;
  floorOptions: Record<string, FloorOptions>;
  /** optional plugins by id; one that isn't listed is off */
  plugins: Record<string, PluginState>;
  weather: { entityId: string | null };
  presence: { personIds: string[] | null };
  calendars: { selected: string[] | null };
}

// v3 doubled the grid resolution (12→24 cols, 56→28px rows); older keys are
// kept so a rollback to a previous image still finds its config.
const KEY = storageKey('haview.settings.v3');
// older/renamed cache keys, read once for migration then rewritten under KEY
const OLD_V3_KEY = storageKey('oranjehuis.settings.v3');
const V2_KEY = storageKey('oranjehuis.settings.v2');
const V1_KEY = storageKey('oranjehuis.settings.v1');
const LEGACY_CALENDARS_KEY = storageKey('oranjehuis.selectedCalendars.v1');

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** v1-widget sizes in the OLD 12-col grid; the v2→v3 pass doubles them. */
const WIDGET_SIZES: Record<string, { w: number; h: number }> = {
  calendar: { w: 12, h: 4 },
  weather: { w: 6, h: 3 },
  presence: { w: 6, h: 3 },
};

/** Default Main elements in OLD 12-col units (doubled by migration). */
function legacyMainElements(): GridElement[] {
  return [
    { id: 'calendar', type: 'calendar', x: 0, y: 0, w: 12, h: 4 },
    { id: 'weather', type: 'weather', x: 0, y: 4, w: 6, h: 3 },
    { id: 'presence', type: 'presence', x: 6, y: 4, w: 6, h: 3 },
  ];
}

/** Default Main page in the NEW 24-col grid (fresh installs). */
function defaultMainPage(): PageDef {
  return {
    id: 'main',
    title: 'Main',
    icon: 'home',
    kind: 'grid',
    elements: [
      { id: 'calendar', type: 'calendar', x: 0, y: 0, w: 24, h: 8 },
      { id: 'weather', type: 'weather', x: 0, y: 8, w: 12, h: 6 },
      { id: 'presence', type: 'presence', x: 12, y: 8, w: 12, h: 6 },
    ],
  };
}

function defaults(): AppSettings {
  return {
    version: 3,
    title: 'My Home',
    subtitle: 'Smart Dashboard',
    pages: [defaultMainPage()],
    theme: 'orange',
    accentColor: '',
    colorMode: 'auto',
    cardOpacity: 100,
    look: 'classic',
    lookBg: 'flat',
    lookBlur: 'bg',
    lookPhotos: {},
    weatherLook: normalizeWeatherLook(undefined),
    entityNames: {},
    stateCards: 'soft',
    navStyle: 'sidebar',
    navStatus: false,
    shapes: 'haview',
    cardLayout: 'classic',
    historyStrip: 'off',
    iconStyle: 'filled',
    devicePopup: 'card',
    pageHeader: 'off',
    header: DEFAULT_HEADER,
    cardStyle: 'solid',
    glassBlur: 60,
    showTitles: true,
    titleColor: '',
    navWidth: 92,
    uiScale: 100,
    timeZone: '',
    showRefresh: true,
    checkUpdates: true,
    nightDim: false,
    nightDimStart: '22:00',
    nightDimEnd: '07:00',
    nightDimAmount: 40,
    nightDimResume: 2,
    screensaver: false,
    screensaverBrightness: 35,
    screensaverSpeed: 3,
    screensaverIntensity: 'medium',
    idleDebug: false,
    returnHomeMinutes: 1,
    waterAlarm: true,
    waterSensors: {},
    waterAlertEntity: 'input_boolean.water_detected',
    packageAlarm: true,
    packageEntity: 'input_boolean.package_at_front_door',
    internetAlarm: true,
    internetEntity: 'input_boolean.internet_on_backup',
    dryerAlarm: true,
    dryerEntity: 'input_boolean.dryer_done',
    doorCam: { ...DOOR_CAM_DEFAULT, triggers: [...DOOR_CAM_DEFAULT.triggers] },
    floorTabs: false,
    floorOptions: {},
    plugins: {},
    weather: { entityId: null },
    presence: { personIds: null },
    calendars: { selected: null },
  };
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isTimeString(v: unknown): v is string {
  return typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v);
}

/**
 * '' (follow the device) or an IANA zone this browser actually knows. Checked
 * by trying it — an imported profile from another machine, or a zone dropped
 * in a later tzdata, must not throw inside every date format on the board.
 */
function isTimeZone(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  if (v === '') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

function toInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

function normalizeElements(raw: unknown): GridElement[] {
  const out: GridElement[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const el = e as Record<string, unknown>;
    if (typeof el.type !== 'string') continue;
    const x = toInt(el.x);
    const y = toInt(el.y);
    const w = toInt(el.w);
    const h = toInt(el.h);
    if (x === null || y === null || w === null || h === null) continue;
    let id = typeof el.id === 'string' && el.id ? el.id : newId('e');
    while (seen.has(id)) id = newId('e');
    seen.add(id);
    const cw = Math.min(Math.max(w, 1), GRID_COLS);
    out.push({
      id,
      // unknown types are kept — forward compatibility with newer builds
      type: el.type,
      x: Math.min(Math.max(x, 0), GRID_COLS - cw),
      y: Math.max(y, 0),
      w: cw,
      h: Math.max(h, 1),
      ...(el.options && typeof el.options === 'object'
        ? { options: el.options as Record<string, unknown> }
        : {}),
      ...(typeof el.tile === 'string' &&
      (TILE_KEYS.includes(el.tile as TileSize) || /^\d{1,3}%?x\d{1,3}%?$/.test(el.tile))
        ? { tile: el.tile as TileSize }
        : {}),
    });
  }
  return out;
}

function normalizeEntityNames(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z_]+\.[a-z0-9_]+$/.test(id) || typeof v !== 'string') continue;
    const name = v.trim().slice(0, 60);
    if (name) out[id] = name;
  }
  return out;
}

function normalizeFloorOptions(raw: unknown): Record<string, FloorOptions> {
  const out: Record<string, FloorOptions> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const f: FloorOptions = {};
    for (const k of [
      'hiddenAreas',
      'areaOrder',
      'hiddenEntities',
      'pinnedEntities',
      'domains',
    ] as const)
      if (isStringArray(o[k])) f[k] = o[k] as string[];
    if (typeof o.maxCards === 'number' && Number.isFinite(o.maxCards))
      f.maxCards = Math.min(Math.max(Math.round(o.maxCards), 0), 60);
    if (typeof o.chips === 'boolean') f.chips = o.chips;
    if (o.style === 'rooms' || o.style === 'panels' || o.style === 'groups') f.style = o.style;
    if (typeof o.motionHold === 'number' && Number.isFinite(o.motionHold))
      f.motionHold = Math.min(Math.max(Math.round(o.motionHold), 0), 3600);
    if (o.areaPhotos && typeof o.areaPhotos === 'object') {
      const photos: Record<string, LookPhoto> = {};
      for (const [aid, ph] of Object.entries(o.areaPhotos as Record<string, unknown>)) {
        const q = ph as Partial<LookPhoto> | null;
        if (q && isMediaUrl(q.src) && isMediaUrl(q.blur))
          photos[aid] = { src: q.src, blur: q.blur };
      }
      if (Object.keys(photos).length) f.areaPhotos = photos;
    }
    out[id] = f;
  }
  return out;
}

/** the page of a plugin; conn = one of its connections other than the first */
export const pluginPageId = (pluginId: string, conn?: string) =>
  conn ? `plugin-${pluginId}.${conn}` : `plugin-${pluginId}`;

function normalizePlugins(raw: unknown): Record<string, PluginState> {
  const out: Record<string, PluginState> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || !v || typeof v !== 'object') continue;
    const p = v as Record<string, unknown>;
    out[id] = {
      on: p.on === true,
      options:
        p.options && typeof p.options === 'object' && !Array.isArray(p.options)
          ? (p.options as Record<string, unknown>)
          : {},
    };
  }
  return out;
}

function normalizePages(raw: unknown): PageDef[] {
  const out: PageDef[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const p of raw) {
      if (!p || typeof p !== 'object') continue;
      const pg = p as Record<string, unknown>;
      // the built-in Cameras page was removed — drop any lingering ones
      if (pg.kind === 'cameras') continue;
      let id = typeof pg.id === 'string' && pg.id && pg.id !== 'settings' ? pg.id : newId('p');
      while (seen.has(id)) id = newId('p');
      seen.add(id);
      const floor = pg.kind === 'floor' && typeof pg.floorId === 'string' && pg.floorId;
      // told by its id, so the page survives a save by a screen still running
      // an older haview (which turns unknown kinds into empty grid pages)
      const pm = /^plugin-([a-z][a-z0-9-]*)(?:\.([a-z0-9-]{1,40}))?$/.exec(id);
      const plugin = pm?.[1];
      out.push({
        id,
        title: typeof pg.title === 'string' && pg.title.trim() ? pg.title : 'Page',
        icon: typeof pg.icon === 'string' && pg.icon ? pg.icon : 'home',
        kind: floor ? 'floor' : plugin ? 'plugin' : 'grid',
        ...(plugin ? { pluginId: plugin } : {}),
        ...(plugin && pm?.[2] ? { pluginConn: pm[2] } : {}),
        ...(floor ? { floorId: pg.floorId as string } : {}),
        ...(floor && typeof pg.floorName === 'string' ? { floorName: pg.floorName } : {}),
        elements: floor || plugin ? [] : normalizeElements(pg.elements),
        ...(typeof pg.background === 'string' && pg.background
          ? { background: pg.background }
          : {}),
        ...(typeof pg.backgroundGlass === 'number' && Number.isFinite(pg.backgroundGlass)
          ? { backgroundGlass: Math.min(Math.max(Math.round(pg.backgroundGlass), 0), 100) }
          : {}),
        ...(typeof pg.showTitles === 'boolean' ? { showTitles: pg.showTitles } : {}),
        ...(typeof pg.fitHeight === 'boolean' ? { fitHeight: pg.fitHeight } : {}),
        ...(pg.layout === 'tiles' && !floor && !plugin ? { layout: 'tiles' as const } : {}),
        ...(typeof pg.hidden === 'boolean' ? { hidden: pg.hidden } : {}),
      });
    }
  }
  // note: empty-case default injection happens in normalize(), after the
  // optional v2→v3 coordinate doubling, so 24-col defaults aren't doubled
  return out;
}

/** v2→v3: double every element's grid coordinates (12→24 cols, 56→28 rows). */
function doubleElements(p: PageDef): PageDef {
  return {
    ...p,
    elements: p.elements.map((e) => {
      const w = Math.min(e.w * 2, GRID_COLS);
      return {
        ...e,
        w,
        h: e.h * 2,
        x: Math.min(Math.max(e.x * 2, 0), GRID_COLS - w),
        y: Math.max(e.y * 2, 0),
      };
    }),
  };
}

/** Converts a v1 settings object (widgets list) into the v2 pages shape. */
function migrateV1(r: Record<string, unknown>): Record<string, unknown> {
  const elements: GridElement[] = [];
  const rawWidgets = Array.isArray(r.widgets) ? r.widgets : [];
  for (const w of rawWidgets) {
    if (!w || typeof w !== 'object') continue;
    const wi = w as Record<string, unknown>;
    const size = typeof wi.type === 'string' ? WIDGET_SIZES[wi.type] : undefined;
    // unknown v1 widget types were never renderable — drop them
    if (!size || !wi.enabled) continue;
    const slot = findFreeSlot(elements, size.w, size.h);
    elements.push({
      id: typeof wi.id === 'string' ? wi.id : newId('e'),
      type: wi.type as string,
      ...slot,
      ...size,
      ...(wi.options && typeof wi.options === 'object'
        ? { options: wi.options as Record<string, unknown> }
        : {}),
    });
  }
  // 12-col output; the v2→v3 pass in normalize() doubles it to 24-col
  const main: PageDef = {
    id: 'main',
    title: 'Main',
    icon: 'home',
    kind: 'grid',
    elements: elements.length > 0 ? elements : legacyMainElements(),
  };
  // drop the v1 'widgets' key so it doesn't linger in exports via ...rest
  const rest: Record<string, unknown> = { ...r };
  delete rest.widgets;
  return { ...rest, pages: [main] };
}

/** Coerces arbitrary (imported) JSON into a valid AppSettings, preserving unknown keys. */
function normalize(raw: unknown): AppSettings {
  let r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (r.version === 1 || !Array.isArray(r.pages)) r = migrateV1(r);
  const storedVersion = typeof r.version === 'number' ? r.version : 1;
  const base = defaults();
  // grid coordinates are in 12-col units up to v2; double them for v3
  let pages = normalizePages(r.pages);
  if (storedVersion < 3) pages = pages.map(doubleElements);
  if (pages.length === 0) pages = [defaultMainPage()];
  return {
    ...r, // preserve unknown top-level keys from newer versions
    version: 3,
    title: typeof r.title === 'string' && r.title.trim() ? r.title : base.title,
    subtitle: typeof r.subtitle === 'string' ? r.subtitle : base.subtitle,
    pages,
    theme: typeof r.theme === 'string' && r.theme ? r.theme : base.theme,
    accentColor: typeof r.accentColor === 'string' ? r.accentColor : '',
    colorMode: r.colorMode === 'light' || r.colorMode === 'dark' ? r.colorMode : 'auto',
    cardOpacity:
      typeof r.cardOpacity === 'number' && Number.isFinite(r.cardOpacity)
        ? Math.min(Math.max(Math.round(r.cardOpacity), 0), 100)
        : base.cardOpacity,
    look: isLookId(r.look) ? r.look : base.look,
    lookBg: r.lookBg === 'photo' ? 'photo' : 'flat',
    lookBlur: r.lookBlur === 'off' ? 'off' : 'bg',
    lookPhotos: normalizeLookPhotos(r.lookPhotos),
    weatherLook: normalizeWeatherLook(r.weatherLook),
    entityNames: normalizeEntityNames(r.entityNames),
    stateCards: r.stateCards === 'off' || r.stateCards === 'strong' ? r.stateCards : 'soft',
    navStyle: r.navStyle === 'dock' ? 'dock' : 'sidebar',
    navStatus: r.navStatus === true,
    shapes: r.shapes === 'flat' || r.shapes === 'round' ? r.shapes : 'haview',
    cardLayout: r.cardLayout === 'row' ? 'row' : 'classic',
    iconStyle: r.iconStyle === 'outline' ? 'outline' : 'filled',
    historyStrip: r.historyStrip === 'popup' || r.historyStrip === 'cards' ? r.historyStrip : 'off',
    devicePopup: r.devicePopup === 'details' ? 'details' : 'card',
    pageHeader: r.pageHeader === 'main' || r.pageHeader === 'all' ? r.pageHeader : 'off',
    header: normalizeHeader(r.header),
    cardStyle: r.cardStyle === 'glass' ? 'glass' : 'solid',
    glassBlur:
      typeof r.glassBlur === 'number' && Number.isFinite(r.glassBlur)
        ? Math.min(Math.max(Math.round(r.glassBlur), 0), 100)
        : base.glassBlur,
    showTitles: r.showTitles !== false,
    titleColor: typeof r.titleColor === 'string' ? r.titleColor : '',
    navWidth:
      typeof r.navWidth === 'number' && Number.isFinite(r.navWidth)
        ? Math.min(Math.max(Math.round(r.navWidth), 60), 320)
        : base.navWidth,
    uiScale:
      typeof r.uiScale === 'number' && Number.isFinite(r.uiScale)
        ? Math.min(Math.max(Math.round(r.uiScale), 70), 200)
        : base.uiScale,
    timeZone: isTimeZone(r.timeZone) ? (r.timeZone as string) : base.timeZone,
    showRefresh: r.showRefresh !== false,
    checkUpdates: r.checkUpdates !== false,
    nightDim: r.nightDim === true,
    nightDimStart: isTimeString(r.nightDimStart) ? r.nightDimStart : base.nightDimStart,
    nightDimEnd: isTimeString(r.nightDimEnd) ? r.nightDimEnd : base.nightDimEnd,
    nightDimAmount:
      typeof r.nightDimAmount === 'number' && Number.isFinite(r.nightDimAmount)
        ? Math.min(Math.max(Math.round(r.nightDimAmount), 10), 90)
        : base.nightDimAmount,
    nightDimResume:
      typeof r.nightDimResume === 'number' && Number.isFinite(r.nightDimResume)
        ? Math.min(Math.max(Math.round(r.nightDimResume), 1), 60)
        : base.nightDimResume,
    screensaver: r.screensaver === true,
    screensaverBrightness:
      typeof r.screensaverBrightness === 'number' && Number.isFinite(r.screensaverBrightness)
        ? Math.min(Math.max(Math.round(r.screensaverBrightness), 5), 80)
        : base.screensaverBrightness,
    screensaverSpeed:
      typeof r.screensaverSpeed === 'number' && Number.isFinite(r.screensaverSpeed)
        ? Math.min(Math.max(Math.round(r.screensaverSpeed), 1), 10)
        : base.screensaverSpeed,
    screensaverIntensity:
      r.screensaverIntensity === 'low' ||
      r.screensaverIntensity === 'medium' ||
      r.screensaverIntensity === 'high'
        ? r.screensaverIntensity
        : base.screensaverIntensity,
    idleDebug: r.idleDebug === true,
    returnHomeMinutes:
      typeof r.returnHomeMinutes === 'number' && Number.isFinite(r.returnHomeMinutes)
        ? Math.min(Math.max(Math.round(r.returnHomeMinutes), 0), 120)
        : base.returnHomeMinutes,
    waterAlarm: r.waterAlarm !== false,
    waterAlertEntity:
      typeof r.waterAlertEntity === 'string' &&
      /^input_boolean\.[a-z0-9_]+$/.test(r.waterAlertEntity)
        ? r.waterAlertEntity
        : base.waterAlertEntity,
    packageAlarm: r.packageAlarm !== false,
    packageEntity:
      typeof r.packageEntity === 'string' &&
      /^(input_boolean|binary_sensor|switch)\.[a-z0-9_]+$/.test(r.packageEntity)
        ? r.packageEntity
        : base.packageEntity,
    internetAlarm: r.internetAlarm !== false,
    internetEntity:
      typeof r.internetEntity === 'string' && /^input_boolean\.[a-z0-9_]+$/.test(r.internetEntity)
        ? r.internetEntity
        : base.internetEntity,
    dryerAlarm: r.dryerAlarm !== false,
    dryerEntity:
      typeof r.dryerEntity === 'string' && /^input_boolean\.[a-z0-9_]+$/.test(r.dryerEntity)
        ? r.dryerEntity
        : base.dryerEntity,
    doorCam: normalizeDoorCam(r.doorCam),
    waterSensors: Object.fromEntries(
      Object.entries(
        r.waterSensors && typeof r.waterSensors === 'object' ? (r.waterSensors as object) : {},
      ).filter(([k, v]) => /^binary_sensor\.[a-z0-9_]+$/.test(k) && typeof v === 'boolean'),
    ),
    floorTabs: r.floorTabs === true,
    floorOptions: normalizeFloorOptions(r.floorOptions),
    plugins: normalizePlugins(r.plugins),
    weather: {
      entityId:
        r.weather && typeof (r.weather as { entityId?: unknown }).entityId === 'string'
          ? (r.weather as { entityId: string }).entityId
          : null,
    },
    presence: {
      personIds: isStringArray((r.presence as { personIds?: unknown } | undefined)?.personIds)
        ? (r.presence as { personIds: string[] }).personIds
        : null,
    },
    calendars: {
      selected: isStringArray((r.calendars as { selected?: unknown } | undefined)?.selected)
        ? (r.calendars as { selected: string[] }).selected
        : null,
    },
  };
}

function load(): AppSettings {
  try {
    const cur = localStorage.getItem(KEY);
    if (cur) return normalize(JSON.parse(cur));
    // migrate from an older/renamed key and persist so it runs only once
    const older =
      localStorage.getItem(OLD_V3_KEY) ??
      localStorage.getItem(V2_KEY) ??
      localStorage.getItem(V1_KEY);
    if (older) {
      const migrated = normalize(JSON.parse(older));
      localStorage.setItem(KEY, JSON.stringify(migrated));
      return migrated;
    }
    const s = defaults();
    const legacy = localStorage.getItem(LEGACY_CALENDARS_KEY);
    if (legacy) {
      const ids = JSON.parse(legacy);
      if (isStringArray(ids)) s.calendars.selected = ids;
      localStorage.removeItem(LEGACY_CALENDARS_KEY);
      localStorage.setItem(KEY, JSON.stringify(s));
    }
    return s;
  } catch {
    return defaults();
  }
}

// initial value is the local cache; the selected server profile replaces it
// on boot via initProfiles() (falls back to this cache when offline)
export const settings = signal<AppSettings>(load());

let suppressServerPush = false;
/** settings from before the first change made on a locked screen, to put back if no PIN comes */
let beforeLocked: AppSettings | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleProfileSave(): void {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveProfile(currentProfileName(), settings.peek());
  }, 800);
}

/**
 * `auto`: a change nobody asked for on this screen (floor tabs following HA).
 * On a locked screen it stays on this screen; a person's change asks for the
 * PIN first and is undone if none comes (one PIN, see lib/pin.ts).
 */
function persist(next: AppSettings, opts?: { auto?: boolean }): void {
  const prev = settings.peek();
  settings.value = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next)); // offline cache
  } catch {
    /* storage full/blocked — keep running with in-memory settings */
  }
  if (suppressServerPush) return;
  if (isLocked()) {
    if (opts?.auto) return;
    if (beforeLocked) return; // already asking
    beforeLocked = prev;
    void askPin('Changing settings needs the PIN.').then((ok) => {
      const back = beforeLocked;
      beforeLocked = null;
      if (ok) scheduleProfileSave();
      else if (back) {
        suppressServerPush = true;
        persist(back);
        suppressServerPush = false;
      }
    });
    return;
  }
  scheduleProfileSave();
}

/** Replace settings from a server profile without echoing it straight back. */
function applyServerProfile(raw: unknown): void {
  suppressServerPush = true;
  persist(normalize(raw));
  suppressServerPush = false;
}

/* ---------- profiles (shared, server-backed) ---------- */

/** Boot: load the device's selected profile, seeding a Default if none exist. */
export async function initProfiles(): Promise<void> {
  const list = await listProfiles();
  const userProfiles = list.filter((p) => !p.template);
  if (userProfiles.length === 0) {
    // nothing on the server yet — seed Default from this device's cache
    setCurrentProfileName('Default');
    await saveProfile('Default', settings.peek());
    return;
  }
  let name = currentProfileName();
  if (!userProfiles.some((p) => p.name === name)) name = userProfiles[0].name;
  setCurrentProfileName(name);
  const raw = await loadProfile(name);
  if (raw) applyServerProfile(raw);
}

export async function switchProfile(name: string): Promise<void> {
  setCurrentProfileName(name);
  const raw = await loadProfile(name);
  if (raw) applyServerProfile(raw);
}

/** Save the current layout as a new profile and make it active. */
export async function saveCurrentAs(name: string): Promise<void> {
  const safe = name.trim();
  if (!safe) return;
  setCurrentProfileName(safe);
  await saveProfile(safe, settings.peek());
}

/** Clone a template into a new named profile and make it active. */
export async function cloneProfile(sourceName: string, newName: string): Promise<void> {
  const safe = newName.trim();
  const raw = await loadProfile(sourceName);
  if (!safe || !raw) return;
  setCurrentProfileName(safe);
  applyServerProfile(raw);
  await saveProfile(safe, settings.peek());
}

export async function removeProfile(name: string): Promise<void> {
  await deleteProfile(name);
}

export function updateSettings(patch: Partial<AppSettings>, opts?: { auto?: boolean }): void {
  persist({ ...settings.peek(), ...patch }, opts);
}

export function setSelectedCalendars(ids: string[] | null): void {
  updateSettings({ calendars: { selected: ids } });
}

export function setNavWidth(px: number): void {
  updateSettings({ navWidth: Math.min(Math.max(Math.round(px), 60), 320) });
}

export function setTheme(id: string): void {
  updateSettings({ theme: id });
}

/* ---------- pages ---------- */

function patchPage(pageId: string, patch: Partial<PageDef>): void {
  updateSettings({
    pages: settings.peek().pages.map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
  });
}

export function addPage(opts?: { title?: string; hidden?: boolean }): PageDef {
  const page: PageDef = {
    id: newId('p'),
    title: opts?.title?.trim() || 'New page',
    icon: 'home',
    kind: 'grid',
    elements: [],
    ...(opts?.hidden ? { hidden: true } : {}),
  };
  updateSettings({ pages: [...settings.peek().pages, page] });
  return page;
}

/** Refuses to remove the last page. Caller handles navigating away. */
export function removePage(pageId: string): void {
  const pages = settings.peek().pages;
  if (pages.length <= 1) return;
  updateSettings({ pages: pages.filter((p) => p.id !== pageId) });
}

export function renamePage(pageId: string, title: string): void {
  patchPage(pageId, { title });
}

export function setPageIcon(pageId: string, icon: string): void {
  patchPage(pageId, { icon });
}

/** true = hide from the nav sidebar (still reachable by id, e.g. via a
    Popup element or a direct navigate() call). */
export function setPageHidden(pageId: string, hidden: boolean): void {
  patchPage(pageId, { hidden });
}

export function setPageBackground(pageId: string, url: string | undefined): void {
  const pages = settings.peek().pages.map((p) => {
    if (p.id !== pageId) return p;
    const next = { ...p };
    if (url) next.background = url;
    else delete next.background;
    return next;
  });
  updateSettings({ pages });
}

export function setPageBackgroundGlass(pageId: string, glass: number): void {
  patchPage(pageId, { backgroundGlass: Math.min(Math.max(Math.round(glass), 0), 100) });
}

/** undefined = follow the system-wide "show card titles" setting */
export function setPageShowTitles(pageId: string, show: boolean | undefined): void {
  patchPage(pageId, { showTitles: show });
}

/** Fit height on/off; `tiles` re-saves custom sizes in the same write (their
    heights change between rows and shares of the screen with Fit height). */
export function setPageFitHeight(
  pageId: string,
  fit: boolean,
  tiles?: Record<string, TileSize>,
): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, {
    fitHeight: fit,
    ...(tiles && Object.keys(tiles).length
      ? { elements: page.elements.map((e) => (tiles[e.id] ? { ...e, tile: tiles[e.id] } : e)) }
      : {}),
  });
}

/** Several tile sizes on a page in one write. */
export function setElementTiles(pageId: string, tiles: Record<string, TileSize>): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page || !Object.keys(tiles).length) return;
  patchPage(pageId, {
    elements: page.elements.map((e) => (tiles[e.id] ? { ...e, tile: tiles[e.id] } : e)),
  });
}

export function movePage(pageId: string, dir: -1 | 1): void {
  const pages = [...settings.peek().pages];
  const i = pages.findIndex((p) => p.id === pageId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= pages.length) return;
  [pages[i], pages[j]] = [pages[j], pages[i]];
  updateSettings({ pages });
}

/* ---------- HA floor tabs ---------- */

export function updateFloorOptions(floorId: string, patch: Partial<FloorOptions>): void {
  const all = settings.peek().floorOptions;
  const next = { ...all[floorId], ...patch };
  for (const k of Object.keys(next) as (keyof FloorOptions)[])
    if (next[k] === undefined) delete next[k];
  updateSettings({ floorOptions: { ...all, [floorId]: next } });
}

/* ---------- plugins ---------- */

/** Turn a plugin on or off in this profile. On adds its page to the
    navigation, off takes it away; the plugin's options are kept. */
export function setPluginOn(pluginId: string, on: boolean, title: string, icon: string): void {
  const s = settings.peek();
  const id = pluginPageId(pluginId);
  let pages = s.pages;
  if (on && !pages.some((p) => p.id === id))
    pages = [...pages, { id, title, icon, kind: 'plugin', pluginId, elements: [] }];
  // off takes every page of the plugin away
  if (!on) pages = pages.filter((p) => !(p.kind === 'plugin' && p.pluginId === pluginId));
  // never leave a profile without a page
  if (pages.length === 0) pages = [defaultMainPage()];
  updateSettings({
    pages,
    plugins: { ...s.plugins, [pluginId]: { on, options: s.plugins[pluginId]?.options ?? {} } },
  });
}

/** Show or hide the page of one more connection of a plugin (a second EnvView). */
export function setPluginConnPage(
  pluginId: string,
  conn: string,
  on: boolean,
  title: string,
  icon: string,
): void {
  const s = settings.peek();
  const id = pluginPageId(pluginId, conn);
  let pages = s.pages.filter((p) => p.id !== id);
  if (on)
    pages = [
      ...pages,
      {
        id,
        title,
        icon,
        kind: 'plugin',
        pluginId,
        pluginConn: conn,
        elements: [],
      },
    ];
  if (pages.length === 0) pages = [defaultMainPage()];
  updateSettings({ pages });
}

export function updatePluginOptions(pluginId: string, patch: Record<string, unknown>): void {
  const s = settings.peek();
  const cur = s.plugins[pluginId] ?? { on: false, options: {} };
  updateSettings({
    plugins: { ...s.plugins, [pluginId]: { ...cur, options: { ...cur.options, ...patch } } },
  });
}

/* ---------- elements ---------- */

/** Switch a page between Tiles and Free layout. Turning Tiles on stores each
    element's tile size and puts the elements in reading order; x/y/w/h stay,
    so turning it off restores the hand-placed layout. */
export function setPageTiles(
  pageId: string,
  on: boolean,
  sizes?: Record<string, TileSize>,
  order?: string[],
): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  if (!on) {
    const { layout: _drop, ...rest } = page;
    void _drop;
    updateSettings({ pages: settings.peek().pages.map((p) => (p.id === pageId ? rest : p)) });
    return;
  }
  let elements = page.elements.map((e) =>
    sizes?.[e.id] && !e.tile ? { ...e, tile: sizes[e.id] } : e,
  );
  if (order) {
    const rank = new Map(order.map((id, i) => [id, i]));
    elements = [...elements].sort(
      (a, b) => (rank.get(a.id) ?? elements.length) - (rank.get(b.id) ?? elements.length),
    );
  }
  patchPage(pageId, { layout: 'tiles', elements });
}

export function setElementTile(pageId: string, elementId: string, tile: TileSize): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, {
    elements: page.elements.map((e) => (e.id === elementId ? { ...e, tile } : e)),
  });
}

/** Tiles layout order: move an element to just before `beforeId` (null = end). */
export function moveElementBefore(
  pageId: string,
  elementId: string,
  beforeId: string | null,
): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page || elementId === beforeId) return;
  const el = page.elements.find((e) => e.id === elementId);
  if (!el) return;
  const rest = page.elements.filter((e) => e.id !== elementId);
  const i = beforeId ? rest.findIndex((e) => e.id === beforeId) : -1;
  if (i < 0) rest.push(el);
  else rest.splice(i, 0, el);
  patchPage(pageId, { elements: rest });
}

export function addElement(pageId: string, el: GridElement): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, { elements: [...page.elements, el] });
}

export function removeElement(pageId: string, elementId: string): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, { elements: page.elements.filter((e) => e.id !== elementId) });
}

/** Shallow-merges into element.options (JSON drops keys set to undefined). */
export function updateElementOptions(
  pageId: string,
  elementId: string,
  patch: Record<string, unknown>,
): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, {
    elements: page.elements.map((e) =>
      e.id === elementId ? { ...e, options: { ...e.options, ...patch } } : e,
    ),
  });
}

export function moveResizeElement(pageId: string, elementId: string, rect: GridRect): void {
  const page = settings.peek().pages.find((p) => p.id === pageId);
  if (!page) return;
  patchPage(pageId, {
    elements: page.elements.map((e) => (e.id === elementId ? { ...e, ...rect } : e)),
  });
}

/** Move an element to another page (e.g. into a collection). It's re-placed at
    the first free slot on the destination so it can't collide or land
    off-canvas; its size is preserved. */
export function moveElementToPage(fromPageId: string, elementId: string, toPageId: string): void {
  if (fromPageId === toPageId) return;
  const pages = settings.peek().pages;
  const from = pages.find((p) => p.id === fromPageId);
  const to = pages.find((p) => p.id === toPageId);
  const el = from?.elements.find((e) => e.id === elementId);
  if (!from || !to || !el || to.kind !== 'grid') return;
  const moved: GridElement = { ...el, ...findFreeSlot(to.elements, el.w, el.h) };
  updateSettings({
    pages: pages.map((p) => {
      if (p.id === fromPageId) {
        return { ...p, elements: p.elements.filter((e) => e.id !== elementId) };
      }
      if (p.id === toPageId) return { ...p, elements: [...p.elements, moved] };
      return p;
    }),
  });
}

/* ---------- export / import ---------- */

export function exportSettings(): string {
  return JSON.stringify(settings.peek(), null, 2);
}

export function importSettings(json: string): { ok: true } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: 'That is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Expected a settings object.' };
  }
  const version = (raw as { version?: unknown }).version;
  if (typeof version !== 'number') {
    return { ok: false, error: 'Not a HAView settings file (missing version).' };
  }
  persist(normalize(raw));
  return { ok: true };
}

// keep the browser tab named after the household
settings.subscribe((s) => {
  document.title = s.subtitle ? `${s.title} — ${s.subtitle}` : s.title;
});

settings.subscribe((s) => {
  // the accent family (applyTheme) is set by the look effect at the end of this file
  applyColorMode(s.colorMode);
  // look presets (theme.css): Classic sets nothing extra while its background
  // is flat, so it stays exactly the original look. Other presets bring their
  // own accent, so the accent family (data-theme) only applies to Classic;
  // a custom accent colour still overrides either.
  const root = document.documentElement;
  if (s.lookBg === 'photo') root.dataset.lookBg = 'photo';
  else delete root.dataset.lookBg;
  root.dataset.stateCards = s.stateCards;
  if (s.navStyle === 'dock') root.dataset.nav = 'dock';
  else delete root.dataset.nav;
  if (s.shapes !== 'haview') root.dataset.shapes = s.shapes;
  else delete root.dataset.shapes;
  if (s.cardLayout === 'row') root.dataset.cardLayout = 'row';
  else delete root.dataset.cardLayout;
  document.documentElement.style.setProperty('--card-alpha', `${s.cardOpacity}%`);
  document.documentElement.style.setProperty('--nav-width', `${s.navWidth}px`);
  document.documentElement.style.setProperty('--ui-scale', String(s.uiScale / 100));
  // card style (solid/glass) + frost strength. The one "frost" slider drives
  // BOTH the backdrop-blur (visible over a photo) and the glass fill opacity
  // (visible over anything, incl. the smooth Aurora — a soft gradient shows no
  // difference from blur alone). --glass-fill scales the card's --card-alpha.
  document.documentElement.dataset.cardStyle = s.cardStyle;
  document.documentElement.style.setProperty(
    '--glass-blur',
    `${Math.round((s.glassBlur / 100) * 28)}px`,
  );
  document.documentElement.style.setProperty(
    '--glass-fill',
    (0.32 + (s.glassBlur / 100) * 0.56).toFixed(2),
  );
  if (s.titleColor) document.documentElement.style.setProperty('--title-color', s.titleColor);
  else document.documentElement.style.removeProperty('--title-color');
  // a custom accent overrides the theme preset's --accent (and derives a
  // matching translucent --accent-dim); cleared → fall back to the theme
  if (s.accentColor) {
    document.documentElement.style.setProperty('--accent', s.accentColor);
    document.documentElement.style.setProperty(
      '--accent-dim',
      `color-mix(in srgb, ${s.accentColor} 16%, transparent)`,
    );
  } else {
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-dim');
  }
});

export function updateHeader(patch: Partial<HeaderOptions>): void {
  updateSettings({ header: { ...settings.peek().header, ...patch } });
}

// The look in use: the profile's own, or the one "Follow the weather" picked
// (WeatherLook.tsx sets weatherLookSignal). Runs after the settings subscriber
// above, so the accent family it applies is dropped again for non-Classic looks.
effect(() => {
  const s = settings.value;
  const look = (s.weatherLook.on && weatherLookSignal.value) || s.look;
  const root = document.documentElement;
  if (look === 'classic') {
    delete root.dataset.look;
    applyTheme(s.theme);
  } else {
    root.dataset.look = look;
    delete root.dataset.theme;
  }
});
