/*
 * Makes src/lib/lineIcons.ts: the thin outline icons (Settings → Look →
 * Fine-tune → Icons). Each icon becomes one path, drawn with a stroke.
 * To add one: put it in LUCIDE (haview or mdi name → Lucide name) or OWN, then
 *   npm pack lucide-static && tar xzf lucide-static-*.tgz
 *   node scripts/line-icons.mjs package/icon-nodes.json
 */
import { readFileSync, writeFileSync } from 'node:fs';

const nodes = JSON.parse(readFileSync(process.argv[2], 'utf8'));

/** Lucide icon: the names that use it. A plain name is one of haview's own
    page icons or buttons, 'm:' an mdi name as Home Assistant uses it. */
const LUCIDE = {
  house: 'home m:home m:home-outline m:home-variant',
  layers: 'floors',
  'tree-deciduous': 'tree m:tree m:tree-outline',
  cctv: 'm:cctv m:camera-iris m:doorbell-video',
  video: 'camera m:video m:camera',
  zap: 'bolt m:flash m:lightning-bolt m:power-plug-outline',
  'chart-column': 'stats',
  sofa: 'sofa m:sofa m:sofa-outline',
  armchair: 'm:sofa-single m:seat',
  'bed-double': 'bed m:bed m:bed-king m:bed-outline m:bed-double',
  utensils: 'kitchen m:silverware-fork-knife m:silverware-variant m:food-variant m:silverware m:table-chair',
  car: 'garage car m:car m:car-side',
  lightbulb: 'light m:lightbulb m:lightbulb-outline m:lightbulb-on m:lightbulb-on-outline m:lightbulb-group m:lightbulb-multiple',
  'lightbulb-off': 'm:lightbulb-off m:lightbulb-group-off m:lightbulb-off-outline',
  thermometer: 'thermometer thermostat m:thermometer m:thermostat m:thermometer-alert m:home-thermometer',
  users: 'people m:account-group m:account-multiple',
  user: 'profiles m:account m:account-child m:account-outline',
  'calendar-days': 'calendar m:calendar m:calendar-month m:calendar-month-outline',
  'calendar-clock': 'm:calendar-clock',
  'cake-slice': 'cake m:cake m:cake-variant',
  'tree-palm': 'm:palm-tree',
  umbrella: 'umbrella m:umbrella m:beach',
  star: 'star m:star',
  server: 'services server m:server m:server-network m:nas',
  'graduation-cap': 'school m:school',
  clapperboard: 'movie m:movie m:movie-open m:movie-open-play m:filmstrip',
  'rotate-ccw-clock': 'history m:history',
  bell: 'bell m:bell m:bell-outline',
  'bell-ring': 'alarms m:bell-alert m:bell-ring-outline m:bell-ring',
  shield: 'shield m:shield m:shield-home',
  'shield-check': 'm:shield-check',
  newspaper: 'news m:newspaper',
  settings: 'gear m:cog m:cog-outline',
  trash: 'trash m:trash-can-outline m:delete-outline m:delete m:trash-can',
  'trash-off': 'm:delete-alert-outline m:delete-empty',
  pencil: 'pencil m:pencil',
  'refresh-cw': 'refresh m:refresh m:update m:sync',
  cloud: 'background m:cloud m:weather-cloudy',
  'panel-top': 'header',
  'layout-grid': 'pages',
  monitor: 'screen desktop m:monitor m:monitor-shimmer m:desktop-tower-monitor',
  plug: 'connections plug m:power-plug m:power-socket-us',
  puzzle: 'plugins m:puzzle',
  'sliders-horizontal': 'system m:tune',
  palette: 'look m:palette',
  play: 'play m:play',
  pause: 'pause m:pause',
  'skip-back': 'prev m:skip-previous',
  'skip-forward': 'next m:skip-next',
  square: 'm:stop',
  'chevron-right': 'chevron m:chevron-right',
  'arrow-left': 'back m:arrow-left',
  lock: 'lock m:lock m:lock-outline m:lock-alert',
  'lock-open': 'm:lock-open-variant m:lock-open m:lock-open-outline',
  'door-open': 'm:door-open',
  'door-closed': 'm:door-closed m:door',
  fan: 'm:fan m:ceiling-fan m:air-filter',
  droplet: 'm:water m:water-outline',
  'droplet-off': 'm:water-off',
  droplets: 'm:water-percent m:air-humidifier',
  'toggle-right': 'switch m:toggle-switch m:toggle-switch-variant m:toggle-switch-outline',
  'toggle-left': 'm:toggle-switch-off m:toggle-switch-variant-off m:toggle-switch-off-outline',
  power: 'm:power',
  flame: 'm:fire m:gas-burner',
  snowflake: 'm:snowflake m:snowflake-alert',
  tv: 'tv m:television m:television-classic',
  cast: 'm:cast',
  battery: 'm:battery-outline',
  'battery-full': 'm:battery m:battery-90 m:battery-80 m:battery-70',
  'battery-medium': 'm:battery-60 m:battery-50 m:battery-40',
  'battery-low': 'm:battery-30 m:battery-20 m:battery-10',
  'battery-exclamation-point': 'm:battery-alert m:battery-alert-variant-outline m:battery-unknown',
  'battery-charging': 'm:battery-charging m:battery-sync-outline m:battery-charging-20 m:battery-charging-60',
  wifi: 'm:wifi m:wifi-star',
  'wifi-off': 'm:wifi-off',
  router: 'm:router-network m:router-wireless',
  network: 'network m:lan-connect m:lan-check m:lan',
  unplug: 'm:lan-disconnect',
  'hard-drive': 'm:harddisk',
  cpu: 'm:chip m:cpu-64-bit m:raspberry-pi',
  'memory-stick': 'm:memory',
  gauge: 'm:gauge m:speedometer',
  package: 'm:package-variant-closed m:package-variant',
  'package-open': 'm:package-up',
  'package-check': 'm:package-variant-closed-check',
  'package-x': 'm:package-variant-closed-remove',
  truck: 'm:truck-delivery-outline m:truck-delivery m:truck',
  'washing-machine': 'm:washing-machine m:tumble-dryer',
  speaker: 'speaker m:speaker m:record-player m:audio-video',
  'robot-vacuum': 'm:robot-vacuum m:robot-vacuum-alert m:robot-vacuum-off m:robot-vacuum-variant',
  bot: 'm:robot m:robot-outline',
  'scroll-text': 'm:script-text m:script-text-outline',
  pointer: 'm:gesture-tap-button m:gesture-tap m:radiobox-marked',
  clock: 'm:clock-outline m:clock m:clock-time-eight-outline',
  'alarm-clock': 'm:alarm',
  timer: 'm:timer-outline m:timer',
  check: 'ok m:check',
  'check-check': 'm:check-all',
  'circle-check': 'm:check-circle-outline m:check-circle',
  x: 'x m:close',
  moon: 'm:sleep m:power-sleep m:weather-night m:moon-waning-crescent',
  sun: 'm:brightness-5 m:white-balance-sunny m:brightness-auto m:brightness-6 m:weather-sunny',
  sunrise: 'm:weather-sunset-up',
  'cloud-sun': 'm:weather-partly-cloudy',
  'person-walking': 'm:walk m:motion-sensor m:hiking m:run',
  vibrate: 'm:vibrate',
  blinds: 'm:window-shutter m:blinds m:window-shutter-open m:curtains',
  fence: 'm:gate m:gate-open',
  'house-arrow-left': 'm:home-import-outline',
  'house-arrow-right': 'm:home-export-outline',
  container: 'm:docker',
  download: 'm:download m:download-network-outline',
  upload: 'm:upload',
  'shopping-cart': 'm:cart-outline m:cart',
  map: 'm:map m:floor-plan',
  'map-pin': 'm:map-marker-path m:map-marker',
  'mail-exclamation-point': 'm:email-alert-outline',
  megaphone: 'm:bullhorn m:bullhorn-outline',
  smartphone: 'phone m:cellphone m:cellphone-wireless m:cellphone-marker',
  tablet: 'tablet m:tablet',
  laptop: 'laptop m:laptop',
  'gamepad-2': 'console m:gamepad-variant',
  'triangle-exclamation-point': 'm:alert m:alert-outline',
  'shower-head': 'm:shower m:shower-head',
  bath: 'm:bathtub m:bathtub-outline',
  'lamp-desk': 'm:desk m:desk-lamp',
  'lamp-wall-down': 'm:outdoor-lamp m:wall-sconce m:coach-lamp',
  wrench: 'm:tools m:hammer-wrench',
  theater: 'm:theater',
  database: 'm:database',
  'volume-1': 'm:volume-minus',
  'volume-2': 'm:volume-high m:volume-plus',
  'volume-x': 'm:volume-mute m:volume-off',
  rewind: 'm:rewind m:rewind-10',
  'fast-forward': 'm:fast-forward m:fast-forward-30',
  trophy: 'trophy m:trophy',
  'paw-print': 'm:paw',
  heart: 'm:heart m:heart-pulse',
  eye: 'm:eye',
  signal: 'm:signal',
  'flower-2': 'm:flower-tulip',
  'monitor-smartphone': 'other',
  ban: 'ban m:cancel',
  'cooking-pot': 'm:stove m:pot-steam',
  microwave: 'm:microwave',
  refrigerator: 'm:fridge m:fridge-outline',
  'bluetooth-off': 'm:bluetooth-off',
  bluetooth: 'm:bluetooth m:bluetooth-connect',
  'stairs-arrow-up-right': 'm:stairs-up m:stairs',
  'stairs-arrow-down-left': 'm:stairs-down',
  shuffle: 'm:shuffle m:shuffle-disabled',
  repeat: 'm:repeat',
  'repeat-off': 'm:repeat-off',
  'alarm-clock-plus': 'm:alarm-plus',
  mic: 'm:microphone',
  'mic-off': 'm:microphone-off',
  calculator: 'm:calculator',
  hash: 'm:counter m:numeric-10',
  list: 'm:format-list-bulleted',
  dumbbell: 'm:dumbbell',
  sunset: 'm:weather-sunset-down m:weather-sunset',
  'cloud-rain': 'm:weather-rainy',
  printer: 'printer m:printer',
  watch: 'watch m:watch',
  radio: 'sensor',
  'house-wifi': 'm:home-assistant m:home-automation',
};

