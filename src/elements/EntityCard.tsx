import { Glyph } from '../components/Glyph';
import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { callSvc } from '../lib/ha/service';
import { helpOf } from '../lib/ha/vacuumHelp';
import { hasExtraControls } from './lightCaps';
import { GraphPopup } from './GraphPopup';
import { Sparkline } from './Sparkline';
import { NameDialog } from './NameDialog';
import { displayName, haName, nicknameOf } from '../lib/names';
import { useLongPress } from '../lib/useLongPress';
import { useFitTitle } from '../lib/useFitTitle';
import { MdiIcon } from '../components/MdiIcon';
import { domainIconNames } from '../lib/entityIcons';
import { fontScaleOf } from '../lib/fontSizePresets';
import type { ElementProps } from '../grid/elements';
import { isLightSwitch } from '../lib/lightish';
import { useArtwork } from './MediaCard';
import { settings } from '../lib/settings';
import { HistoryStrip } from '../components/HistoryStrip';
import { PopupFor } from './PopupFor';
import { currentOf, deg, modeLabel, targetText } from './thermostatModel';
import { historySpan, kindColor, momentText, namedIcon, reading, roomName } from './roomFace';
import styles from './elements.module.css';
import face from './roomFace.module.css';

/** Card glyphs (24x24 Material paths). */
const GLYPHS: Record<string, string> = {
  light:
    'M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z',
  switch:
    'M13 3h-2v10h2V3zm4.83 2.17l-1.42 1.42C17.99 7.86 19 9.81 19 12c0 3.87-3.13 7-7 7s-7-3.13-7-7c0-2.19 1.01-4.14 2.58-5.41L6.17 5.17C4.23 6.82 3 9.26 3 12c0 4.97 4.03 9 9 9s9-4.03 9-9c0-2.74-1.23-5.18-3.17-6.83z',
  scene:
    'M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
  script: 'M8 5v14l11-7z',
  media_player:
    'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
  climate:
    'M15 13V5c0-1.66-1.34-3-3-3S9 3.34 9 5v8c-1.21.91-2 2.37-2 4 0 2.76 2.24 5 5 5s5-2.24 5-5c0-1.63-.79-3.09-2-4zm-4-8c0-.55.45-1 1-1s1 .45 1 1h-1v1h1v2h-1v1h1v2h-2V5z',
};
GLYPHS.input_boolean = GLYPHS.switch;
GLYPHS.button = GLYPHS.switch;

const LOCK_CLOSED =
  'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z';
const LOCK_OPEN =
  'M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2z';

const CHEVRON = 'M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z';

/** a tap on the card already opens their popup, so no extra › button */
const TAP_OPENS = new Set(['climate', 'media_player', 'vacuum']);
const TOGGLE_DOMAINS = new Set(['light', 'switch', 'input_boolean']);
const ACTIVATE: Record<string, [string, string]> = {
  scene: ['scene', 'turn_on'],
  script: ['script', 'turn_on'],
  button: ['button', 'press'],
};

