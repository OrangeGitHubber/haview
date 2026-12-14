/**
 * Device type → icon for the traffic tile.
 *
 * The type comes from, in order: the user's choice in the tile settings, the
 * device's name ("Emma's iPhone", "Noah's desktop", "Office Fire TV"…), then
 * UniFi's fingerprint. Names go before the fingerprint because most clients
 * have no fingerprint, and UniFi puts laptops, desktops and even e-readers in
 * one "computer" family.
 *
 * Icon paths are inlined from @mdi/js: importing them pulls the whole 2.8 MB
 * icon set into the tile.
 */

export type DeviceType = 'phone' | 'tablet' | 'laptop' | 'desktop' | 'tv' | 'console' | 'speaker' | 'server' | 'other';

export const DEVICE_TYPES: { id: DeviceType; label: string; icon: string }[] = [
  { id: 'phone', label: 'Phone', icon: 'M17,19H7V5H17M17,1H7C5.89,1 5,1.89 5,3V21A2,2 0 0,0 7,23H17A2,2 0 0,0 19,21V3C19,1.89 18.1,1 17,1Z' },
  { id: 'tablet', label: 'Tablet', icon: 'M19,18H5V6H19M21,4H3C1.89,4 1,4.89 1,6V18A2,2 0 0,0 3,20H21A2,2 0 0,0 23,18V6C23,4.89 22.1,4 21,4Z' },
  { id: 'laptop', label: 'Laptop', icon: 'M4,6H20V16H4M20,18A2,2 0 0,0 22,16V6C22,4.89 21.1,4 20,4H4C2.89,4 2,4.89 2,6V16A2,2 0 0,0 4,18H0V20H24V18H20Z' },
  { id: 'desktop', label: 'Desktop', icon: 'M21,16H3V4H21M21,2H3C1.89,2 1,2.89 1,4V16A2,2 0 0,0 3,18H10V20H8V22H16V20H14V18H21A2,2 0 0,0 23,16V4C23,2.89 22.1,2 21,2Z' },
  { id: 'tv', label: 'TV / streamer', icon: 'M21,17H3V5H21M21,3H3A2,2 0 0,0 1,5V17A2,2 0 0,0 3,19H8V21H16V19H21A2,2 0 0,0 23,17V5A2,2 0 0,0 21,3Z' },
  { id: 'console', label: 'Game console', icon: 'M6,9H8V11H10V13H8V15H6V13H4V11H6V9M18.5,9A1.5,1.5 0 0,1 20,10.5A1.5,1.5 0 0,1 18.5,12A1.5,1.5 0 0,1 17,10.5A1.5,1.5 0 0,1 18.5,9M15.5,12A1.5,1.5 0 0,1 17,13.5A1.5,1.5 0 0,1 15.5,15A1.5,1.5 0 0,1 14,13.5A1.5,1.5 0 0,1 15.5,12M17,5A7,7 0 0,1 24,12A7,7 0 0,1 17,19C15.04,19 13.27,18.2 12,16.9C10.73,18.2 8.96,19 7,19A7,7 0 0,1 0,12A7,7 0 0,1 7,5H17M7,7A5,5 0 0,0 2,12A5,5 0 0,0 7,17C8.64,17 10.09,16.21 11,15H13C13.91,16.21 15.36,17 17,17A5,5 0 0,0 22,12A5,5 0 0,0 17,7H7Z' },
  { id: 'speaker', label: 'Speaker', icon: 'M12,12A3,3 0 0,0 9,15A3,3 0 0,0 12,18A3,3 0 0,0 15,15A3,3 0 0,0 12,12M12,20A5,5 0 0,1 7,15A5,5 0 0,1 12,10A5,5 0 0,1 17,15A5,5 0 0,1 12,20M12,4A2,2 0 0,1 14,6A2,2 0 0,1 12,8C10.89,8 10,7.1 10,6C10,4.89 10.89,4 12,4M17,2H7C5.89,2 5,2.89 5,4V20A2,2 0 0,0 7,22H17A2,2 0 0,0 19,20V4C19,2.89 18.1,2 17,2Z' },
  { id: 'server', label: 'Server / VM', icon: 'M4,1H20A1,1 0 0,1 21,2V6A1,1 0 0,1 20,7H4A1,1 0 0,1 3,6V2A1,1 0 0,1 4,1M4,9H20A1,1 0 0,1 21,10V14A1,1 0 0,1 20,15H4A1,1 0 0,1 3,14V10A1,1 0 0,1 4,9M4,17H20A1,1 0 0,1 21,18V22A1,1 0 0,1 20,23H4A1,1 0 0,1 3,22V18A1,1 0 0,1 4,17M9,5H10V3H9V5M9,13H10V11H9V13M9,21H10V19H9V21M5,3V5H7V3H5M5,11V13H7V11H5M5,19V21H7V19H5Z' },
  { id: 'other', label: 'Other', icon: 'M3 6H21V4H3C1.9 4 1 4.9 1 6V18C1 19.1 1.9 20 3 20H7V18H3V6M13 12H9V13.78C8.39 14.33 8 15.11 8 16C8 16.89 8.39 17.67 9 18.22V20H13V18.22C13.61 17.67 14 16.88 14 16S13.61 14.33 13 13.78V12M11 17.5C10.17 17.5 9.5 16.83 9.5 16S10.17 14.5 11 14.5 12.5 15.17 12.5 16 11.83 17.5 11 17.5M22 8H16C15.5 8 15 8.5 15 9V19C15 19.5 15.5 20 16 20H22C22.5 20 23 19.5 23 19V9C23 8.5 22.5 8 22 8M21 18H17V10H21V18Z' },
];

