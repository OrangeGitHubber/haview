/**
 * The addresses haview is opened at: PUBLIC_URL, one or more, separated by
 * commas. The first is the main one (used in messages and webhook addresses).
 *
 * An address may have a path, e.g. https://haview.example.com/test, so a second
 * haview can live behind the same name as the first. The proxy in front sends
 * that path here unchanged; it is taken off before the routes look at it.
 *
 * Which address a request came in on is only ever picked from this list. The
 * Host header helps to choose, it is never used to build an address.
 */
const LIST = String(process.env.PUBLIC_URL || '')
  .split(',')
  .map((a) => a.trim())
  .filter(Boolean)
  .map((a) => {
    try {
      const u = new URL(a);
      const base = u.pathname.replace(/\/+$/, '');
      return { url: u.origin + base, origin: u.origin, host: u.host, hostname: u.hostname, base };
    } catch {
      console.warn('PUBLIC_URL: not an address, skipped');
      return null;
    }
  })
  .filter(Boolean);

const NONE = { url: '', origin: 'http://localhost', host: 'localhost', hostname: 'localhost', base: '' };

export const hasAddress = () => LIST.length > 0;
export const mainAddress = () => LIST[0] ?? NONE;

const under = (path, base) => path === base || path.startsWith(base + '/');

/**
 * Call once per request, before anything reads req.url: sets req.address (one
 * of the list) and req.base (the path taken off req.url, '' for none).
 * → false when the address needs its closing slash first ("/test" → "/test/";
 *   without it the page's own files would be looked up one level too high)
 */
export function takeAddress(req) {
  const url = req.url || '/';
  const path = url.split('?')[0];
  const host = String(req.headers.host || '').toLowerCase();
  const withPath = LIST.filter((a) => a.base && under(path, a.base)).sort((a, b) => b.base.length - a.base.length);
  const hit = withPath.find((a) => a.host === host) ?? withPath[0];
  if (hit) {
    req.address = hit;
    req.base = hit.base;
    if (path === hit.base) return false;
    req.url = url.slice(hit.base.length);
    return true;
  }
  const plain = LIST.filter((a) => !a.base);
  req.address = plain.find((a) => a.host === host) ?? plain[0] ?? mainAddress();
  req.base = '';
  return true;
}
