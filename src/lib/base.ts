/**
 * haview can be opened under a path (https://haview.example.com/test/), next to
 * another haview at the same name. BASE is that path, '' when there is none.
 */
export const BASE = location.pathname.replace(/\/[^/]*$/, '');

/** a path on the haview server, as the browser has to ask for it */
export const at = (path: string): string =>
  BASE && path.startsWith('/') && !path.startsWith('//') ? BASE + path : path;

/** a localStorage key: the other haview at this name keeps its own */
export const storageKey = (key: string): string => (BASE ? `${key}@${BASE}` : key);
