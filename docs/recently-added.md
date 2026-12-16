# Recently added (Plex) widget

Shows the movies and episodes Plex added in the last 24 hours (setting: 6 h to 7 days), as posters, newest first. Several new episodes of one show are one poster with a count. Tap a poster for details (summary, or the list of new episodes). When nothing is new the widget takes no space (setting: or say "Nothing new").

## Setup (optional)

Open **Settings → Connections → Plex**, fill it in and press **Check and save**
([Connections](connections.md)). The page explains each field.

Or, as before, on the haview container (Unraid → Docker → haview → Edit); container
variables win over Settings:

| Variable | Example | Notes |
|---|---|---|
| `PLEX_URL` | `http://192.168.1.20:32400` | Plex Media Server address as seen from the haview container |
| `PLEX_TOKEN` | (your X-Plex-Token) | or `PLEX_TOKEN_FILE=/data/secrets/plex_token` |

Without them the widget says how to set it up. The token stays on the server: the browser only calls `/plex/recent` and `/plex/thumb`.

## How it works

- `server/plex.mjs`: lists the movie and TV libraries (`/library/sections`), then the newest 60 items of each (`type=1` movies, `type=4` episodes, `sort=addedAt:desc`), cached 2 minutes. `/plex/thumb` only passes Plex artwork paths (`/library/metadata/<n>/thumb|art/<n>`) to Plex's photo transcoder.
- `src/elements/RecentlyAdded.tsx`: polls every 5 minutes, re-checks the window every minute. The last list is kept in memory, so it shows at once after a page switch; on a first load the card holds its place with "Loading…". Tile sizes: large (2x2: exactly two posters across, each filling the height, the rest scroll sideways), strip (4x1), full-width strip, extra large, full width. A short row switches to small posters with the text beside them (container query on the row height).

## Getting a Plex token

Plex Web → any movie → ⋯ → Get Info → View XML: the URL ends in `X-Plex-Token=…`.
