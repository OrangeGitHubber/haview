/**
 * What is different between two versions of a dashboard, in words for the
 * change history (history.mjs): "Added card Birthdays (Calendar) on Main",
 * "Resized card … 2×2 → 4×2", "Changed settings of card …: text size 80 → 100".
 * Works on the plain JSON the screens save, so anything it doesn't know by
 * name still gets a line.
 */

/** the titles of src/grid/elements.ts, short; a type not listed shows its own name */
const CARD = {
  entity: 'Entity',
  media: 'Media player',
  camera: 'Cameras',
  clock: 'Clock',
  weather: 'Weather',
  alerts: 'Alert ribbon',
  graph: 'History graph',
  presence: 'Family presence',
  calendar: 'Calendar',
  traffic: 'Network traffic',
  recentlyAdded: 'Recently added',
  assignments: 'School assignments',
  systemAlerts: 'System alerts',
  energy: 'Energy use',
  thermostat: 'Thermostats',
  vacuums: 'Robot vacuums',
  server: 'Server',
  news: 'News ticker',
  timeline: 'House timeline',
  headsup: 'Heads-up',
  actions: 'Action buttons',
  popup: 'Collection',
};

/** tile footprints of src/grid/tiles.ts */
const TILE = {
  s: '1×1',
  m: '2×1',
  l: '2×2',
  w: '4×1',
  line: 'thin strip',
  bar: 'strip',
  xl: '4×2',
  x8: '8×2',
  full: 'full width',
};

/** settings whose own name says too little */
const LABEL = {
  entityId: 'entity',
  fontScale: 'text size',
  showTitles: 'card titles',
  showRefresh: 'refresh button',
  checkUpdates: 'update banner',
  nightDim: 'night dimming',
  nightDimStart: 'night dimming from',
  nightDimEnd: 'night dimming until',
  nightDimAmount: 'night dimming strength',
  nightDimResume: 'night dimming pause after a touch',
  uiScale: 'display size',
  navWidth: 'navigation width',
  navStyle: 'navigation',
  navStatus: 'status under page names',
  freeze: 'freeze warning',
  look: 'style',
  lookBg: 'page background',
  lookBlur: 'background blur',
  lookPhotos: 'background photos',
  stateCards: 'state colours on cards',
  shapes: 'panel shapes',
  cardLayout: 'entity card layout',
  historyStrip: '24 hour strip',
  devicePopup: 'device popup',
  glassBlur: 'glass strength',
  floorTabs: 'floor tabs',
  returnHomeMinutes: 'back to the main page after (min)',
  idleDebug: 'debug overlay',
  weatherLook: 'weather effects',
  waterAlarm: 'water alarm',
  waterSensors: 'water alarm sensors',
  waterAlertEntity: 'water alert entity',
  packageAlarm: 'package alarm',
  internetAlarm: 'internet alarm',
  internetEntity: 'internet alarm entity',
  dryerAlarm: 'dryer alarm',
  dryerEntity: 'dryer alarm entity',
  packageEntity: 'package alarm entity',
  doorCam: 'camera pop-ups',
  presence: 'family',
  calendars: 'calendars',
  fitHeight: 'fit height',
  backgroundGlass: 'background glass',
  deviceLabels: 'device names',
  recentDays: 'recent days',
  hideUnidentified: 'hide unidentified',
  maxCards: 'cards per room',
  motionHold: 'motion shown for (s)',
  alertStyle: 'pill style',
  sharedAlerts: 'shared pills',
  usenet: 'Usenet pill',
  plex: 'Plex pills',
  battery: 'battery pill',
  batteryNew: 'new batteries pill',
  garage: 'garage pill',
  vacuums: 'vacuums pill',
  vacuumBin: 'vacuum bin pill',
  dryer: 'dryer pill',
  packages: 'packages pill',
  locks: 'locks pill',
  lights: 'lights pill',
  open: 'doors pill',
  systemAlerts: 'alert bell',
  tap: 'a tap opens',
  detail: 'big view',
};