const HOUSE = 'M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const BOX = 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z';
const GARAGE = 'M3 21V9.5a2 2 0 0 1 1.1-1.8l7-3.4a2 2 0 0 1 1.8 0l7 3.4A2 2 0 0 1 21 9.5V21';
const ONE = 'M10.5 11 12.5 9.5V17';
const TWO = 'M10 11.3a2 2 0 1 1 3.4 1.5L10 17h4';
const BEE = 'M10 9.5v7.5h2.3a1.9 1.9 0 0 0 0-3.8H10h2a1.85 1.85 0 0 0 0-3.7z';
const up = (d) => d.replace(/^M([\d.]+) ([\d.]+)/, (_, x, y) => `M${x} ${+y - 1.25}`);
/** drawn here, in the same style: Lucide has none of these */
const OWN = {
  [HOUSE + ONE]: 'homeFloor1 m:home-floor-1',
  [HOUSE + TWO]: 'homeFloor2 m:home-floor-2',
  [HOUSE + BEE]: 'floorB m:home-floor-b',
  [BOX + 'M10.5 9.75 12.5 8.25V15.75']: 'floor1',
  [BOX + up(TWO)]: 'floor2',
  [GARAGE + 'M7 21v-8h10v8M7 17h10']: 'm:garage m:garage-variant',
  [GARAGE + 'M7 13h10M7 15.5h10']: 'm:garage-open m:garage-open-variant',
  'M12 2.5s6.5 6.6 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 9.1 12 2.5 12 2.5zM12 10v3.5M12 16.5h.01': 'm:water-alert m:water-alert-outline',
  'M3 5h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 21h8M10.5 8.5v5l4-2.5z': 'm:television-play',
  'M9 18V5l12-2v13M3 18a3 3 0 1 0 6 0a3 3 0 1 0-6 0zM15 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0z': 'note m:music m:music-note',
  'M5 3h14v18H5zM12 3v18M5 12h14': 'm:window-closed m:window-closed-variant',
  'M5 21V3h14v18M5 3l5 3v12l-5 3M3 21h18': 'm:window-open m:window-open-variant',
};