/** the name cards show: the profile's nickname, else HA's name */
export function friendlyName(entity: HassEntity): string {
  return displayName(entity, entity.entity_id);
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Default mdi icon names per domain/state, approximating HA's own defaults.
 * Ordered fallback chains guard against renamed icons across mdi versions.
 */
function defaultIconNames(domain: string, entity: HassEntity): string[] {
  const on = entity.state === 'on';
  const dc = entity.attributes.device_class;
  switch (domain) {
    case 'light':
      return on ? ['mdi:lightbulb-on', 'mdi:lightbulb'] : ['mdi:lightbulb'];
    case 'switch':
    case 'input_boolean':
      return on
        ? ['mdi:toggle-switch-variant', 'mdi:toggle-switch']
        : ['mdi:toggle-switch-variant-off', 'mdi:toggle-switch-off'];
    case 'lock':
      return entity.state === 'locked' ? ['mdi:lock'] : ['mdi:lock-open-variant', 'mdi:lock-open'];
    case 'scene':
      return ['mdi:palette'];
    case 'script':
      return ['mdi:script-text'];
    case 'button':
      return ['mdi:gesture-tap-button', 'mdi:radiobox-marked'];
    case 'media_player':
      return ['mdi:speaker'];
    case 'climate':
      return ['mdi:thermostat'];
    case 'cover': {
      const open = entity.state === 'open' || entity.state === 'opening';
      if (dc === 'garage' || dc === 'garage_door') {
        return open
          ? ['mdi:garage-open-variant', 'mdi:garage-open']
          : ['mdi:garage-variant', 'mdi:garage'];
      }
      if (dc === 'door') return open ? ['mdi:door-open'] : ['mdi:door-closed'];
      if (dc === 'gate') return open ? ['mdi:gate-open'] : ['mdi:gate'];
      return ['mdi:window-shutter'];
    }
    case 'fan':
      return ['mdi:fan'];
    case 'sensor':
      if (dc === 'temperature') return ['mdi:thermometer'];
      if (dc === 'humidity') return ['mdi:water-percent'];
      if (dc === 'power') return ['mdi:flash'];
      if (dc === 'energy') return ['mdi:lightning-bolt'];
      if (dc === 'battery') return ['mdi:battery'];
      if (dc === 'illuminance') return ['mdi:brightness-5'];
      return [];
    case 'binary_sensor':
      if (dc === 'garage_door' || dc === 'garage')
        return on
          ? ['mdi:garage-open-variant', 'mdi:garage-open']
          : ['mdi:garage-variant', 'mdi:garage'];
      if (dc === 'gate') return on ? ['mdi:gate-open'] : ['mdi:gate'];
      if (dc === 'door') return on ? ['mdi:door-open'] : ['mdi:door-closed'];
      if (dc === 'window')
        return on ? ['mdi:window-open-variant', 'mdi:window-open'] : ['mdi:window-closed-variant', 'mdi:window-closed'];
      if (dc === 'motion') return ['mdi:motion-sensor'];
      // e.g. a garage door tilt sensor's "Garage door Vibration": not a door
      if (dc === 'vibration') return ['mdi:vibrate'];
      if (dc === 'moisture') return ['mdi:water-alert'];
      return [];
    default:
      return [];
  }
}

/** HA "shown as" (device_class) → human on/off wording. */
const BINARY_DC_TEXT: Record<string, [string, string]> = {
  door: ['Open', 'Closed'],
  window: ['Open', 'Closed'],
  garage_door: ['Open', 'Closed'],
  opening: ['Open', 'Closed'],
  lock: ['Unlocked', 'Locked'],
  motion: ['Motion', 'Clear'],
  occupancy: ['Occupied', 'Clear'],
  presence: ['Home', 'Away'],
  moisture: ['Wet', 'Dry'],
  plug: ['Plugged in', 'Unplugged'],
  connectivity: ['Connected', 'Disconnected'],
};

const DURATION_SECONDS: Record<string, number> = {
  ms: 0.001,
  s: 1,
  min: 60,
  h: 3600,
  d: 86400,
};

/** a duration sensor (unit s / min / h …) in the largest unit that reads well:
 *  1525727 s → "17.7 d", 5400 s → "1.5 h" */
export function durationText(state: string, unit: unknown): string | null {
  const per = typeof unit === 'string' ? DURATION_SECONDS[unit] : undefined;
  const n = Number(state);
  if (!per || state === '' || !Number.isFinite(n)) return null;
  const sec = n * per;
  const abs = Math.abs(sec);
  // small values are already fine as they are
  if (abs < 120 && per >= 1) return null;
  const [div, u] =
    abs >= 86400 * 2 ? [86400, 'd'] : abs >= 7200 ? [3600, 'h'] : abs >= 120 ? [60, 'min'] : [1, 's'];
  const v = sec / div;
  return `${v.toFixed(Math.abs(v) < 10 ? 1 : 0).replace(/\.0$/, '')} ${u}`;
}

export function stateText(entity: HassEntity): string {
  const { state } = entity;
  if (state === 'unavailable') return 'Unavailable';
  if (state === 'unknown') return '—';
  // a moment (a used scene, a pressed button, "next alarm"): never the raw
  // "2026-12-15T20:00:00+00:00"
  const moment = momentText(entity);
  if (moment) return moment;
  const domain = entity.entity_id.split('.')[0];
  if (domain === 'binary_sensor' && (state === 'on' || state === 'off')) {
    const dc = entity.attributes.device_class;
    const map = typeof dc === 'string' ? BINARY_DC_TEXT[dc] : undefined;
    if (map) return state === 'on' ? map[0] : map[1];
  }
  const unit = entity.attributes.unit_of_measurement;
  const dur = durationText(state, unit);
  if (dur) return dur;
  if (typeof unit === 'string' && unit) return `${state} ${unit}`;
  if (state === 'on') return 'On';
  if (state === 'off') return 'Off';
  return cap(state.replace(/_/g, ' '));
}

/** binary_sensor classes where "on" is something to look at (red) */
const ALERT_DC = new Set([
  'door',
  'window',
  'garage_door',
  'opening',
  'lock',
  'moisture',
  'smoke',
  'gas',
  'carbon_monoxide',
  'problem',
  'safety',
  'tamper',
  'vibration',
  'battery',
]);
const MOTION_DC = new Set(['motion', 'occupancy', 'presence', 'sound']);

export type StateTone = 'on' | 'off' | 'safe' | 'alert' | 'heat' | 'cool' | 'motion';

/**
 * Which state colour a card takes (null = none). On and off follow the
 * look's accent (bright when on, a faint shade when off); only states with a
 * meaning of their own get a fixed colour: green locked, red open, unlocked
 * or a warning, orange heating, blue cooling, yellow motion.
 */
export function stateTone(entity: HassEntity): StateTone | null {
  const { state } = entity;
  if (state === 'unavailable' || state === 'unknown') return null;
  const domain = entity.entity_id.split('.')[0];
  const dc = entity.attributes.device_class;
  switch (domain) {
    case 'light':
    case 'switch':
    case 'input_boolean':
    case 'fan':
    case 'siren':
      return state === 'on' ? 'on' : state === 'off' ? 'off' : null;
    case 'lock':
      return state === 'locked' ? 'safe' : state === 'locking' ? null : 'alert';
    case 'binary_sensor':
      if (state === 'off') return 'off';
      if (state !== 'on') return null;
      if (typeof dc === 'string' && ALERT_DC.has(dc)) return 'alert';
      if (typeof dc === 'string' && MOTION_DC.has(dc)) return 'motion';
      // routine "on" (connected, plugged in, running...) counts as on
      return 'on';
    case 'cover': {
      if (state === 'closed' || state === 'closing') return 'off';
      if (state !== 'open' && state !== 'opening') return null;
      // an open garage or door is worth noticing; open blinds are just on
      return dc === 'garage' || dc === 'garage_door' || dc === 'door' || dc === 'gate'
        ? 'alert'
        : 'on';
    }
    case 'climate': {
      const act = entity.attributes.hvac_action;
      if (act === 'heating' || act === 'preheating') return 'heat';
      if (act === 'cooling') return 'cool';
      if (typeof act === 'string') return 'off';
      return state === 'heat' ? 'heat' : state === 'cool' ? 'cool' : 'off';
    }
    case 'media_player':
      return state === 'playing' ? 'on' : 'off';
    case 'vacuum':
      return helpOf(entity) ? 'alert' : state === 'cleaning' ? 'on' : 'off';
    case 'alarm_control_panel':
      return state === 'triggered' ? 'alert' : state.startsWith('armed') ? 'safe' : null;
    default:
      return null;
  }
}

/** The icon a card shows for this entity (HA's own, then a state-aware guess). */
export function entityIcon(entity: HassEntity): { names: string[]; fallbackPath?: string } {
  const domain = entity.entity_id.split('.')[0];
  const haIcon = typeof entity.attributes.icon === 'string' ? [entity.attributes.icon] : [];
  const names = [...haIcon, ...defaultIconNames(domain, entity), ...domainIconNames(entity.entity_id)];
  const fallbackPath =
    domain === 'lock' ? (entity.state === 'locked' ? LOCK_CLOSED : LOCK_OPEN) : GLYPHS[domain];
  return { names, fallbackPath };
}

export default function EntityCard({ element, editing }: ElementProps) {
  const rawId = element.options?.entityId;
  const entityId = typeof rawId === 'string' ? rawId : '';
  const entity = useEntity(entityId).value;
  const [naming, setNaming] = useState(false);
  const [graph, setGraph] = useState(false);
  const [devicePop, setDevicePop] = useState(false);
  // hold a card to give it a nickname (not while the page is being edited)
  const press = useLongPress(entityId && !editing ? () => setNaming(true) : null);
  const [flash, setFlash] = useState(false);
  // options.confirmOpen: unlocking a lock or opening a cover asks for a second
  // tap within 4 s ("Tap again to unlock"), so a stray touch can't open a door.
  // Locking and closing stay one tap.
  const confirmOpen = element.options?.confirmOpen === true;
  const [armed, setArmed] = useState(false);
  const entState = entity?.state;
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => setArmed(false), [entState]);
  // --card-scale is read by the text classes in elements.module.css (see the
  // Text size knob in EntityOptionsEditor); when unset it defaults to 1
  const cardScale = { '--card-scale': String(fontScaleOf(element.options?.fontScale)) } as Record<
    string,
    string
  >;

  // options.room (room pages and panels): the card's richer look, with a name
  // shortened by options.headings (what is already written above the card)
  const room = element.options?.room === true;
  const headings = element.options?.headings;
  const shownName = !entity
    ? ''
    : room
      ? roomName(entity, Array.isArray(headings) ? (headings as string[]) : [])
      : friendlyName(entity);
  const playing =
    room &&
    entityId.startsWith('media_player.') &&
    (entity?.state === 'playing' || entity?.state === 'paused');
  const art = useArtwork(playing ? entity : undefined);

  const titleRef = useFitTitle<HTMLSpanElement>(shownName);
  // keyed on the raw reading: the shown text is worked out further down
  const stateRef = useFitTitle<HTMLSpanElement>(
    `${entity?.state ?? ''}${String(entity?.attributes.unit_of_measurement ?? '')}`,
    true,
  );

  if (!entityId || !entity) {
    return (
      <div class={`${styles.card} ${styles.cardDead}`} style={cardScale}>
        <span class={styles.state}>{entityId ? 'Unavailable' : 'No entity selected'}</span>
        {entityId && <span class={styles.name}>{entityId}</span>}
      </div>
    );
  }

  const domain = entityId.split('.')[0];
  const unavailable = entity.state === 'unavailable';
  const isOn = entity.state === 'on';
  const locked = entity.state === 'locked';
  const name = friendlyName(entity);
  const renamed = nicknameOf(entityId) !== undefined;

  // state-aware icon + color: the icon (not the card shade) signals state.
  // Icon source order: HA's configured icon (attributes.icon), then a
  // per-domain state-aware default, then a guaranteed domain fallback so
  // every entity (e.g. unraid sensors) shows an icon.
  const haIcon = typeof entity.attributes.icon === 'string' ? [entity.attributes.icon] : [];
  const iconNames = [
    ...haIcon,
    ...defaultIconNames(domain, entity),
    ...domainIconNames(entityId),
  ];
  let fallbackPath: string | undefined = GLYPHS[domain];
  let glyphCls = styles.glyph;
  let glyphStyle: Record<string, string> | undefined;
  const coverOpen =
    domain === 'cover' && (entity.state === 'open' || entity.state === 'opening');
  if (domain === 'lock') {
    fallbackPath = locked ? LOCK_CLOSED : LOCK_OPEN;
    glyphCls = `${styles.glyph} ${locked ? styles.glyphLocked : styles.glyphUnlocked}`;
  } else if (
    !unavailable &&
    (((TOGGLE_DOMAINS.has(domain) || domain === 'binary_sensor') && isOn) || coverOpen)
  ) {
    glyphCls = `${styles.glyph} ${styles.glyphOn}`;
    if (domain === 'light') {
      // tint the bulb with the light's actual color (HA derives rgb_color
      // for color-temp lights too, so warm/cold white shows as well)
      const rgb = entity.attributes.rgb_color;
      if (Array.isArray(rgb) && rgb.length >= 3) {
        glyphStyle = { color: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})` };
      }
    }
  }

  const hasDetails =
    domain === 'climate' ||
    domain === 'media_player' ||
    domain === 'vacuum' ||
    (domain === 'light' && hasExtraControls(entity));

  // room pages: a numeric sensor gets a 24 h line, and a tap opens its graph
  const span = room ? historySpan(entity) : null;

  let onTap: (() => void) | null = null;
  if (!unavailable) {
    if (TOGGLE_DOMAINS.has(domain)) {
      onTap = () => callSvc('homeassistant', 'toggle', undefined, { entity_id: entityId });
    } else if (domain === 'lock') {
      const busy = entity.state === 'locking' || entity.state === 'unlocking';
      onTap = () => {
        if (busy) return;
        if (locked && confirmOpen && !armed) return setArmed(true);
        setArmed(false);
        callSvc('lock', locked ? 'unlock' : 'lock', undefined, { entity_id: entityId });
      };
    } else if (domain === 'cover') {
      onTap = () => {
        if (!coverOpen && confirmOpen && !armed) return setArmed(true);
        setArmed(false);
        callSvc('cover', 'toggle', undefined, { entity_id: entityId });
      };
    } else if (ACTIVATE[domain]) {
      const [d, s] = ACTIVATE[domain];
      onTap = () => {
        setFlash(true);
        setTimeout(() => setFlash(false), 350);
        callSvc(d, s, undefined, { entity_id: entityId });
      };
    } else if (span !== null) {
      onTap = () => setGraph(true);
    } else if (hasDetails) {
      // the device popup the header pills open (a thermostat gets the
      // thermostat popup, as from the Thermostats widget)
      onTap = () => setDevicePop(true);
    }
  }

  const tone = stateTone(entity);
  // dimmable light: a bar along the bottom shows the brightness
  const bri = entity.attributes.brightness;
  const briPct =
    domain === 'light' && isOn && typeof bri === 'number'
      ? Math.max(2, Math.round((bri / 255) * 100))
      : null;
  // a coloured light tints its card with its own colour
  const rgb = entity.attributes.rgb_color;
  const toneColor =
    domain === 'light' && isOn && Array.isArray(rgb) && rgb.length >= 3
      ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
      : tone
        ? `var(--tone-${tone})`
        : undefined;
  const cardStyle = toneColor ? { ...cardScale, '--tone': toneColor } : cardScale;

  const cls = [
    styles.card,
    onTap ? styles.tappable : '',
    unavailable ? styles.cardDead : '',
    flash ? styles.flash : '',
    armed ? styles.armed : '',
  ]
    .filter(Boolean)
    .join(' ');

  // climate: show current temp big, target small
  let mainText = stateText(entity);
  let subText: string | null = null;
  if (domain === 'climate') {
    // the Thermostats widget's words: "Heat 68°", "Auto 67–74°", "Off"
    const cur = currentOf(entity);
    if (cur !== null) mainText = deg(cur);
    const target = targetText(entity);
    subText = `${modeLabel(entity.state)}${target ? ` ${target}` : ''}`;
  } else if (domain === 'media_player') {
    const title = entity.attributes.media_title;
    if (typeof title === 'string' && title) {
      mainText = title;
      subText = stateText(entity);
    }
  }

  // Domains whose state is a plain on/off (or open/closed, locked/unlocked):
  // the icon color already signals it, so don't repeat it as text. Keep
  // richer values (light brightness, sensor readings, temps, media titles).
  const ICON_STATE_DOMAINS = new Set([
    'light',
    'switch',
    'input_boolean',
    'lock',
    'binary_sensor',
    'cover',
  ]);
  // big tiles still say the state in words (an icon alone looks lost there)
  let stateWord: string | null = null;
  if (ICON_STATE_DOMAINS.has(domain) && !unavailable && entity.state !== 'unknown') {
    stateWord = stateText(entity);
    mainText = '';
    if (domain === 'light' && isOn) {
      const b = entity.attributes.brightness;
      if (typeof b === 'number') mainText = `${Math.round((b / 255) * 100)}%`;
    }
  } else if ((domain === 'scene' || domain === 'button') && !unavailable) {
    // their state is only when they were last used: the icon and the name do
    // on a small card, the words come where there is room for them
    stateWord = 'Tap to run';
    mainText = '';
  }

  // fixed decimals for numeric (temperature etc.) sensors, when configured
  const dec = element.options?.decimals;
  if (typeof dec === 'number' && domain !== 'climate') {
    const n = Number(entity.state);
    if (Number.isFinite(n)) {
      const unit = entity.attributes.unit_of_measurement;
      mainText = `${n.toFixed(Math.min(Math.max(Math.round(dec), 0), 3))}${
        typeof unit === 'string' && unit ? ` ${unit}` : ''
      }`;
    }
  }

  const popups = (
    <>
      {devicePop && <PopupFor entityId={entityId} onClose={() => setDevicePop(false)} />}
      {graph && <GraphPopup entityId={entityId} onClose={() => setGraph(false)} />}
      {naming && <NameDialog entityId={entityId} onClose={() => setNaming(false)} />}
    </>
  );

  // EnvView row layout (Settings → Look → EnvView style → Card layout): an
  // icon square, the name and one status line, and the 24 h strip under it
  const rowLayout =
    settings.value.cardLayout === 'row' && element.options?.layout !== 'classic';
  if (rowLayout) {
    const big = reading(entity);
    const icons =
      isLightSwitch(entity) && !haIcon.length
        ? [isOn ? 'mdi:lightbulb-on' : 'mdi:lightbulb', ...iconNames]
        : room
          ? [...haIcon, ...defaultIconNames(domain, entity), ...namedIcon(entity), ...iconNames]
          : iconNames;
    let line: string;
    if (unavailable) line = 'Unavailable';
    else if (domain === 'climate') line = `${mainText}${subText ? ` · ${subText}` : ''}`;
    else if (domain === 'media_player') line = subText ? `${mainText} · ${subText}` : mainText;
    else if (stateWord)
      line = `${stateWord}${domain === 'light' && isOn && mainText ? ` · ${mainText}` : ''}`;
    else if (ACTIVATE[domain]) line = 'Tap to run';
    else if (big) line = `${big.value}${big.unit ? ` ${big.unit}` : ''}`;
    else line = momentText(entity) ?? mainText ?? stateText(entity);
    const lit = tone !== null && tone !== 'off';
    return (
      <>
        <div
          class={[
            styles.card,
            styles.rowCard,
            lit ? styles.rowLit : '',
            onTap ? styles.tappable : '',
            unavailable ? styles.cardDead : '',
            flash ? styles.flash : '',
            armed ? styles.armed : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={toneColor ? { ...cardScale, '--tone': toneColor } : cardScale}
          data-tone={tone ?? undefined}
          onClick={onTap ?? undefined}
          role={onTap ? 'button' : undefined}
          aria-label={name}
          {...press}
        >
          <div class={styles.rowMain}>
            {/* the icon square opens the device popup (status, 24 h, facts) */}
            <button
              type="button"
              class={styles.rowIcon}
              onClick={(e) => {
                e.stopPropagation();
                setDevicePop(true);
              }}
              aria-label={`Details: ${name}`}
            >
              <MdiIcon names={icons} fallbackPath={fallbackPath} />
            </button>
            <span class={styles.rowText}>
              <span class={`${styles.rowName} card-title`}>
                {shownName}
                {renamed && (
                  <span class={styles.renamed} title={`Home Assistant: ${haName(entity, entityId)}`}>
                    {' '}✎
                  </span>
                )}
              </span>
              <span class={styles.rowLine}>
                {armed ? `Tap again to ${domain === 'lock' ? 'unlock' : 'open'}` : line}
              </span>
            </span>
            {hasDetails && !TAP_OPENS.has(domain) && !unavailable && (
              <button
                class={styles.rowBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setDevicePop(true);
                }}
                aria-label={`More controls: ${name}`}
              >
                <svg viewBox="0 0 24 24">
                  <Glyph name="chevron" d={CHEVRON} />
                </svg>
              </button>
            )}
            {domain === 'media_player' && !unavailable && (
              <button
                class={styles.rowBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  callSvc('media_player', 'media_play_pause', undefined, { entity_id: entityId });
                }}
                aria-label={`Play/pause: ${name}`}
              >
                <svg viewBox="0 0 24 24">
                  <path
                    d={
                      entity.state === 'playing'
                        ? 'M6 19h4V5H6v14zm8-14v14h4V5h-4z'
                        : 'M8 5v14l11-7z'
                    }
                    fill="currentColor"
                  />
                </svg>
              </button>
            )}
          </div>
          {settings.value.historyStrip === 'cards' && !unavailable && (
            <HistoryStrip entityId={entityId} class={styles.rowStrip} />
          )}
        </div>
        {popups}
      </>
    );
  }

  if (room) {
    const big = reading(entity);
    const toggles = TOGGLE_DOMAINS.has(domain);
    const on = tone !== null && tone !== 'off';
    // a switch that is really a lamp gets a bulb
    const icons =
      isLightSwitch(entity) && !haIcon.length
        ? [isOn ? 'mdi:lightbulb-on' : 'mdi:lightbulb', ...iconNames]
        : [...haIcon, ...defaultIconNames(domain, entity), ...namedIcon(entity), ...iconNames];
    const words =
      domain === 'climate' || (domain === 'media_player' && subText)
        ? domain === 'climate'
          ? subText
          : mainText
        : big
          ? null
          : ACTIVATE[domain]
            ? 'Tap to run'
            : (momentText(entity) ?? stateText(entity));
    const kind = unavailable ? 'var(--text-dim)' : (toneColor ?? kindColor(entity));
    return (
      <>
        <div
          class={[
            styles.card,
            face.face,
            on ? face.on : '',
            art ? face.hasArt : '',
            onTap ? styles.tappable : '',
            unavailable ? styles.cardDead : '',
            flash ? styles.flash : '',
            armed ? styles.armed : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ ...cardScale, ...(kind ? { '--tone': kind } : {}) }}
          data-tone={tone ?? undefined}
          onClick={onTap ?? undefined}
          role={onTap ? 'button' : undefined}
          aria-label={name}
          {...press}
        >
          {art && (
            <span
              class={face.art}
              style={{ backgroundImage: `url(${JSON.stringify(art)})` }}
              aria-hidden="true"
            />
          )}
          {span !== null && !unavailable && <Sparkline entityId={entityId} minSpan={span} />}
          <div class={face.top}>
            <span class={face.badge}>
              <MdiIcon names={icons} fallbackPath={fallbackPath} />
            </span>
            {big && (
              <span class={face.value}>
                {big.value}
                {big.unit && (
                  <span class={face.unit}> {big.unit}</span>
                )}
              </span>
            )}
            {domain === 'light' && hasDetails && !unavailable && (
              <button
                class={face.btn}
                onClick={(e) => {
                  e.stopPropagation();
                  setDevicePop(true);
                }}
                aria-label={`More controls: ${name}`}
              >
                <svg viewBox="0 0 24 24">
                  <Glyph name="chevron" d={CHEVRON} />
                </svg>
              </button>
            )}
            {domain === 'media_player' && !unavailable && (
              <button
                class={face.btn}
                onClick={(e) => {
                  e.stopPropagation();
                  callSvc('media_player', 'media_play_pause', undefined, { entity_id: entityId });
                }}
                aria-label={`Play/pause: ${name}`}
              >
                <svg viewBox="0 0 24 24">
                  <path
                    d={
                      entity.state === 'playing'
                        ? 'M6 19h4V5H6v14zm8-14v14h4V5h-4z'
                        : 'M8 5v14l11-7z'
                    }
                    fill="currentColor"
                  />
                </svg>
              </button>
            )}
            {toggles && !(domain === 'light' && hasDetails) && !unavailable && (
              <span class={face.toggle} aria-hidden="true" />
            )}
          </div>
          <div class={face.text}>
            <span ref={titleRef} class={face.name}>
              {shownName}
              {renamed && (
                <span class={styles.renamed} title={`Home Assistant: ${haName(entity, entityId)}`}>
                  {' '}✎
                </span>
              )}
            </span>
            {armed ? (
              <span class={styles.armAsk}>Tap again to {domain === 'lock' ? 'unlock' : 'open'}</span>
            ) : (
              words && (
                <span class={face.words}>
                  {words === shownName ? 'Detected' : words}
                  {toggles && isOn && mainText ? ` · ${mainText}` : ''}
                </span>
              )
            )}
          </div>
          {briPct !== null && (
            <span class={styles.briBar} aria-hidden="true">
              <span style={{ width: `${briPct}%` }} />
            </span>
          )}
        </div>
        {popups}
      </>
    );
  }

  return (
    <>
    <div
      class={cls}
      style={cardStyle}
      data-tone={tone ?? undefined}
      onClick={onTap ?? undefined}
      role={onTap ? 'button' : undefined}
      aria-label={name}
      {...press}
    >
      <span ref={titleRef} class={`${styles.name} card-title`}>
        {name}
        {renamed && (
          <span class={styles.renamed} title={`Home Assistant: ${haName(entity, entityId)}`}>
            {' '}✎
          </span>
        )}
      </span>
      <div class={styles.cardBottom}>
        {armed && (
          <span class={styles.armAsk}>
            Tap again to {domain === 'lock' ? 'unlock' : 'open'}
          </span>
        )}
        {subText && <span class={styles.sub}>{subText}</span>}
        <div class={styles.cardTop}>
          <MdiIcon
            names={iconNames}
            fallbackPath={fallbackPath}
            class={glyphCls}
            style={glyphStyle}
          />
          <span ref={stateRef} class={styles.state}>
            {mainText}
          </span>
          {stateWord && !mainText && <span class={styles.stateWord}>{stateWord}</span>}
          {stateWord && !mainText && (
            // with state colours on, small cards say the state too
            <span class={`${styles.state} ${styles.toneWord}`}>{stateWord}</span>
          )}
          {hasDetails && !TAP_OPENS.has(domain) && (
            <button
              class={styles.chevron}
              onClick={(e) => {
                e.stopPropagation();
                setDevicePop(true);
              }}
              aria-label={`More controls: ${name}`}
            >
              <svg viewBox="0 0 24 24">
                <Glyph name="chevron" d={CHEVRON} />
              </svg>
            </button>
          )}
          {domain === 'media_player' && !unavailable && (
            <button
              class={styles.chevron}
              onClick={(e) => {
                e.stopPropagation();
                callSvc('media_player', 'media_play_pause', undefined, { entity_id: entityId });
              }}
              aria-label={`Play/pause: ${name}`}
            >
              <svg viewBox="0 0 24 24">
                <path
                  d={
                    entity.state === 'playing'
                      ? 'M6 19h4V5H6v14zm8-14v14h4V5h-4z'
                      : 'M8 5v14l11-7z'
                  }
                  fill="currentColor"
                />
              </svg>
            </button>
          )}
        </div>
      </div>
      {briPct !== null && (
        <span class={styles.briBar} aria-hidden="true">
          <span style={{ width: `${briPct}%` }} />
        </span>
      )}
    </div>
    {/* outside the card div: its clicks must not bubble into onTap */}
    {popups}
    </>
  );
}
