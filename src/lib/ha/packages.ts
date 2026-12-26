import { callService } from 'home-assistant-js-websocket';
import { getConnection } from './connection';
import { useEntity } from './entities';

/**
 * Packages on the way, from Home Assistant.
 *
 * A Google Apps Script in each person's Gmail sends that mailbox's packages
 * to HA; HA's package packages/packages.yaml (docs/packages.md) merges the
 * lists into sensor.packages_on_the_way and decides what is late, due today
 * or too old to show. haview only reads that sensor, and hides a package
 * with script.package_hide.
 */
export const PACKAGES_SENSOR = 'sensor.packages_on_the_way';
export const HIDE_SCRIPT = 'package_hide';

export const GROUPS = ['late', 'today', 'coming', 'delivered'] as const;
export type PackageGroup = (typeof GROUPS)[number];

export interface ShippedPackage {
  key: string;
  group: PackageGroup;
  /** the carrier has it in the van today */
  out: boolean;
  shop: string;
  /** "Office Products, Bedding" or "Order 12345" */
  what: string;
  /** the name on the label, else whose mailbox it came from */
  who: string;
  /** promised day, YYYY-MM-DD ('' = not known) */
  eta: string;
  /** "2 PM – 6 PM" */
  window: string;
  carrier: string;
  /** the number to type in at the carrier ('' = none) */
  track: string;
  /** the carrier's own tracking page ('' = none) */
  url: string;
  doneAt: Date | null;
}

export interface Packages {
  items: ShippedPackage[];
  /** mailboxes that stopped sending: the list may be out of date */
  quiet: { person: string; since: Date }[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const date = (v: unknown): Date | null => {
  const d = str(v) ? new Date(str(v)) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const objects = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((p) => !!p && typeof p === 'object') : [];

export function parsePackages(attrs: Record<string, unknown>): Packages {
  const items = objects(attrs.packages)
    .filter((p) => str(p.key) && GROUPS.includes(p.group as PackageGroup))
    .map((p) => ({
      key: str(p.key),
      group: p.group as PackageGroup,
      out: p.status === 'out',
      shop: str(p.shop) || 'Package',
      what: str(p.what),
      who: str(p.to) || str(p.person),
      eta: /^\d{4}-\d\d-\d\d$/.test(str(p.eta)) ? str(p.eta) : '',
      window: str(p.window),
      carrier: str(p.carrier),
      // AMZ-… is our own key for a shipment, not a number Amazon knows
      track: str(p.track).startsWith('AMZ-') ? '' : str(p.track),
      url: /^https:\/\//.test(str(p.url)) ? str(p.url) : '',
      doneAt: date(p.done),
    }))
    // soonest first; without a promised day at the end
    .sort(
      (a, b) =>
        GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) ||
        (a.eta || '9').localeCompare(b.eta || '9') ||
        a.shop.localeCompare(b.shop),
    );
  const quiet = objects(attrs.quiet_feeds)
    .map((q) => ({ person: str(q.person), since: date(q.since) }))
    .filter((q): q is { person: string; since: Date } => !!q.since);
  return { items, quiet };
}

/** nothing when HA has no such sensor */
export function usePackages(): Packages {
  const s = useEntity(PACKAGES_SENSOR).value;
  return s ? parsePackages(s.attributes) : { items: [], quiet: [] };
}

/** take one package off the list on every screen; the email is not touched */
export async function hidePackage(p: ShippedPackage): Promise<void> {
  await callService(await getConnection(), 'script', HIDE_SCRIPT, { key: p.key });
}