const n = (v) => +(+v).toFixed(3);
const round = (cx, cy, rx, ry) =>
  `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`;
const pts = (p) => 'M' + p.trim().split(/[\s,]+/).map(Number).join(' ');
function toPath([tag, a]) {
  switch (tag) {
    case 'path':
      // a path may open with a relative m: absolute here, as parts are joined;
      // numbers after its first pair are relative lines
      return a.d
        .replace(/^m\s*(-?(?:\d*\.\d+|\d+))[\s,]*(-?(?:\d*\.\d+|\d+))(?=[\s,]*[-.\d])/, 'M$1 $2l')
        .replace(/^m/, 'M');
    case 'circle':
      return round(+a.cx, +a.cy, +a.r, +a.r);
    case 'ellipse':
      return round(+a.cx, +a.cy, +a.rx, +a.ry);
    case 'line':
      return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
    case 'polyline':
      return pts(a.points);
    case 'polygon':
      return pts(a.points) + 'z';
    case 'rect': {
      const [x, y, w, h] = [+(a.x ?? 0), +(a.y ?? 0), +a.width, +a.height];
      const r = Math.min(+(a.rx ?? a.ry ?? 0), w / 2, h / 2);
      const c = (dx, dy) => (r ? `a${r} ${r} 0 0 1 ${dx} ${dy}` : '');
      return `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}${c(r, r)}v${n(h - 2 * r)}${c(-r, r)}h${n(2 * r - w)}${c(-r, -r)}v${n(2 * r - h)}${c(r, -r)}z`;
    }
    default:
      throw new Error(`no path for <${tag}>`);
  }
}

