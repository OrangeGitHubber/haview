/**
 * A picture for a device on the network, from UniFi's own device catalogue
 * (the pictures UniFi shows in its client list). In this order:
 *   1. the device picked by hand in UniFi (client → "Device type")
 *   2. a model number in the name (e.g. "HS103") that matches exactly one entry
 *   3. UniFi's automatic guess, but only when it agrees with the device's own
 *      name or network-card maker: it often takes laptops for smoke detectors
 * Otherwise no picture; the tile then shows its symbol for the device type.
 * The pictures come from Ubiquiti's public site; the browser loads them there.
 */

const SITE = 'https://static.ui.com/fingerprint';
export const pictureUrl = (id) => `${SITE}/0/${id}_101x101.png`;

/** UniFi's catalogue: id → name */
let known = new Map();

/** fill the catalogue from GET /proxy/network/v2/api/fingerprint_devices/0 */
export function setKnownDevices(list) {
  const next = new Map();
  for (const [id, d] of Object.entries(list || {}))
    if (/^\d{1,9}$/.test(id) && typeof d?.name === 'string' && d.name.trim()) next.set(id, d.name.trim());
  known = next;
}
export const catalogueSize = () => known.size;

/* rough kinds, only used to check that UniFi's guess fits the name; the same
   rules as EnvView's deviceIcons.ts. First match wins. */
const RULES = [
  [/\b(ipad|tablet|kindle)\b|\btab[-_ ]?s\d|-tab-/i, 'tablet'],
  [/iphone|\bpixel\b|\bgalaxy (s|z|a|note)\s?\d|android|\bphone\b|\bmi-\d+t/i, 'phone'],
  [/laptop|macbook|chromebook|notebook|thinkpad/i, 'laptop'],
  [/playstation|\bps[345]\b|xbox|nintendo/i, 'console'],
  [/printer|laserjet|officejet|deskjet|\bepson\b/i, 'printer'],
  [/unraid|server|\bnas\b|\bvm\b|virtual machine|container|home ?assistant$|raspberry|\bpi\b/i, 'server'],
  [/\bcam(era)?\b|doorbell|\bg[3-6][- ](pro|instant|flex|dome|bullet|ptz)|g4[- ]?(dome|bullet)|bullet|\bdome\b/i, 'camera'],
  [/apple ?watch|\bwatch\b|wear ?os/i, 'watch'],
  [/remote|harmony/i, 'remote'],
  [/ecobee|thermostat|\bnest learning/i, 'thermostat'],
  [/\bhs1\d\d|\bkp1\d\d|\bep\d\d|\bplug\b|outlet/i, 'plug'],
  [/\bhs2\d\d|\bks2\d\d|wall switch|way switch|light switch|dimmer/i, 'switch'],
  [/\bkl\d{2,3}|\blights?\b|\bbulb\b|\blamp\b|\bhue\b|\bwled\b|light ?strip/i, 'light'],
  [/fire ?(tv|stick)|firestick|\btv\b|shield|\broku\b|chromecast|bravia|projector|blu-?ray/i, 'tv'],
  [/\becho\b|sonos|homepod|\bdot\b|speaker|voice assistant|receiver|soundbar|\bav[mr]\b/i, 'speaker'],
  [/\block\b|deadbolt/i, 'lock'],
  [/sensor|smoke|\bkidde\b|detector|\bmeter\b/i, 'sensor'],
  [/\btesla\b|\bcar\b|charger\b/i, 'car'],
  [/desktop|\bimac\b|\bpc\b|workstation|mac ?(mini|studio|pro)\b/i, 'desktop'],
  [/access point|\brouter\b|\bgateway\b|\bbridge\b|\bhub\b/i, 'network'],
];
const kindOf = (name) => RULES.find(([re]) => re.test(name))?.[1];

/** words that say nothing about which device it is */
const VAGUE = /^(smart|home|device|light|lights|generic|wifi|wi-fi|with|unknown|series|system|switch|plug|bulb)$/;

/** does UniFi's guess share its maker or model with what the device says itself? */
function agrees(guess, own) {
  return guess
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .some((w) => w.length >= 4 && !VAGUE.test(w) && own.includes(w));
}

/** a model number such as HS103 in the name leads to exactly that device */
function byModel(names) {
  for (const n of names) {
    const model = /\b[a-z]{2}\d{3}[a-z]?\b/i.exec(n)?.[0].toLowerCase();
    if (!model) continue;
    for (const [id, name] of known)
      if (name.toLowerCase().split(/[^a-z0-9]+/).includes(model)) return id;
  }
  return undefined;
}

const num = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/**
 * clues: { name, hostname, maker (network-card maker, UniFi "oui"),
 *          guess (dev_id), picked (dev_id_override) }
 * → picture address, or null
 */
export function pictureOf(clues) {
  const names = [clues.name, clues.hostname].filter((n) => typeof n === 'string' && n.trim());
  const picked = num(clues.picked);
  if (picked) return pictureUrl(picked);
  if (known.size === 0) return null;
  const model = byModel(names);
  if (model) return pictureUrl(model);
  const guessId = num(clues.guess);
  const guess = guessId ? known.get(String(guessId)) : undefined;
  if (!guess) return null;
  const named = names.map(kindOf).find(Boolean);
  const guessed = kindOf(guess);
  const fits = named
    ? guessed === named || (!guessed && agrees(guess, names.join(' ').toLowerCase()))
    : agrees(guess, [...names, clues.maker || ''].join(' ').toLowerCase());
  return fits ? pictureUrl(guessId) : null;
}
