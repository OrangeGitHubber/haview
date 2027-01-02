# haview

A fast, self-hosted dashboard for [Home Assistant](https://www.home-assistant.io/), made for
wall screens, tablets and phones.

You build your own pages from tiles, pick a look, and open the dashboard on any screen. It runs as
one small Docker container, and your Home Assistant token never leaves that container.

![haview on a wall screen: header with pills and clock, a week calendar, weather, cameras, new on
Plex and the family](docs/images/home.png)

**New here? Read the [user guide](docs/guide/README.md)**: install, every widget and pill with what
it needs in Home Assistant, the settings, and troubleshooting, with screenshots.

**Contents:** [User guide](docs/guide/README.md) · [What it can do](#what-it-can-do) ·
[Gallery](#gallery) · [EnvView plugin](#plugin-envview) · [Install](#install) ·
[Optional extras](#optional-extras) · [How it works](#how-it-works) · [Development](#development)

## What it can do

**Pages you lay out yourself**

- Tap ✎ on a page, then add, drag and resize tiles. Pages use ready-made tile sizes or a free
  24-column grid.
- Any Home Assistant entity can be a card: lights with brightness and colour, thermostats, locks,
  covers, media players, scenes, sensors and more.
- Widgets: clock, weather, calendar, family presence, cameras, history graphs, media player,
  thermostats, energy use, alert ribbon, and collections (a group of cards behind one tile). All of
  them are in the [gallery](#gallery).
- A **server card** per machine (Unraid, a UniFi gateway, a Raspberry Pi, a VM): dials, trends,
  drive bays and container dots from its Home Assistant sensors ([more](docs/server-card.md)).
- A **robot vacuums** card: battery, state, start, pause, send home, rooms and the last 7 days
  ([more](docs/guide/3-widgets.md#robot-vacuums)).
- **Floor tabs** turn your Home Assistant floors and areas into room cards and room pages by
  themselves ([more](docs/floor-tabs.md)).

**Useful at a glance**

- A page header with clock, weather, and pills for lights on, unlocked locks, open doors and your
  own alert rules ([more](docs/page-header.md)).
- A water leak alarm that takes over the whole screen until someone clears it
  ([more](docs/water-alarm.md)), and an alarm for packages at the door.
  A pill for the running dryer and a banner when it is done ([more](docs/dryer.md)).

**Looks**

- Fifteen looks, light, dark or automatic, your own accent colour, and background photos that change
  with the time of day.
- Looks and animated backgrounds can follow the weather ([more](docs/weather-looks.md)).
- Settings → Look asks two things: the style (haview or EnvView shapes) and the colours (one look,
  or follow the weather), with a line saying what is showing now.
- An optional EnvView style: flat panels, row cards with a 24-hour strip, a details popup, an
  attention bar with buttons that act, and floors as groups, each part its own setting
  ([more](docs/envview-style.md)).

**Made for screens that are always on**

- Night dimming, a screensaver, an on-screen keyboard, and a return to the main page by itself.
- Reconnects by itself after a Home Assistant restart or a network drop.
- **Profiles**: save several complete layouts on the server and choose one per screen.

**Plugins**

- Extra pages that show another app. The first one is EnvView, described below.

## Gallery

Every widget, in a few of its sizes and settings. Each picture is one page with the same widget
several times; the names link to how to set it up. The house, the people and the numbers are made up.

### Whole pages

| | |
| --- | --- |
| ![A floor as room cards](docs/images/floor-rooms.png)<br>A floor from Home Assistant, as room cards | ![A room page](docs/images/room-page.png)<br>A room page, made by itself |
| ![A Media page](docs/images/media-page.png)<br>New on Plex, system alerts and the player | ![Energy use](docs/images/energy.png)<br>Where the power goes |
| ![The EnvView page](docs/images/envview-page.png)<br>Servers and apps, with the EnvView plugin | ![The EnvView style](docs/images/envview-style.png)<br>The EnvView style |

### Looks

The same tiles in nine of the fifteen [looks](docs/guide/5-settings.md#look):

![The same tiles in nine looks: Midnight glass, Classic, Warm dusk, Daylight, EnvView, EnvView light, Sunny, Rain and Storm](docs/images/ex-looks.png)

Graphite, with the Round style and its outline icons:

![Cards in the Round style with the Graphite look](docs/images/ex-round.png)

### Around the house

**[Device cards](docs/guide/3-widgets.md#device-cards)**: one per Home Assistant entity. The colour says the state: on, locked, open, heating, motion.

![Device cards for lights, locks, covers, motion, a thermostat, sensors and a speaker](docs/images/ex-cards.png)

**[Thermostats](docs/guide/3-widgets.md#thermostats)**: one or more on a card, with the last 24 hours and the room sensors.

![Thermostat cards: two on one card with room sensors, one cooling, two small ones](docs/images/ex-thermostats.png)

**[Robot vacuums](docs/guide/3-widgets.md#robot-vacuums)**: battery, what it is doing, what it needs, and its buttons.

![Robot vacuum cards: a list of three, single cards, and one with the last 7 days](docs/images/ex-vacuums.png)

**[Cameras](docs/guide/3-widgets.md#cameras)**: one or several per tile. Tap for live video.

![Camera tiles with three, one and two cameras](docs/images/ex-cameras.png)

**[History graph](docs/guide/3-widgets.md#history-graph)**: any number sensor, from 3 hours to 7 days, as a graph or a small tile.

![History graphs in five sizes](docs/images/ex-graph.png)

**[Energy use](docs/guide/3-widgets.md#energy-use)**: as strings, as bands or as a table, now or over 24 hours.

![Energy use as strings, as a table and as bands](docs/images/ex-energy.png)

**[Alert ribbon](docs/guide/3-widgets.md#alert-ribbon)**: pills that show only while your rule holds.

![Two alert ribbons with open doors, a running washer, power and temperature rules](docs/images/ex-alerts.png)

**[Heads-up](docs/guide/3-widgets.md#heads-up)**: the header's pills you pick, together in one card.

![A Heads-up card with every pill, and one for doors and locks](docs/images/ex-heads-up.png)

**[House timeline](docs/guide/3-widgets.md#house-timeline)**: what happened at home, in plain words.

![The house timeline, and one with only doors and locks](docs/images/ex-timeline.png)

**[Action buttons](docs/guide/3-widgets.md#action-buttons)**: start a scene, script or automation from Home Assistant.

![Action buttons in several sizes](docs/images/ex-action-buttons.png)

**[Collections](docs/guide/2-pages.md#collections)**: a group of cards, open on the page or behind a tile.

![A collection as a panel and as tiles](docs/images/ex-collection.png)

### Family and day

**[Calendar](docs/guide/3-widgets.md#calendar)**: days side by side or a list of what is next, with a colour per calendar.

![The calendar as four days, as two days of one calendar, and as a list](docs/images/ex-calendar.png)

**[Weather](docs/guide/3-widgets.md#weather)**: from a small tile to days and hours; more than one place works too.

![Weather tiles in four sizes, for home and for a cabin](docs/images/ex-weather.png)

**[Family presence](docs/guide/3-widgets.md#family-presence)**: home, a zone, on the road. It picks the layout that fits the tile.

![Family presence in seven shapes](docs/images/ex-presence.png)

**[School assignments](docs/guide/3-widgets.md#school-assignments-infinite-campus)**: what is due, grades, and recent work.

![School assignments: due, grades and recent](docs/images/ex-assignments.png)

**[Clock](docs/guide/3-widgets.md#clock)**: any size, any colour.

![Clocks in several sizes and colours](docs/images/ex-clock.png)

### Media and news

**[Media player](docs/guide/3-widgets.md#media-player)**: cover, title, play, skip and volume.

![Media players in three sizes](docs/images/ex-media.png)

**[Recently added](docs/guide/3-widgets.md#recently-added-plex)**: new movies and episodes on Plex.

![Recently added as posters and as rows](docs/images/ex-recently-added.png)

**[News ticker](docs/guide/3-widgets.md#news-ticker)**: your own feeds, with the source, the category or just the headline.

![Four news tickers with different labels](docs/images/ex-news.png)

### Network and servers

**[Server card](docs/guide/3-widgets.md#server-card)**: one card per machine, from a full overview to a small tile. Tap a small one for its big view.

![Server cards: a server with two things to watch, a gateway, a Raspberry Pi and an offline VM](docs/images/ex-servers.png)

**[Network traffic](docs/guide/3-widgets.md#network-traffic-unifi)**: which device uses which app, in sections you make.

![The network traffic matrix with sections for parents, kids, TV and games](docs/images/ex-traffic.png)

**[System alerts](docs/guide/3-widgets.md#system-alerts)**: what your homelab posts to Slack, Discord or a webhook.

![Two system alerts cards](docs/images/ex-system-alerts.png)

## Plugin: EnvView

**See your servers, apps and network next to your smart home, and spot what is down.**

EnvView is a separate self-hosted app that keeps a board of everything you run: servers, Docker
containers, apps and devices, in groups you choose. This plugin adds that board to haview as a page.
It needs an EnvView server of your own; EnvView's code is not public at the moment. haview works
fully without it.

What the page shows:

|                              |                                                                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Your groups and services** | The same groups and order as in EnvView, flowing to fit a wall screen or a phone                                       |
| **Each service**             | Online or not, how long it has been up, its version, a badge when an update is ready, and a bar with the last 24 hours |
| **What needs a look**        | A red line at the top, only while something is offline, stopped or failing its health check                            |
| **Your server**              | CPU, memory, disk and temperature                                                                                      |
| **Your UniFi router**        | Internet, speed, VPN, access points and switches, and each network with its devices, their icons and IP addresses      |
| **Details**                  | Tap a service for health, response time and address, with a QR code to open it on your phone                           |

Good to know:

- **It only looks.** The page can't start, stop or change anything. You edit the board in EnvView.
- **It is safe on a wall screen.** A full-screen browser never gets links, because a site opened
  there can't be closed. You get the QR code instead.
- **It is private.** The access key can only read the board, and stays on the haview server.
- **It is optional.** Off until you turn it on, for each profile separately.

To set it up:

1. In EnvView, sign in as admin, open **Settings → Other apps → Access keys** and create a key.
2. In haview, open **Settings → Plugins** and turn on **EnvView**.
3. Enter EnvView's address and the key, then press **Connect**.

The EnvView page is now in your navigation. Use EnvView 1.5.25 or newer to see everything above.
The options, what each version adds and help with problems are in the
[plugin guide](docs/plugins.md).

## Install

You need Docker, Home Assistant, and a Google account to sign in with. The
[install guide](docs/guide/1-install.md) has every step in more detail.

1. **Set up Google sign-in.** haview shows your home and can control it, so it doesn't open
   without a sign-in, not even on your own network. Follow
   [Google sign-in setup](docs/google-auth-setup.md) to get the values for the next step.
2. **Start the container:**

   ```bash
   docker run -d --name haview --restart unless-stopped \
     -p 8090:80 \
     -v /path/to/haview-data:/data \
     -e GOOGLE_CLIENT_ID=... \
     -e GOOGLE_CLIENT_SECRET=... \
     -e ALLOWED_GOOGLE_EMAILS=you@example.com \
     -e PUBLIC_URL=https://haview.example.com \
     ghcr.io/orangegithubber/haview:latest
   ```

   On Unraid, use Docker → Add Container with the same image, port, path and variables.
   `/data` holds your settings and profiles, so keep it on a permanent disk.

3. **Connect Home Assistant.** Open haview, sign in, and enter the address of Home Assistant and an
   access token. You do this once, not on every screen. See
   [Home Assistant setup](docs/ha-setup.md).

To update, pull the image again and recreate the container. Your settings stay in `/data`.

To build it yourself, put your values in `deploy/docker-compose.yml` and run
`docker compose -f deploy/docker-compose.yml up -d --build`.

## Optional extras

Each needs a little setup. Without it, everything else works. Every service is connected in one
place, **Settings → Connections**, for all screens at once ([Connections](docs/connections.md)).

| Extra                  | What you get                                                                 | Setup                           |
| ---------------------- | ---------------------------------------------------------------------------- | ------------------------------- |
| EnvView plugin         | A page with your servers, apps and network                                   | [Plugin guide](docs/plugins.md) |
| House plugin           | A 3D model of your home: lights, doors and TVs                               | [Plugin guide](docs/plugins.md#house) |
| Network traffic matrix | Which device uses which app, from a UniFi gateway, with a button to block it | [Guide](docs/traffic-matrix.md) |
| Recently added (Plex)  | Posters of new movies and episodes                                           | [Guide](docs/recently-added.md) |
| School assignments     | Homework and grades from Infinite Campus                                     | [Guide](docs/assignments.md)    |

## How it works

One container runs a small Node server that:

- serves the dashboard (a static Preact + TypeScript app);
- passes everything for Home Assistant through `/ha` and adds the token on the server. Browsers
  never see the token, and Home Assistant needs no CORS settings;
- keeps the connections (Settings → Connections), profiles, shared alert rules and photos in `/data`.

## Development

```bash
npm install
npm run dev        # dev server for the browser side (Vite)
npm run build      # type check and build
```

To reach Home Assistant, the dev server also needs the Node server; day-to-day UI work is done
against a deployed container.

Every push to `main` runs [the build workflow](.github/workflows/build.yml), which type-checks,
builds, and publishes the image as `ghcr.io/orangegithubber/haview:latest`.

To add a plugin, see [Adding a plugin](docs/plugins.md#adding-a-plugin).

### Adding an element type

Pages and navigation are user data (settings v3, stored server-side as config profiles and
cached in `localStorage` under `haview.settings.v3`), so there is nothing to code for a
new page. To add a new placeable element type:

1. Create the component (see `src/elements/EntityCard.tsx` for the entity card, or the
   widgets under `src/views/main/`). It receives `{ pageId, element, editing }` props
   (`element.options` holds per-instance config) — or no props at all.
2. Add one entry to `elementDefs` in `src/grid/elements.ts` (type, title, module-level
   `load` import, default/min size, tile sizes).

Code splitting follows automatically. Use the data layer in `src/lib/ha/`:

- `useEntity(id)` / `useEntitiesByDomain(domain)` — live entity signals (fine-grained;
  only components reading a changed entity re-render)
- `callSvc(domain, service, data, target)` — fire HA service calls
- `ensureRegistries()` + `areas/devices/entityEntries/labels` signals — HA registries,
  loaded lazily (only the Add-element picker needs them)
- `haFetch(path)` — REST through the proxy (token injected server-side)
- `getSignedUrl(path)` — signed media URLs through the proxy (`<img>`-safe)

All HA access is same-origin via `haBase()` (`/ha`); the token is never in the browser.

### Architecture notes

- `server/` — Node runtime: `static.mjs` (SPA), `ha-proxy.mjs` (WS + REST reverse proxy;
  the WS proxy owns the HA auth handshake and hides the token), `api.mjs` + `config-store.mjs`
  (`/config/connection` and `/config/profiles`, persisted to `/data`), `plugins/` (one handler per
  plugin that needs the server), `templates/`.
- `src/lib/ha/connection.ts` — single WebSocket to `/ha`, retries forever, exposes a
  `connectionStatus` signal
- No router library: `location.hash` ↔ `currentRoute` signal; Shell resolves the route
  against `settings.pages` (unknown routes fall back to the first page)
- No grid library: drag/resize is hand-rolled on pointer events with pointer capture;
  Free pages place elements on `{x, y, w, h}` grid cells (24 columns, 28px rows) with
  collision-blocked drops; Tiles pages flow fixed tile sizes (`src/grid/tiles.ts`)
- `hls.js` is only loaded (as its own chunk) when a stream needs the HLS fallback; live
  view prefers WebRTC
- Camera snapshots are staggered and pause while the tab is hidden or HA is unreachable

## Credits

With thanks to:

- [Appliance Électroménager Cards for Home Assistant](https://github.com/skyrotter/ha-appliance-electromenager-cards)
  by skyrotter and contributors: the animated dryer in the dryer popup is adapted from theirs
  (MIT License, [full text](public/licenses/appliance-electromenager-cards.txt)). Worth a look if you
  use Home Assistant's own dashboards.
- [Lucide](https://lucide.dev): the outline icons (ISC License, [full text](public/licenses/lucide.txt)).
