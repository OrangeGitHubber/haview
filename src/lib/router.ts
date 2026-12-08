import { signal } from '@preact/signals';

/**
 * Hash routing over settings-defined page ids. The raw hash is exposed as-is;
 * Shell resolves it against settings.pages (falling back to the first page),
 * so this module needs no knowledge of which pages exist.
 */

function routeFromHash(): string {
  return location.hash.replace(/^#\/?/, '');
}

export const currentRoute = signal<string>(routeFromHash());

export function navigate(id: string): void {
  location.hash = `#/${id}`;
}

window.addEventListener('hashchange', () => {
  currentRoute.value = routeFromHash();
});

/** The page part of a route: `floor-main/kitchen` → `floor-main`. */
export function pageOfRoute(route: string): string {
  const i = route.indexOf('/');
  return i < 0 ? route : route.slice(0, i);
}

/** What follows the page id (a floor tab's room), or '' for none. */
export function subOfRoute(route: string): string {
  const i = route.indexOf('/');
  return i < 0 ? '' : decodeURIComponent(route.slice(i + 1));
}