const OP = { on: 'is on', off: 'is off', gt: 'above', lt: 'below', eq: 'is', ne: 'is not' };

/** its value is never written down, only that it changed */
const PRIVATE = /token|secret|password|passwd|api.?key|url|email/i;
const ENTITY = /^[a-z_]+\.[a-z0-9_]+$/;

const MAX_LINES = 60;
const MAX_SETTINGS = 8;

const clean = (s, n) =>
  String(s ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim()
    .slice(0, n);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isPlain = (v) => v === null || v === undefined || ['string', 'number', 'boolean'].includes(typeof v);
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const keysOf = (a, b) => [...new Set([...Object.keys(isMap(a) ? a : {}), ...Object.keys(isMap(b) ? b : {})])];
const list = (v) => (Array.isArray(v) ? v : []);
const first = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const some = (words, n = 3) =>
  words.length > n ? `${words.slice(0, n).join(', ')} and ${words.length - n} more` : words.join(', ');

/** "showGraded" → "show graded" */
const label = (k) =>
  Object.hasOwn(LABEL, k)
    ? LABEL[k]
    : clean(k, 60)
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .toLowerCase()
        .replace(/\bcolor\b/g, 'colour');

const nameOf = (v, names) => clean((Object.hasOwn(names, v) && names[v]) || v, 50);
const show = (v, names) =>
  v === true
    ? 'on'
    : v === false
      ? 'off'
      : v === undefined || v === null || v === ''
        ? 'default'
        : nameOf(v, names);

/** one setting, before and after → "text size 80 → 100", "cameras: added Garage" */
function setting(k, x, y, names) {
  const l = label(k);
  if (isPlain(x) && isPlain(y)) return PRIVATE.test(k) ? `${l} changed` : `${l} ${show(x, names)} → ${show(y, names)}`;
  const words = (v) => v === undefined || v === null || (Array.isArray(v) && v.every((i) => typeof i === 'string' || typeof i === 'number'));
  if (words(x) && words(y) && (x || y) && !PRIVATE.test(k)) {
    const [a, b] = [list(x), list(y)];
    const plus = b.filter((i) => !a.includes(i)).map((i) => nameOf(i, names));
    const minus = a.filter((i) => !b.includes(i)).map((i) => nameOf(i, names));
    // bare numbers (app ids) say nothing: count those
    const say = (v) => (v.every((i) => /^\d+$/.test(i)) ? String(v.length) : some(v));
    const parts = [plus.length ? `added ${say(plus)}` : '', minus.length ? `removed ${say(minus)}` : ''].filter(Boolean);
    return `${l}: ${parts.length ? parts.join(', ') : 'put in another order'}`;
  }
  if (Array.isArray(y) && y.length && [...list(x), ...y].every((i) => isMap(i) && i.id !== undefined)) {
    const say = (v) => some(v.map((i) => nameOf(i.name || i.title || i.label || i.entityId || i.entity || 'one', names)));
    const was = new Map(list(x).map((i) => [i.id, i]));
    const plus = y.filter((i) => !was.has(i.id));
    const minus = list(x).filter((i) => !y.some((j) => j.id === i.id));
    const edited = y.filter((i) => was.has(i.id) && !same(was.get(i.id), i));
    const parts = [
      plus.length ? `added ${say(plus)}` : '',
      minus.length ? `removed ${say(minus)}` : '',
      edited.length ? `changed ${say(edited)}` : '',
    ].filter(Boolean);
    return `${l}: ${parts.length ? parts.join(', ') : 'put in another order'}`;
  }
  return `${l} changed`;
}

/** all settings that differ in a set of them, as one text ('' = none) */
function settingsOf(a, b, names, skip = []) {
  const ks = keysOf(a, b).filter((k) => !skip.includes(k) && !same(a?.[k], b?.[k]));
  const out = ks.slice(0, MAX_SETTINGS).map((k) => setting(k, a?.[k], b?.[k], names));
  if (ks.length > out.length) out.push(`${ks.length - out.length} more`);
  return out.join('; ');
}

function cardName(e, names) {
  const o = isMap(e.options) ? e.options : {};
  const kind = Object.hasOwn(CARD, e.type) ? CARD[e.type] : first(label(e.type));
  const own = clean(o.title, 50) || clean(o.name, 50);
  const one = typeof o.entityId === 'string' && o.entityId ? nameOf(o.entityId, names) : '';
  const name = own || one;
  if (!name || name.toLowerCase() === kind.toLowerCase()) return kind;
  // most cards are plain entity cards: their name is enough
  return e.type === 'entity' ? name : `${name} (${kind})`;
}

const tileName = (t) => {
  if (!t) return '';
  if (Object.hasOwn(TILE, t)) return TILE[t];
  return clean(t, 20).replace('x', '×');
};

/** ids that changed place, as few as explain it: what isn't in the longest run still in order */
function movedIds(a, b) {
  const A = a.filter((id) => b.includes(id));
  const B = b.filter((id) => a.includes(id));
  if (same(A, B)) return [];
  const n = A.length;
  const L = Array.from({ length: n + 1 }, () => new Array(n + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const kept = new Set();
  for (let i = 0, j = 0; i < n && j < n; ) {
    if (A[i] === B[j]) {
      kept.add(A[i]);
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return B.filter((id) => !kept.has(id));
}

/** the cards of one page */
function cards(was, page, names) {
  const out = [];
  const on = `on ${clean(page.title, 50) || 'a page'}`;
  const ea = list(was.elements);
  const eb = list(page.elements);
  const old = new Map(ea.map((e) => [e.id, e]));
  const now = new Set(eb.map((e) => e.id));
  for (const e of eb) if (!old.has(e.id)) out.push(`Added card ${cardName(e, names)} ${on}`);
  for (const e of ea) if (!now.has(e.id)) out.push(`Removed card ${cardName(e, names)} ${on}`);

  const tiles = page.layout === 'tiles';
  // another layout gives every card another place and size: the page's own line says so
  const compare = (was.layout ?? '') === (page.layout ?? '');
  const resized = [];
  const moved = [];
  for (const e of eb) {
    const o = old.get(e.id);
    if (!o) continue;
    const s = settingsOf(o.options, e.options, names);
    // a new name: say which card it was
    if (s) out.push(`Changed settings of card ${cardName(o, names)} ${on}: ${s}`);
    if (!compare) continue;
    if (tiles ? o.tile !== e.tile : o.w !== e.w || o.h !== e.h) {
      const [f, t] = tiles ? [tileName(o.tile), tileName(e.tile)] : [`${o.w}×${o.h}`, `${e.w}×${e.h}`];
      resized.push({ e, text: `Resized card ${cardName(e, names)} ${on}${f && t ? `: ${f} → ${t}` : t ? ` to ${t}` : ''}` });
    } else if (!tiles && (o.x !== e.x || o.y !== e.y)) moved.push(e);
  }
  if (compare && tiles) {
    const ids = movedIds(ea.map((e) => e.id), eb.map((e) => e.id));
    moved.push(...eb.filter((e) => ids.includes(e.id)));
  }
  if (resized.length > 8) out.push(`Resized ${resized.length} cards ${on}: ${some(resized.map((r) => cardName(r.e, names)), 8)}`);
  else out.push(...resized.map((r) => r.text));
  // cards make room for each other, so a few names are enough
  if (moved.length > 3) out.push(`Moved ${moved.length} cards ${on}: ${some(moved.map((e) => cardName(e, names)))}`);
  else out.push(...moved.map((e) => `Moved card ${cardName(e, names)} ${on}`));
  return out;
}

function pages(a, b, names) {
  const out = [];
  for (const p of a) if (!b.some((x) => x.id === p.id)) out.push(`Removed page ${clean(p.title, 50)}`);
  for (const p of b) {
    const was = a.find((x) => x.id === p.id);
    const title = clean(p.title, 50);
    if (!was) {
      const has = list(p.elements).map((e) => cardName(e, names));
      out.push(`Added page ${title}${has.length ? ` with ${some(has, 6)}` : ''}`);
      continue;
    }
    if (was.title !== p.title) out.push(`Renamed page ${clean(was.title, 50)} to ${title}`);
    out.push(...cards(was, p, names));
    const s = settingsOf(was, p, names, ['id', 'title', 'elements']);
    if (s) out.push(`Changed page ${title}: ${s}`);
  }
  const moved = movedIds(a.map((p) => p.id), b.map((p) => p.id));
  if (moved.length)
    out.push(`Moved page ${some(moved.map((id) => clean(b.find((p) => p.id === id)?.title, 50)))} in the navigation`);
  return out;
}

/** one floor tab: which devices it shows, its rooms, its look */
function floor(name, a, b, names) {
  const out = [];
  const diff = (k, plus, minus) => {
    const [x, y] = [list(a?.[k]), list(b?.[k])];
    const on = y.filter((i) => !x.includes(i)).map((i) => nameOf(i, names));
    const off = x.filter((i) => !y.includes(i)).map((i) => nameOf(i, names));
    if (on.length) out.push(`${plus} ${some(on)} on floor ${name}`);
    if (off.length) out.push(`${minus} ${some(off)} on floor ${name}`);
    if (!on.length && !off.length && !same(x, y)) out.push(`Put ${k === 'pinnedEntities' ? 'chosen cards' : 'rooms'} in another order on floor ${name}`);
  };
  diff('pinnedEntities', 'Added card', 'Removed card');
  diff('hiddenEntities', 'Hid card', 'Showed card');
  diff('hiddenAreas', 'Hid room', 'Showed room');
  if (!same(list(a?.areaOrder), list(b?.areaOrder))) out.push(`Put rooms in another order on floor ${name}`);
  const photos = keysOf(a?.areaPhotos, b?.areaPhotos).filter((k) => !same(a?.areaPhotos?.[k], b?.areaPhotos?.[k]));
  if (photos.length) out.push(`Changed the room photo of ${some(photos.map((k) => label(k)))}`);
  const s = settingsOf(a, b, names, ['pinnedEntities', 'hiddenEntities', 'hiddenAreas', 'areaOrder', 'areaPhotos']);
  if (s) out.push(`Changed floor ${name}: ${s}`);
  return out;
}

/** header pills with a rule of their own ("Freezer above 10") */
export function describePills(a, b, names = {}) {
  const out = [];
  const text = (r) => {
    const v = r.value === undefined || r.value === '' ? '' : ` ${clean(r.value, 30)}`;
    return `${nameOf(r.entityId, names)} (${OP[r.op] ?? clean(r.op, 10)}${v})`;
  };
  const [x, y] = [list(a), list(b)];
  for (const r of y) {
    const was = x.find((i) => i.id === r.id);
    if (!was) out.push(`Added header pill ${text(r)}`);
    else if (!same(was, r)) out.push(`Changed header pill ${text(was)} to ${text(r)}`);
  }
  for (const r of x) if (!y.some((i) => i.id === r.id)) out.push(`Removed header pill ${text(r)}`);
  const moved = movedIds(x.map((r) => r.id), y.map((r) => r.id));
  if (moved.length) out.push('Put the header pills in another order');
  return out;
}

/** A screen saves every setting it knows, so one the old version didn't have
    came with an update of haview: nobody changed it by hand. Header weather is
    the exception, it is only there once somebody sets it. */
const isNew = (was, k) => isMap(was) && was[k] === undefined && k !== 'weather';

/**
 * Two versions of a dashboard profile → lines that say what is different.
 * names: entity id → the name in Home Assistant; a haview nickname wins.
 */
export function describeProfile(a, b, known = {}) {
  const names = { ...known, ...(a?.entityNames ?? {}), ...(b?.entityNames ?? {}) };
  const out = pages(list(a?.pages), list(b?.pages), names);

  const floors = {};
  for (const p of [...list(a?.pages), ...list(b?.pages)])
    if (p.floorId) floors[p.floorId] = clean(p.title || p.floorName, 50);
  for (const id of keysOf(a?.floorOptions, b?.floorOptions))
    out.push(...floor(floors[id] ?? label(id), a?.floorOptions?.[id], b?.floorOptions?.[id], names));

  for (const id of keysOf(a?.entityNames, b?.entityNames)) {
    const [x, y] = [a?.entityNames?.[id], b?.entityNames?.[id]];
    if (same(x, y)) continue;
    const was = clean(x || known[id] || id, 50);
    out.push(y ? `Renamed ${was} to ${clean(y, 50)}` : `Removed the nickname ${was}`);
  }

  out.push(...describePills(a?.header?.alerts, b?.header?.alerts, names));
  const newPills = keysOf(a?.header, b?.header).filter((k) => isNew(a?.header, k));
  const head = settingsOf(a?.header, b?.header, names, ['alerts', ...newPills]);
  if (head) out.push(`Changed the header: ${head}`);

  for (const id of keysOf(a?.plugins, b?.plugins)) {
    const [x, y] = [a?.plugins?.[id], b?.plugins?.[id]];
    if (!!x?.on !== !!y?.on) out.push(`Switched plugin ${label(id)} ${y?.on ? 'on' : 'off'}`);
    const s = settingsOf(x?.options, y?.options, names);
    if (s) out.push(`Changed plugin ${label(id)}: ${s}`);
  }

  for (const k of keysOf(a, b)) {
    if (['pages', 'version', 'floorOptions', 'entityNames', 'header', 'plugins'].includes(k) || isNew(a, k)) continue;
    const [x, y] = [a?.[k], b?.[k]];
    if (same(x, y)) continue;
    if ((isMap(x) || isMap(y)) && (isMap(x) || isPlain(x)) && (isMap(y) || isPlain(y)))
      out.push(`Changed ${label(k)}: ${settingsOf(x, y, names) || 'reset'}`);
    else out.push(`Changed ${setting(k, x, y, names)}`);
  }
  const added = [
    ...newPills.map((k) => [k, b.header[k]]),
    ...keysOf(a, b).filter((k) => isNew(a, k) && k !== 'header' && k !== 'version').map((k) => [k, b[k]]),
  ].map(([k, v]) => (isPlain(v) && !PRIVATE.test(k) ? `${label(k)} ${show(v, names)}` : label(k)));
  if (added.length) out.push(`New since the last haview update: ${some(added, 6)}`);
  return out.length > MAX_LINES ? [...out.slice(0, MAX_LINES - 1), `${out.length - MAX_LINES + 1} more changes`] : out;
}

/** the entity ids two versions differ in: the ones worth looking up a name for */
export function entitiesIn(a, b) {
  const out = new Set();
  const walk = (x, y) => {
    if (same(x, y)) return;
    for (const v of [x, y]) if (typeof v === 'string' && ENTITY.test(v)) out.add(v);
    if (Array.isArray(x) || Array.isArray(y)) {
      // items matched by id where they have one
      const key = (i) => (isMap(i) && i.id !== undefined ? `#${i.id}` : JSON.stringify(i));
      const [mx, my] = [new Map(list(x).map((i) => [key(i), i])), new Map(list(y).map((i) => [key(i), i]))];
      for (const k of new Set([...mx.keys(), ...my.keys()])) walk(mx.get(k), my.get(k));
    } else if (isMap(x) || isMap(y)) {
      // a changed card is called by its entity, changed or not
      for (const v of [x, y]) if (typeof v?.entityId === 'string' && ENTITY.test(v.entityId)) out.add(v.entityId);
      for (const v of [x, y]) if (typeof v?.options?.entityId === 'string' && ENTITY.test(v.options.entityId)) out.add(v.options.entityId);
      for (const k of keysOf(x, y)) {
        if (ENTITY.test(k) && !same(x?.[k], y?.[k])) out.add(k);
        walk(x?.[k], y?.[k]);
      }
    }
  };
  walk(a, b);
  return [...out];
}
