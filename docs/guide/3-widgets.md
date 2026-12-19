# 3. Widgets

[← Pages](2-pages.md) · [Guide](README.md) · Next: [Header, pills and alarms →](4-header-and-alarms.md)

Add a widget with **✎ → + Add → Widgets**, then set it up with **⚙** on the tile. Each section
below says what the widget shows, what it needs, and the steps. A widget whose service isn't set up
says so on the tile and links to the right setting; the rest of the page keeps working.

| Widget | Needs | Section |
| --- | --- | --- |
| Device cards | Entities | [Device cards](#device-cards) |
| Media player | A `media_player` | [Media player](#media-player) |
| Clock | – | [Clock](#clock) |
| Weather | A `weather` entity with forecasts | [Weather](#weather) |
| Calendar | `calendar` entities | [Calendar](#calendar) |
| Family presence | `person` entities, the Companion app | [Family presence](#family-presence) |
| Cameras | `camera` entities | [Cameras](#cameras) |
| History graph | A number sensor kept by the Recorder | [History graph](#history-graph) |
| Energy use | Power or energy sensors | [Energy use](#energy-use) |
| Alert ribbon | Rules you make | [Alert ribbon](#alert-ribbon) |
| Collection | Cards you put in it | [Collections](2-pages.md#collections) |
| Recently added | A Plex server | [Recently added](#recently-added-plex) |
| Network traffic matrix | A UniFi gateway | [Network traffic](#network-traffic-unifi) |
| School assignments | An Infinite Campus parent login | [Assignments](#school-assignments-infinite-campus) |
| System alerts | Slack, Discord or a webhook | [System alerts](#system-alerts) |
| News ticker | Internet access from the container | [News ticker](#news-ticker) |
| Server card | A machine's sensors in Home Assistant | [Server card](#server-card) |
| Robot vacuums | `vacuum` entities | [Robot vacuums](#robot-vacuums) |

## Device cards

**Needs:** the entities in Home Assistant. Add them from the **Devices**, **Areas** or **Labels**
tab ([Add tiles](2-pages.md#add-tiles)).

What each kind of entity does on a card:

| Entity | Tap on the card | › or the popup |
| --- | --- | --- |
| `light` | On/off; a bar shows the brightness | Brightness, colour, colour temperature (what the light supports) |
| `switch`, `input_boolean` | On/off | – |
| `lock` | Lock / unlock (green or red padlock) | – |
| `cover` (garage, blinds) | Open / close | – |
| `scene`, `script`, `button` | Runs it | – |
| A number sensor (temperature, power…) | Its graph, with low, average and high | – |
| `climate`, `media_player`, `fan` and the rest | Opens the details | Mode and set points, player controls and volume, … |

![A thermostat card](../images/w-thermostat.png)

An alert pill, a door sensor or a washer opens the **device popup**: the state in words, the
room, and when it last changed.

![A device popup](../images/popup-device.png)

## Media player

**Needs:** a `media_player` entity: Sonos, Google Cast, Apple TV, an Echo through Alexa Media
Player, Plex, Spotify, a Fire TV through the Android TV integration, and so on.

Shows the cover art, title and artist, play/pause, skip and volume. Pick the player in **⚙**.

![The media player](../images/w-media.png)

A Media page with recently added, system alerts and the media player:

![A Media page](../images/media-page.png)

## Clock

**Needs:** nothing. Settings: size, colour, and whether to show it on phones. The time zone is the
screen's (Settings → Screen → Timezone). The [page header](4-header-and-alarms.md) has a clock too,
so you rarely need this one on the main page.

## Weather

**Needs:** a `weather.*` entity that gives daily and hourly forecasts. The built-in **Met.no**
integration (set up by default with a new Home Assistant) works; so do OpenWeatherMap, the US
National Weather Service, Pirate Weather, AccuWeather and others. `sun.sun` adds sunrise and sunset.

1. Add **Weather** from the Widgets tab.
2. **⚙ → Entity**: pick your weather entity (the first one is used until you choose).
3. Choose **Forecast days** and whether the small tile shows the next hours.

![The weather tile](../images/w-weather.png)

Tap the weather (or the clock in the header) for the **weather popup**: a sky that follows the
weather and the time of day, humidity, wind, UV, sunrise, sunset and pressure, a temperature curve
for the next hours with the chance of rain, and the week.

![The weather popup](../images/popup-weather.png)

The same weather entity can drive the background and the colours of the whole dashboard; see
[weather looks](5-settings.md#look).

## Calendar

**Needs:** one or more `calendar.*` entities, from any calendar integration: **Google Calendar**,
**Local Calendar**, CalDAV (iCloud, Nextcloud), Microsoft 365/Outlook, or a school or sports
calendar through *Remote Calendar*.

1. Add **Calendar**, then **⚙ → Calendars**: tick the calendars to show. Each one gets a colour.
2. **Layout**: the number of **Days** (one column per day, starting today) and **Entries**.
3. **Display**: the colour marker, card background, entry spacing, and an "updated X min ago" hint.

![A week calendar](../images/w-calendar.png)

The calendar reads Home Assistant every few minutes. All-day events are listed first.

## Family presence

**Needs:** `person.*` entities in Home Assistant (Settings → People), each with a device tracker,
best the **Home Assistant Companion app** on the person's phone.

Optional, from the Companion app (Settings → Companion app → Manage sensors on the phone):

| App sensor | What it adds |
| --- | --- |
| Battery level | The phone's battery on the person's card |
| **Geocoded location** | The street address while away (instead of "Away") |
| **Activity** (iOS) / **Detected activity** (Android) | A car badge and "Driving" while in a car |

Zones (Settings → Areas, labels & zones → Zones) give the place name: *Work*, *School*, *Gym*.

1. Add **Family presence**.
2. **⚙ → People**: all people, or pick some.
3. **Driving detection**: pick each person's activity sensor.
4. **Street address when away**: turn on and pick each person's geocoded location sensor.

![Family presence](../images/w-presence.png)

The ring shows home, a zone, or driving; someone away is shown faded. Tap a person for a map
(from OpenStreetMap) with where they are.

## Cameras

**Needs:** `camera.*` entities: UniFi Protect, Reolink, Frigate, Amcrest, Generic Camera, and so
on.

1. Add **Cameras**, then **⚙ → Cameras**: add the cameras and put them in order.
2. **Display**: the card title and the number of columns.

![The cameras tile](../images/w-cameras.png)

The tile shows snapshots that refresh every 10 seconds while the page is open. Tap one for **live
video**. When the camera also has a **medium resolution channel** in Home Assistant (UniFi Protect
makes one entity per channel), live video plays that one: it starts faster and plays smoothly on a
Raspberry Pi, which can't decode 4K video in hardware. The snapshots keep the channel you added.
Live video goes from Home Assistant to the screen over WebRTC (the same way Home
Assistant's own app does it), with HLS as a fallback, so:

- the screen must reach Home Assistant on your network;
- for UniFi Protect, turn on an **RTSPS** stream on the camera (Protect → camera → Settings →
  Advanced) if live video doesn't start.

Live video closes by itself after the same time as the other popups
([header options](4-header-and-alarms.md), **Closes by itself**), counted from when the video
starts. Any tap starts the time again; **Never** keeps it open.

For a camera that pops up by itself when someone is at the door, see
[camera pop-ups](4-header-and-alarms.md#camera-pop-ups).

## History graph

**Needs:** a number sensor (temperature, humidity, power, a battery…) that the **Recorder** keeps.
The Recorder keeps 10 days by default.

1. Add **History graph**, then **⚙ → Sensor**: pick the sensor.
2. **Window**: how far back (hours to days). **Layout**: a graph, or a tile with the number and a
   small graph. **Name** replaces an ugly sensor name.

![A history graph](../images/w-graph.png)

Tap the graph for a bigger one with low, average and high, and a choice of 3 hours to 7 days.

## Energy use

**Needs:** sensors with device class **power** (W) and/or **energy** (kWh), best attached to a
device: smart plugs (Shelly, TP-Link Kasa, Zigbee and Z-Wave plugs), a UPS (NUT), a whole-house
monitor (Emporia Vue, Sense, IoTaWatt), a power strip with metered outlets. haview finds them by
itself; the token's user must be an administrator.

1. Add **Energy use** (Full width or Extra large fits best).
2. **⚙ → Devices and what they're plugged into**: for each meter, choose what it is plugged into.
   A lamp on a metered power strip, the server behind the UPS: haview then draws them as a tree and
   counts each watt once.
3. **What to show**: the flow or a table, **Now** (watts) or **24 h** (kWh), whether to show the
   unmetered rest of a parent as *Other*, and whether to hide devices using nothing.

![Energy use as a flow](../images/energy.png)

Tap a group to open it, or a device for its numbers. Names come from Home Assistant's device names.

## Alert ribbon

**Needs:** rules you make. A ribbon is a row of alert pills on a page, each shown only while its
rule holds, for example *Freezer · over 10 °F* or *Garage door · Open*.

1. Add **Alert ribbon**, then **⚙ → Rules → Add**.
2. Pick an entity and a test: **is on**, **is off**, **is** or **is not** a state, **above** or
   **below** a number.
3. Optional: a name for the pill.

The same rules can show in the page header instead, shared by every profile; see
[alert pills](4-header-and-alarms.md#alert-pills). The header is usually the better place.

## Recently added (Plex)

Posters of the movies and episodes Plex added in the last 24 hours (6 hours to 7 days), newest
first. Several new episodes of one show share one poster. Tap a poster for its summary.

**Needs:** a Plex Media Server that the haview container can reach, and a Plex token.

1. Find the token: in Plex Web, open any movie → **⋯ → Get Info → View XML**. The address that opens
   ends in `X-Plex-Token=…`; copy that value.
2. In haview, **Settings → Connections → Plex → Connect**. Enter the server's address as the
   container sees it (`http://192.168.1.20:32400`) and the token. **Check and save**.
3. Add **Recently added (Plex)**. **⚙**: which libraries, how far back, and whether to say "Nothing
   new" or take no space when nothing is new.

![Recently added](../images/w-recently-added.png)

The same Plex connection gives the big **now playing** popup behind the [Plex
pill](4-header-and-alarms.md#plex), and the Plex column in the network tile.

## Network traffic (UniFi)

A grid of **devices × apps**: how much each device used YouTube, Netflix, TikTok, Steam… in the last
5 minutes to 7 days, from your UniFi gateway. **Now** is each device's current download speed,
**24 h** its total. Tap a number to see where the traffic went. People in
`TRAFFIC_BLOCK_EMAILS` can **block** an app for a device from here. A block's popup says when it
was last switched and on which screen; all of them are in
[Settings → History](5-settings.md#history).

![The network traffic matrix](../images/traffic-matrix.png)

**Needs:**

| What | Why |
| --- | --- |
| A UniFi gateway (Dream Machine, Cloud Gateway, UXG…) on **UniFi Network 9 or newer** | It identifies the apps |
| **Traffic Identification** on (UniFi Network → Settings → Security) | Without it there are no apps |
| A **local** UniFi account (not a UI.com login, no two-step code) | haview signs in with it. **Site Admin** to block, **View Only** to only look |
| Optional: a UniFi Network API key (Settings → Control Plane → Integrations) | Better app names |
| The haview container can reach the gateway on HTTPS (443) | |
| Optional: `TRAFFIC_BLOCK_EMAILS` and a [PIN](1-install.md#5-protect-changes-with-a-pin) | Who may block, and a code for it |

1. In UniFi, create the local account: **Settings → Admins & Users → Create New**, tick **Restrict
   to Local Access Only**, role *Site Admin* (or *View Only*).
2. In haview, **Settings → Connections → UniFi → Connect**: the gateway's address
   (`https://192.168.1.1`), the user name and password, and the API key if you made one. **Check and
   save** says whether this account may block.
3. Add **Network traffic matrix** (Full width). **⚙**: which devices (in sections such as
   *Personal devices*), which app columns, and whether to show *Other*.

Phones with a *rotating* private Wi-Fi address escape a block; set the phone's private address to
**Fixed** for your network. Devices are named the way UniFi names them; rename them in UniFi. All
details: [network traffic](../traffic-matrix.md).

## School assignments (Infinite Campus)

One column per student: missing work first, then what is due today and the next days. Tabs for
**Grades** (each course's current grade) and **Recent** (work graded lately). Tap a row for details.

![School assignments](../images/assignments.png)

**Needs:** a parent account for your school district's **Infinite Campus** (Campus Parent).

1. Find the district's Campus address and name: sign in on the web, and look at the login page
   address, `https://<campus address>/campus/portal/parents/<district>.jsp`.
2. In haview, **Settings → Connections → Infinite Campus → Connect**: the address, the district
   name, and the parent user name and password. **Check and save**.
3. Add **School assignments**. **⚙**: which students (first names, empty for all), days ahead,
   days back, and which tab opens first.

Infinite Campus can lock an account after wrong passwords, so haview never tries a refused login
again for an hour. Results are refreshed every 15 minutes. More: [assignments](../assignments.md).

## System alerts

The newest messages from the chat channel your homelab posts its alerts to, or from anything that
can send a web request: Unraid notifications, Uptime Kuma, Sonarr and Radarr, a Home Assistant
automation, a script. Red, yellow, green or grey by severity; unread ones are bold.

![System alerts](../images/w-system-alerts.png)

**Needs one of:**

| Source | Set up |
| --- | --- |
| **Slack** channel | A Slack app (api.slack.com/apps → From scratch) with the bot scopes `channels:history` and `channels:read` (`groups:…` for a private channel). Install it, `/invite` it into the channel, and paste its `xoxb-` token |
| **Discord** channel | A bot (discord.com/developers) with **Message Content Intent** on, invited with *View Channel* and *Read Message History*. Its token and the channel ID |
| **Incoming webhook** | haview makes an address anything can post to. Choose **Make one** for the secret, copy it before you save |

1. **Settings → Connections → Slack / Discord / Incoming webhook → Connect**.
2. Add **System alerts**. **⚙ → Sources**: pick sources (or All), how many to show, one line per
   alert, and whether to show where each came from.

Posting to a webhook from Home Assistant:

```yaml
rest_command:
  haview_alert:
    url: "https://haview.example.com/hook/alerts/<id>/<secret>"
    method: POST
    content_type: application/json
    payload: '{"title": "{{ title }}", "message": "{{ message }}", "level": "{{ level }}"}'
```

`level` is for example `critical` or `error` (red), `warning` (yellow), `ok` or `resolved`
(green), or `info` (grey). Slack- and Discord-style messages and plain text
work too. More: [system alerts](../system-alerts.md).

## News ticker

Headlines that scroll sideways in one line. Tap one to pause and see the story with a QR code to
open it on your phone.

![The news ticker](../images/w-news.png)

**Needs:** internet access from the haview container. No accounts.

1. Add **News ticker** (Full-width strip or Thin strip).
2. **⚙ → Add ready-made sources**: world news, tech, sport, weather alerts (US National Weather
   Service, for Home Assistant's home location), exchange rates, crypto prices and more.
3. Or **Add your own source**: any RSS or Atom feed, a YouTube channel, a Google News search.
   **Test** shows what it finds.
4. Speed, direction, order, how old a headline may be, words to hide, categories and colours.

The server fetches the feeds (most sites don't allow a browser to read them directly) and only from
public internet addresses.

## Server card

One card per machine (a server, router, Raspberry Pi, virtual machine) with all of its numbers at
a glance: dials, numbers with a 24-hour trend, meters, drive bays, a dot per container, chips and
status lights. A pill says **All good**, **2 to watch** or **Offline**.

![Server cards](../images/w-server.png)

**Needs:** the machine's sensors in Home Assistant. Some examples:

- **Unraid**: the Unraid integration (CPU, memory, temperatures, array, each disk, containers, VMs).
- **UniFi gateway**: the UniFi Network integration (CPU, memory, uptime, firmware).
- **Raspberry Pi, a Linux box or VM**: run [Glances](https://nicolargo.github.io/glances/) on it in
  web server mode (`glances -w --disable-webui`, best with `--password`) and add Home Assistant's
  **Glances** integration.
- **The Home Assistant machine itself**: the **System Monitor** integration.

1. Add **Server card**, then **⚙ → Machine → Choose…** and pick the device. The list shows the
   devices that look like a computer (tick the box for every device).
2. The card fills in a good first set: CPU, memory and temperature dials, drive bays and container
   dots when the machine has them, disk use, network in and out, a few chips, and the uptime.
3. Change anything under **Metrics**:
   - **Show as** picks how a metric looks, and that decides where it goes on the card: dials,
     numbers and tiles side by side at the top; meters, drive bays and dots in the middle; chips
     and status lights along the bottom. ▲ ▼ change the order within a part.
   - **✎** for the name, the scale, from where it turns amber and red, **Full is normal** (for a
     camera recorder's disk, which is always full), and a small second line from another entity.
   - **★** marks what a small card shows.
   - **+ From this machine** lists the device's other entities; **+ Any entity…** adds one from
     anywhere in Home Assistant.

Any size works. When the card is too small for everything, it first makes drive bays and dots
smaller, then leaves out status lights, chips, numbers and meters (★ ones stay), and on a very small
card shows only the ★ metrics, big. Tap a metric for its details and history. Tap nothing in edit
mode.

## Robot vacuums

Every robot vacuum on one card: the battery as a ring around the robot, what it is doing, what it
needs (bin full, water tank empty), and its buttons.

![The robot vacuums card](../images/w-vacuums.png)

**Needs:** the vacuum in Home Assistant, as a `vacuum` entity. Any integration works; it was written
against **iRobot Roomba** and **Shark IQ**. The battery, bin and tank sensors are found by
themselves when they belong to the same device.

1. Add **Robot vacuums**. It shows every vacuum in Home Assistant, also ones you add later. Pick
   some under **⚙ → Show** to leave others out, or to give one vacuum its own card.
2. **Start**, **Pause** / **Resume**, **Stop** and **Send home** are on the card: only the ones the
   vacuum supports and that make sense right now. A button stays lit until the vacuum confirms.
3. Tap a vacuum for its popup: the buttons plus **Find it** (it beeps), suction, rooms, the last 7
   days and its counts.

![The popup of a robot vacuum](../images/popup-vacuum.png)

- **Rooms** show when the vacuum can clean by room: the areas you linked to its map in Home
  Assistant (the vacuum entity's settings there), or a Shark's own room names. Tap one or more, then
  **Clean**.
- **The last 7 days** come from Home Assistant's history: how long it was cleaning each day, without
  pauses and the way home. Small cards leave the bars out; the popup always has them.
- When a vacuum is stuck, or stopped somewhere and not on its dock, the card turns red and says
  why. **Offline** means Home Assistant can't reach it.

The same popup opens from a vacuum's device card. It closes by itself after the time set for the
weather popup ([header options](4-header-and-alarms.md)).

[← Pages](2-pages.md) · [Guide](README.md) · Next: [Header, pills and alarms →](4-header-and-alarms.md)
