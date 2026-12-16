# News ticker

A tile (Add → **News ticker**) that scrolls headlines sideways in one line. Default size: the full-width strip (`bar`).

## How it works

- **Server** (`server/news.mjs`, `/news/*`): fetches the feeds for the browser (most news sites block in-page reading), caches each one for the tile's refresh time (5–180 min), and keeps the last good copy when a site is down.
  - `/news/feed?url=` RSS, Atom and RDF; `/news/youtube?channel=` (link, @handle or UC id); `/news/fx` (frankfurter.dev, ECB rates); `/news/crypto` (CoinGecko); `/news/nws` (api.weather.gov alerts; no point = HA's home location).
  - Only public http(s) addresses: the resolved IP is checked when the socket connects (redirects included), so a feed address can't reach the LAN, HA or the container. 3 MB / 20 s limit.
- **Widget** (`src/elements/NewsTicker.tsx`): CSS transform slide (two copies, -50%), speed in px/s, so a longer line takes longer, not faster. New headlines are swapped in at the end of a loop. Tap = pause + story with a QR code.
- **Settings** (`NewsTickerOptionsEditor.tsx`, catalog in `newsCatalog.ts`): speed, direction, order (mix / by category / newest), label (source / category / both / none), time, refresh, max age, headlines per source, hidden words, text size; categories (name, colour, order, show on this tile); sources (on/off, order, category, per-source limits); 37 ready-made sources; your own of 8 kinds with a Test button.

## Sources without their own feed

AP, Reuters, News24 and CISA have no usable feed (none, or they block feed readers), so their catalog entries are Google News searches (`site:apnews.com`). Google News searches get `when:2d` unless the words already have a `when:`.
