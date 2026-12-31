import type { HeaderOptions } from './settings';
import type { GridElement } from '../grid/types';

/** the house pills, by their switch in the header options */
export const PILLS = [
  ['lights', 'Lights on'],
  ['locks', 'Unlocked locks'],
  ['open', 'Doors and windows open'],
  ['garage', 'Garage door open'],
  ['vacuums', 'Robot vacuum needs help'],
  ['vacuumBin', 'Robot vacuum bin full'],
  ['dryer', 'Dryer'],
  ['battery', 'Low batteries'],
  ['batteryNew', 'New batteries?'],
  ['packages', 'Packages on the way'],
  ['plex', 'Plex'],
  ['usenet', 'Usenet data low'],
  ['systemAlerts', 'System alerts'],
] as const;

export const ruleKey = (id: string) => `rule-${id}`;
export const groupKey = (id: string) => `lg-${id}`;

/** the header options with only the wanted pills on; `all` also switches on
    wanted ones the header itself has off */
export function pickPills(
  h: HeaderOptions,
  want: (key: string) => boolean,
  all = false,
): HeaderOptions {
  const next = { ...h, lightGroups: h.lightGroups.filter((g) => want(groupKey(g.id))) };
  for (const [key] of PILLS) next[key] = (all || h[key]) && want(key);
  return next;
}

export interface HeadsUpOptions {
  title?: string;
  /** pills left out (PILLS keys, ruleKey, groupKey, 'water') */
  off?: string[];
  /** the header keeps showing them too on this page */
  both?: boolean;
}

export const headsUpShows = (o: HeadsUpOptions, key: string): boolean =>
  !(Array.isArray(o.off) && o.off.includes(key));

/** pills the header leaves to the Heads-up cards of a page; none = undefined */
export function pillsOnCards(elements: GridElement[]): ((key: string) => boolean) | undefined {
  const cards = elements
    .filter((e) => e.type === 'headsup')
    .map((e) => (e.options ?? {}) as HeadsUpOptions)
    .filter((o) => !o.both);
  return cards.length ? (key) => cards.some((o) => headsUpShows(o, key)) : undefined;
}
