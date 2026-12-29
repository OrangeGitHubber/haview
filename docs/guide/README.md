# haview user guide

haview is a dashboard for Home Assistant, made for wall screens, tablets and phones. This guide
takes you from an empty server to a finished dashboard, and lists what every part needs.

![The Home page of a wall screen: header with pills and clock, a week calendar, weather, cameras, new
on Plex, the family and a news ticker](../images/home.png)

_All screenshots show a demo house with made-up names and data._

## Contents

1. [Install and connect](1-install.md): Google sign-in, the container, Home Assistant, wall screens
2. [Pages, tiles and rooms](2-pages.md): navigation, edit mode, tile sizes, floor tabs, profiles
3. [Widgets](3-widgets.md): every tile you can add, what it shows and how to set it up
4. [Header, pills and alarms](4-header-and-alarms.md): the bar above the page and what takes over
   the screen
5. [Settings](5-settings.md): looks, screen, connections, plugins, PIN and backup
6. [When something doesn't work](6-troubleshooting.md)

## What you need

**Always:**

| What                          | Why                                                         | Where to read      |
| ----------------------------- | ----------------------------------------------------------- | ------------------ |
| A Docker host                 | haview is one small container (Unraid, a NAS, a Pi 4/5, …)  | [Install](1-install.md#2-start-the-container) |
| Home Assistant 2024.4 or newer| Everything on the dashboard comes from it                   | [Install](1-install.md#3-connect-home-assistant) |
| A Google account per person   | haview always asks for a sign-in, also at home              | [Install](1-install.md#1-google-sign-in) |

**Only for the parts you use.** Everything in this table is optional. A widget whose service isn't
set up says so on the tile and leaves the rest of the dashboard alone.

| Part | What you need in Home Assistant | What you need elsewhere | Setup |
| --- | --- | --- | --- |
| Device cards (lights, locks, covers, climate, media, sensors…) | The entities | – | [Device cards](3-widgets.md#device-cards) |
| Weather tile, weather popup, weather looks | A `weather.*` entity that gives forecasts (Met.no, OpenWeatherMap, NWS, Pirate Weather…) and `sun.sun` | – | [Weather](3-widgets.md#weather) |
| Calendar | One or more `calendar.*` entities (Google Calendar, Local Calendar, CalDAV, Microsoft 365…) | – | [Calendar](3-widgets.md#calendar) |
| Family presence | `person.*` entities. For battery and "last seen": the Home Assistant Companion app on each phone. Optional: its *Geocoded location* and *Activity* sensors | – | [Family](3-widgets.md#family-presence) |
| Cameras and camera pop-ups | `camera.*` entities. Pop-ups need UniFi Protect's *Person detected* sensors | Screens must reach Home Assistant on the network for live video | [Cameras](3-widgets.md#cameras) |
| History graph | A number sensor that the Recorder keeps | – | [History graph](3-widgets.md#history-graph) |
| Thermostats | `climate.*` entities. Room sensors show for thermostats that have them (ecobee) | – | [Thermostats](3-widgets.md#thermostats) |
| Energy use | Sensors with device class *power* (W) and/or *energy* (kWh), best on a device (smart plugs, a UPS) | – | [Energy use](3-widgets.md#energy-use) |
| Server card | The machine's sensors: Unraid, UniFi, Glances (Linux, Raspberry Pi, VMs) or System Monitor | – | [Server card](3-widgets.md#server-card) |
| Floor tabs and room pages | Floors, with areas on them, and devices in those areas | – | [Floor tabs](2-pages.md#floor-tabs-and-room-pages) |
| "Lights on" pill | Lights. Switches that run a light: the **Lights** label, or "light"/"lamp" in the name | – | [House pills](4-header-and-alarms.md#house-pills) |
| "Unlocked" and "door open" pills | `lock.*`; door, window and garage sensors or covers | – | [House pills](4-header-and-alarms.md#house-pills) |
| Plex pill (who is watching) | The Plex integration | Plex connection for the big popup | [Plex pill](4-header-and-alarms.md#plex) |
| Low battery pill | [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes) (HACS) | – | [Batteries](4-header-and-alarms.md#low-batteries) |
| "New batteries?" pill | Battery Notes plus a small package | – | [New batteries](4-header-and-alarms.md#new-batteries) |
| "Packages on the way" pill | A small package, a script in Gmail, and https access from the internet | – | [Packages](4-header-and-alarms.md#packages-on-the-way) |
| Usenet pill | A small package that reads SABnzbd | SABnzbd | [Usenet](4-header-and-alarms.md#usenet-quota) |
| TV "now playing" pill with remote | Android TV / Fire TV (ADB) or Android TV Remote, or a "now playing" sensor | – | [TV](4-header-and-alarms.md#tv-now-playing) |
| Water leak alarm | `binary_sensor` with device class *moisture*; an `input_boolean` for the alert that stays | – | [Water](4-header-and-alarms.md#water-leak-alarm) |
| Package alarm | An on/off entity (`input_boolean`) that an automation turns on | – | [Package](4-header-and-alarms.md#package-alarm) |
| Internet alarm | A toggle helper (`input_boolean`) that an automation turns on while the backup internet is in use | – | [Internet](4-header-and-alarms.md#internet-alarm) |
| Recently added | – | Plex server and its token | [Recently added](3-widgets.md#recently-added-plex) |
| Network traffic (who uses what) | – | UniFi console with UniFi Network 9+, a local account | [Network traffic](3-widgets.md#network-traffic-unifi) |
| School assignments | – | An Infinite Campus parent login | [Assignments](3-widgets.md#school-assignments-infinite-campus) |
| System alerts | – | A Slack or Discord bot, or anything that can post to a webhook | [System alerts](3-widgets.md#system-alerts) |
| News ticker | – | Internet access from the haview container | [News ticker](3-widgets.md#news-ticker) |
| Servers page (EnvView plugin) | – | An EnvView server (see [plugins](../plugins.md)) and an access key | [EnvView](5-settings.md#plugins) |

## Words used in this guide

| Word | Meaning |
| --- | --- |
| **Screen** | One browser showing haview: a wall tablet, a phone, a laptop |
| **Page** | One tab in the navigation (Home, Devices, a floor…) |
| **Tile** | One block on a page: a device card or a widget |
| **Profile** | A complete dashboard (pages, tiles, look) saved on the server. Each screen picks one |
| **Pill** | A rounded button in the header ("2 lights on", "Back door unlocked") |
| **Connection** | An outside service haview talks to (Home Assistant, Plex, UniFi…), set once for all screens |
| **PIN** | One code that guards every change on shared screens |

## Older, more technical pages

The pages in `docs/` describe single parts in more depth, often with the code behind them:
[connections](../connections.md), [Home Assistant setup](../ha-setup.md),
[Google sign-in](../google-auth-setup.md), [floor tabs](../floor-tabs.md),
[page header](../page-header.md), [network traffic](../traffic-matrix.md),
[system alerts](../system-alerts.md), [news ticker](../news-ticker.md),
[weather looks](../weather-looks.md), [EnvView style](../envview-style.md),
[plugins](../plugins.md), [water alarm](../water-alarm.md),
[battery questions](../battery-replaced.md), [Usenet quota](../usenet-block.md), [ecobee vacations](../ecobee-vacations.md),
[recently added](../recently-added.md), [assignments](../assignments.md),
[change history](../change-history.md).
