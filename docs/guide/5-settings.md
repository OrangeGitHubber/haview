# 5. Settings

[← Header and alarms](4-header-and-alarms.md) · [Guide](README.md) · Next: [Troubleshooting →](6-troubleshooting.md)

Open **Settings** at the bottom of the navigation. With a PIN set, the screen asks for it first.
Every setting has an ⓘ with a short explanation.

Most settings belong to the **profile** the screen shows, so every screen on that profile changes
with it. A few belong to **this screen only** (display scale, time zone, the chosen profile), and
**Connections** are shared by every screen and profile.

| Tab | What is in it | Belongs to |
| --- | --- | --- |
| [Look](#look) | Style, colours, accent, card titles | Profile |
| [Background & weather](#background--weather) | Background colour or photos, weather effects | Profile |
| Header | The page header and its pills ([Header](4-header-and-alarms.md)) | Profile; alert pills shared |
| Pages & navigation | Name, sidebar or dock, pages, floor tabs ([Pages](2-pages.md#pages-order-and-the-main-page)) | Profile |
| [Screen](#screen) | Size, time zone, night dimming and screensaver | Screen / profile |
| Alarms | Water, package, camera pop-ups ([Alarms](4-header-and-alarms.md#water-leak-alarm)) | Profile |
| [Connections](#connections) | Home Assistant, Plex, UniFi, Unraid, EnvView, school, Slack, Discord, webhooks | Everyone |
| [Plugins](#plugins) | Extra pages: another app, or your home in 3D | Profile |
| [Profiles](#profiles) | Saved dashboards; which one this screen shows | Screen |
| [History](#history) | Every PIN entry and what was changed with it | Everyone |
| [System](#system) | PIN, backup, update banner | Everyone / profile |

## Look

**Settings → Look** asks two things, and a line at the top says what is showing now.

![Look settings](../images/settings-look.png)

The same tiles in nine of the looks:

![The same tiles in nine looks](../images/ex-looks.png)

**① Style**: the shapes.

- **haview**: rounded cards with a soft glow and big state colours; room cards with photos.
- **Round**: big round corners, a thin line and no glow, large numbers, thin outline icons, and a pill
  behind the current page's icon. A card in a state is coloured from corner to corner. Made for the Graphite colours,
  works with any look.
- **EnvView**: flat panels, row cards with a 24-hour strip, a details popup, an attention bar, and
  floors as groups.

**Fine-tune the style** sets the seven parts one by one (shapes, cards, icons, 24-hour strip, device popup,
alerts, floors). See [EnvView style](../envview-style.md).

![The Home page in the EnvView style](../images/envview-style.png)

![Cards in the Round style with the Graphite look](../images/ex-round.png)

**② Colours**:

Graphite is near-black and charcoal without a tint: colour appears only where it says something (a
light on, heating, a door open).

- **One look**: pick one of the haview looks (Classic, Midnight glass, Warm dusk, Daylight,
  Graphite), the
  EnvView looks, or the weather looks. **Mode** can follow the device's light or dark setting.
- **Follow the weather**: a look per kind of weather and time of day: sunny, cloudy, rain, storm,
  snow, fog, night, cold and hot. It reads your `weather.*` entity and `sun.sun`. A change must last
  5 minutes before the look switches. See [weather looks](../weather-looks.md).

Below that: the **accent colour** (the look's own or yours), **card opacity**, **glass frost** (keep
it low on a Raspberry Pi), and **card titles** with their colour.

## Background & weather

| Setting | Choices |
| --- | --- |
| Background | **Flat colour**, or **Photo by sun phase**: a photo for dawn, day, dusk and night, following `sun.sun`. Upload your own photos per phase, or use the built-in skies |
| Weather effects | Rain, snow, sun, stars and fog drawn over the background, from the weather entity |

![Background settings](../images/settings-background.png)

## Screen

| Setting | What it does |
| --- | --- |
| Display scale | Makes all text and controls bigger or smaller, on this screen only |
| Timezone | The time zone of the clocks, calendars and "X min ago" |
| Refresh button | A reload button in the lower-left corner |
| When idle at night | **Off**, **Dim** (darkens the screen between two times you choose, by a set amount) or **Screensaver** (a slow swirl that prevents burn-in). Both come back a set number of minutes after the last touch. Set the screensaver's **Intensity** to Low on a Raspberry Pi |

![Screen settings](../images/settings-screen.png)

A water alarm or camera pop-up always wakes the screen.

The **on-screen keyboard** (bottom left) is for touch screens without one, such as a Raspberry Pi
kiosk.

## Connections

Every outside service haview talks to, entered once for all screens. Only Home Assistant is needed.
haview checks a connection before it saves it, keeps passwords and keys on its server (in
`/data/connections`), and never shows them again.

![Connections](../images/settings-connections.png)

| Connection | Several? | Used by | Where to get what it asks |
| --- | --- | --- | --- |
| Home Assistant | No (required) | Everything | [Install](1-install.md#3-connect-home-assistant) |
| EnvView | Yes | EnvView pages | [Plugins](#plugins) |
| Plex | No | Recently added, Plex popup, Plex column in the traffic tile | [Recently added](3-widgets.md#recently-added-plex) |
| Infinite Campus | No | School assignments | [Assignments](3-widgets.md#school-assignments-infinite-campus) |
| UniFi | No | Network traffic, blocking, device names and pictures | [Network traffic](3-widgets.md#network-traffic-unifi) |
| Unraid | No | haview's own view of the server; nothing on screen yet | An Unraid 7.2+ API key with the **Viewer** role (Settings → Management Access → API Keys) |
| Slack, Discord, webhook | Yes | System alerts | [System alerts](3-widgets.md#system-alerts) |
| Change messages | No | A message for each PIN entry | [Change history](../change-history.md#a-message-for-each-pin-entry) |

### Who may change connections

Changing a connection needs three things, so a shared screen can't be used to change or steal one:

1. A login listed in `HAVIEW_ADMIN_EMAILS` (or, without it, `TRAFFIC_BLOCK_EMAILS`).
2. The PIN, if one is set.
3. A confirmation that it's you: a **passkey** (Face ID, fingerprint, Windows Hello) or a 6-digit
   code from an **authenticator app**. It counts for 10 minutes on that screen.

**The first time**, set up a passkey or authenticator app:

1. Open the haview container's log and find the line that starts with `stepup:` (on Unraid: Docker
   → haview → Logs). It holds a one-time setup code.
2. In **Settings → Connections**, enter the setup code, then **Add a passkey on this device** or
   **Set up an authenticator app** (scan the QR code with Google Authenticator, 1Password, Authy…).
3. Add a passkey on every device you change settings from. Passkeys only work at `PUBLIC_URL`.

Lost every device? Delete `stepup.json` from haview's `/data` and restart; the log shows a new
setup code.

More detail: [connections](../connections.md).

## Plugins

A plugin adds a page that shows another app. The first one is **EnvView**: a board of your
servers, Docker containers, apps and network, with what is down and what needs an update.

![The EnvView page](../images/envview-page.png)

**Needs:** an EnvView server of your own (version 1.5.25 or newer for everything), and an access
key from it.

1. In EnvView, sign in as admin, open **Settings → Access keys** and create a key. Copy it.
2. In haview, **Settings → Connections → EnvView → Connect EnvView**: a name, EnvView's address as
   the haview server sees it (`http://192.168.1.10:7577`) and the key. **Check and save**.
3. **Settings → Plugins → EnvView** on. The page appears in the navigation.

![Plugin settings](../images/settings-plugins.png)

Options: what tapping a service does (**Show details** or **Open it**), the **Open** button in the
details, the tile size, and the list of what needs a look. On a wall screen, links never open a site
(it couldn't be closed); the details show a QR code instead.

![A service's details](../images/envview-details.png)

The page only shows things: it can't start, stop or change anything. More: [plugins](../plugins.md).

The second plugin is **House**: a 3D model of your own home, with its lights, doors and TVs as they
are now. It needs a scan of your home: see [House](../plugins.md#house).

## Profiles

A **profile** is a complete dashboard: pages, tiles, look, header, alarms. Profiles are kept on the
server, so every screen can use any of them, and changes save by themselves.

![Profiles](../images/settings-profiles.png)

- **Active profile (this screen)**: what this screen shows. Each screen remembers its own.
- **Save as new…**: copies the current profile under a new name, for example *Kitchen*, *Hallway*,
  *Phone*.
- **New from template… → Create**: starts from a ready-made profile.
- **Delete**: removes the profile for every screen.

A good start: one profile per kind of screen. A wall tablet with the header, weather and cameras;
a phone profile with the dock navigation and the Daylight look.

## History

Every PIN entry, newest first, with what was done with it, when, and on which screen: cards added,
resized or changed, app blocks, header pills, settings and connections. The buttons at the top show one kind only. Nothing in
haview can clear it.

haview can also post a message for each PIN entry: [change history](../change-history.md).

## System

![System settings](../images/settings-system.png)

| Setting | What it does |
| --- | --- |
| Home Assistant connection | Where haview is connected; change it in Connections |
| PIN for changes | Set, change or remove the PIN ([PIN](1-install.md#5-protect-changes-with-a-pin)) |
| Backup | **Export settings…** saves this profile as a file; **Show settings JSON** shows it; **Import file…** or paste loads one. Exports never hold passwords or keys |
| Update banner | A banner asking to refresh, on screens still showing an older version after an update |
| Debug overlay | Shows touch and idle activity, to find out why a screen doesn't dim |

[← Header and alarms](4-header-and-alarms.md) · [Guide](README.md) · Next: [Troubleshooting →](6-troubleshooting.md)