const out = new Map();
const add = (names, d) => {
  for (const name of names.split(' ')) {
    if (out.has(name)) throw new Error(`${name} is there twice`);
    out.set(name, d);
  }
};
for (const [icon, names] of Object.entries(LUCIDE)) {
  if (!nodes[icon]) throw new Error(`Lucide has no ${icon}`);
  add(names, nodes[icon].map(toPath).join(''));
}
for (const [d, names] of Object.entries(OWN)) add(names, d);

const paths = [...new Set(out.values())];
writeFileSync(
  new URL('../src/lib/lineIcons.ts', import.meta.url),
  `/*
 * Made by scripts/line-icons.mjs, not by hand. Thin outline icons, one path
 * each, drawn with a stroke (components/Glyph.tsx).
 * Drawings from Lucide, https://lucide.dev, ISC License:
 * Copyright (c) Lucide Icons and Contributors; parts from Feather, MIT
 * License, Copyright (c) Cole Bemis. The house with a floor, garage, window,
 * leak and playing TV icons are haview's own.
 */
const P = [
${paths.map((d) => `  '${d}',`).join('\n')}
];

/** haview's icon names, and Home Assistant's with 'm:' for 'mdi:' → P */
const NAMES: Record<string, number> = {
${[...out].map(([k, d]) => `  '${k}': ${paths.indexOf(d)},`).join('\n')}
};

export function lineIcon(name: string): string | undefined {
  return P[NAMES[name.replace(/^mdi:/, 'm:')]];
}
`,
);
console.log(out.size, 'names,', paths.length, 'drawings');