const BY_ID = new Map(DEVICE_TYPES.map((t) => [t.id, t]));

export function deviceTypeInfo(t: DeviceType) {
  return BY_ID.get(t) ?? BY_ID.get('other')!;
}

export function isDeviceType(v: unknown): v is DeviceType {
  return typeof v === 'string' && BY_ID.has(v as DeviceType);
}

/* first match wins, so the more specific words come first */
const NAME_RULES: [RegExp, DeviceType][] = [
  [/\b(ipad|tablet|kindle)\b|\btab[-_ ]?s\d|-tab-/i, 'tablet'],
  [/iphone|\bpixel\b|\bgalaxy\b|android|\bphone\b/i, 'phone'],
  [/laptop|macbook|chromebook|notebook|thinkpad/i, 'laptop'],
  [/playstation|\bps[345]\b|xbox|nintendo/i, 'console'],
  // "switch" alone is a Nintendo Switch, not a Kasa / wall / 3-way light switch
  [/^(?!.*(kasa|light|wall|way|dimmer|\bhs\d)).*\bswitch\b/i, 'console'],
  [/fire ?(tv|stick)|firestick|\btv\b|shield|\broku\b|apple ?tv|chromecast|bravia|\bplex\b/i, 'tv'],
  [/\becho\b|sonos|homepod|\bdot\b|speaker/i, 'speaker'],
  [/desktop|\bimac\b|\bpc\b|workstation|mac ?(mini|studio|pro)\b/i, 'desktop'],
  [/unraid|server|\bnas\b|\bvm\b|container|home ?assistant|pentest|bustergroen/i, 'server'],
];

/** UniFi fingerprint ids seen on this network (family:category or family) */
function fromFingerprint(fam = 0, cat = 0): DeviceType | null {
  if (!fam && !cat) return null;
  if (fam === 9) return 'phone';
  if (fam === 22 || cat === 44) return 'tablet';
  if (cat === 17 || fam === 2) return 'console';
  if (cat === 47 || cat === 50 || cat === 61 || cat === 31 || fam === 26) return 'tv';
  if (fam === 18) return 'speaker';
  if (fam === 13) return 'desktop';
  return null;
}

export function guessDeviceType(
  names: (string | undefined)[],
  fp?: { fam?: number; cat?: number },
  fallback: DeviceType = 'other',
): DeviceType {
  for (const n of names) {
    if (!n) continue;
    for (const [re, t] of NAME_RULES) if (re.test(n)) return t;
  }
  return fromFingerprint(fp?.fam, fp?.cat) ?? fallback;
}
