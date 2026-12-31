# 4. Header, pills and alarms

[← Widgets](3-widgets.md) · [Guide](README.md) · Next: [Settings →](5-settings.md)

The **page header** is the bar above the page: a greeting, the clock and weather, and **pills**
that say what needs attention. **Alarms** take over the whole screen when something is really
wrong.

![The page header with its pills](../images/header.png)

- [Turn the header on](#turn-the-header-on)
- Pills: [house pills](#house-pills) · [Plex](#plex) · [TV now playing](#tv-now-playing) ·
  [low batteries](#low-batteries) · [new batteries](#new-batteries) ·
  [stuck vacuum](#stuck-vacuum) · [dryer](#dryer) ·
  [packages](#packages-on-the-way) ·
  [Usenet quota](#usenet-quota) · [alert pills](#alert-pills)
- Alarms: [water leak](#water-leak-alarm) · [package at the door](#package-alarm) ·
  [dryer is done](#dryer) ·
  [camera pop-ups](#camera-pop-ups)

## Turn the header on

**Settings → Header → Page header**: *Off*, *Main page* (the default) or *All pages*. On the same
tab:

| Setting | What it does |
| --- | --- |
| Alerts show as | **Pills**, or an **Attention bar** (one line with buttons, the EnvView style) |
| Page title | Show the page's name, hide it on the main page, or hide it everywhere |
| Clock layout | Stacked, one row, or a side block |
| Clock and weather colour | Follow the look's accent colour, or your own |
| Weather popup | Which weather entity, forecast days, live sky, temperature curve (slide a finger along it: the top of the popup shows the sky, temperature and rain chance of that hour; **Back to now** returns), freeze warning ("Freeze Thu 30°" by the clock when today or the next two days drop to freezing), text size, close by itself (also the other popups, such as thermostats, live cameras and the header's lists, the bell included; a tap, scrolling or typing starts the time again) |
| House pills | Which pills to show, and their options (below) |
| Alert pills | Your own rules (below) |

![Header settings](../images/settings-header.png)

Every pill opens a list when you tap it. Lists close by themselves after the time set under
**Closes by itself**.

## House pills

These count things in your whole house. They need nothing but the entities.

| Pill | Counts | Needs in Home Assistant |
| --- | --- | --- |
| **6 lights on** | Lights that are on, and switches that run a light | `light.*`. For a wall switch or a lamp plug: the label **Lights** on the entity or its device, or "light" or "lamp" in its name |
| **1 kids lights on** | A group of lights of your own, for example the kids' rooms | A Home Assistant label on those lights; add the group under **Light groups** with a pill name |
| **1 unlocked** | Locks that are unlocked | `lock.*` |
| **1 door open** | Doors and windows that are open | `binary_sensor` with device class door, window or opening, or a `cover` for a door or gate |
| **Garage door open** | Garage doors that are open (*2 garage doors open* for more), in their own pill so they are never mistaken for house doors | `binary_sensor` with device class garage door (in HA: the sensor's **Show as → Garage door**), or a `cover` for a garage |

Tap a pill for the list, grouped by room and floor, with the same cards as a room page: turn lights
off one by one or with **Turn all off**, lock with **Lock all**. Unlocking or opening a garage asks
for a second tap.

![The lights-on list](../images/popup-lights.png)

![The unlocked list](../images/popup-locks.png)

Under **Lights counted → Choose…** you can add or leave out single lights. Light groups (a Home
Assistant group of lights), status LEDs and button backlights never count.

## Plex

A blue pill per stream: *alex · Ocean Worlds - S1 · E4*. Tap it for a big **now playing** popup
with the poster, who is watching on which player, the progress, and **Stop**.

![The Plex now playing popup](../images/popup-plex.png)

**Needs:**

1. In Home Assistant, the **Plex Media Server** integration (Settings → Devices & services → Add →
   Plex). It makes a sensor such as `sensor.plex_myserver` that counts the streams. haview finds it
   by itself.
2. For the big popup with poster and Stop: the **Plex connection** in haview (Settings →
   Connections → Plex; see [Recently added](3-widgets.md#recently-added-plex)). Without it the pill
   opens the Plex sensor.

Turn it on or off under **House pills → Plex**.

## TV now playing

A pill for what a TV is showing, for example *Living room TV · Tennis Channel*. Tap it for the TV
popup: what is on, with remote buttons for rewind, play/pause, fast forward and Home.
When the TV is playing Plex, the pill opens the Plex popup instead, with the same remote.

**Needs one of:**

- a Fire TV or Android TV with the **Android TV** integration (ADB; turn on *ADB debugging* on the
  TV); haview recognises these players by themselves;
- or a template sensor whose entity id ends in `_now_playing`, with what is on as its state, for any
  other TV.

For the remote buttons: the **Android TV Remote** integration, or the ADB one above.

To show the pill: add an [alert pill](#alert-pills) for the TV's player, with the test *is on* (or
for the sensor, *is not* `off`).

## Low batteries

A yellow pill, *Back door lock battery low*, while any battery is below its device's own threshold.
Tap it for the list with each level, the threshold, and the batteries to buy.

![Low batteries](../images/popup-battery.png)

**Needs:** [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes) (install through
HACS) with a note for each device. Battery Notes adds a *Battery+* sensor per device with
`battery_low`; haview reads those. Set the threshold in Battery Notes (default 25 %; some locks need
more, for example 60 %).

**Clear until the next check** hides the pill on that screen until the battery check runs again.
If you have an automation called `automation.battery_notes_daily_check` (for example Battery Notes'
`battery_notes.check_battery_low` once a day), the pill comes back after its next run; without one,
the next day.

Turn it on or off under **House pills → Low batteries**.

## New batteries

A green pill, *Hallway motion: new batteries?*, when Battery Notes sees a battery jump up. Tap it:
**Yes, replaced** presses the device's *Battery replaced* button in Battery Notes (the replaced date
becomes today); **No** forgets the question. Answering on one screen clears it on all of them.

![New batteries?](../images/popup-battery-new.png)

**Needs:** Battery Notes, and a small Home Assistant package that keeps the list of questions:
`sensor.battery_replaced_questions` and `script.battery_replaced_dismiss`. The package and the steps
are in [battery questions](../battery-replaced.md). After installing it: Developer tools → YAML →
reload *Template entities* and *Scripts*.

Turn it on or off under **House pills → New batteries?**.

## Packages on the way

*1 late · 1 today · 3 on the way*: packages from the shipping emails in your Gmail. Tap the pill for
the list. **Track** opens the carrier's page (on a kiosk screen: a QR code to scan with your phone); **Hide** takes a package off the list on every screen,
for one that never got a "delivered" email. No pill while nothing is on the way.

![Packages](../images/popup-packages.png)

**Needs:** a small script in each Gmail account and a Home Assistant package, both in
[packages on the way](../packages.md). Home Assistant must be reachable from the internet.

Off until you turn it on under **House pills → Packages on the way**.

## Dryer

*Dryer · 42 min* while the clothes dryer runs. When the load is done, the screens glow teal with a
banner, and the pill says *Dryer is done*. **Clear** (two taps on the banner, one in the pill's popup)
takes both off every screen; so does starting a new load.

![The dryer pill's popup](../images/popup-dryer.png)

![The dryer is done](../images/alarm-dryer.png)

**Needs:** a power sensor on the dryer and a small Home Assistant package, both in
[dryer](../dryer.md). Turn the pill on or off under **House pills → Dryer**, the banner under
**Settings → Alarms → Dryer alarm**.

## Stuck vacuum

A red pill, *Upstairs Roomba: Left wheel off floor*, while a robot vacuum is stuck, or has stopped
somewhere and is not on its dock. Tap it for what is wrong and since when; tap the vacuum to start
it again, send it home or let it beep.

![A stuck vacuum](../images/popup-vacuum-help.png)

The pill goes away by itself once the vacuum is moving again or back on its dock. **Clear** hides it
on that screen until then; the next time it gets stuck, it is back. A vacuum that is just cleaning
never shows here.

**Needs:** a `vacuum.*` entity. One that reports the state *error* works as it is. For the rest (a
Shark never reports *error*; a vacuum with an empty battery just stops) Home Assistant needs the
`robot_vacuum_help` package: a sensor `binary_sensor.<vacuum>_needs_help` for each vacuum.

Turn it on or off under **House pills → Robot vacuum needs help**.

## Full vacuum bin

A yellow pill, *Upstairs Roomba: empty the bin*, while a robot vacuum says its bin is full. Tap it
for which one and since when.

The pill goes away by itself once you took the bin out, emptied it and put it back. **Clear** hides
it on that screen until then.

**Needs:** a vacuum that reports its bin to Home Assistant, as `binary_sensor.<vacuum>_bin_full`. An
**iRobot Roomba** does (full or not full, not how full); a **Shark** doesn't.

Turn it on or off under **House pills → Robot vacuum bin full**.

## Usenet quota

A red pill, *Usenet: 3.4 GB left*, while a prepaid Usenet block is running out. Tap it, pick the
size of the new block you bought (and its price, for the logbook), and **Add the block**: SABnzbd's
limit goes up and downloading starts again.

![The Usenet popup](../images/popup-usenet.png)

**Needs:** SABnzbd with a quota on the block's server, and a Home Assistant package that makes
`sensor.usenet_gb_left` and `script.usenet_new_block`. The package and the steps are in
[Usenet quota](../usenet-block.md).

Turn it on or off under **House pills → Usenet data low**.

## Alert pills

Your own pills: a rule per entity that says when it shows, for example:

| Rule | Pill |
| --- | --- |
| `sensor.washer` **is not** `Off` | *Washer · Rinse* |
| `sensor.freezer_temperature` **above** 10 | *Freezer · 14 °F · over 10 °F* |
| `binary_sensor.garage_door` **is on** | *Garage door · Open* |
| `sensor.server_cpu` **above** 85 | *Server CPU · 93 % · over 85 %* |

1. **Settings → Header → Alert pills → Add**.
2. Pick the entity, the test (*is on*, *is off*, *is*, *is not*, *above*, *below*) and the value.
3. Optional: a name for the pill.

Red pills (open, wet, over a limit) breathe a little so they are noticed. Tap one for the device's
popup. The rules are **shared by every profile** unless you untick **Share with all profiles**; a
change reaches the other screens within a minute.

## Water leak alarm

When water is detected, every screen jumps to the main page and shows this alert over everything,
even at night with the screensaver on. It stays, also after the sensor is dry, until someone taps
**Clear alert** twice. That clears it on every screen at once, and never touches a water valve.

![The water alert](../images/alarm-water.png)

Without the helper below, or when someone clears the alert while the sensor is still wet, the screen
glows red with a **Water detected** banner naming the sensor. That can't be dismissed: it goes when
the sensor is dry.

![The banner while a sensor is wet](../images/alarm-water-banner.png)

**Needs:** a `binary_sensor` with device class **moisture**: Aqara, Shelly Flood, YoLink, a Z-Wave
leak sensor. Rain sensors (with "rain" in the name) are left out. For the alert that stays, Home
Assistant has to remember that there was water:

1. Make a toggle helper: Settings → Devices & services → Helpers → **Create helper → Toggle**, name
   it *Water detected* (`input_boolean.water_detected`).
2. Optional: a **Text** helper *Water detected info* (`input_text.water_detected_info`) for the
   sentence on the alert, such as *Kitchen · the mains valve was closed*.
3. Make an automation that fills in the text and turns the toggle on when a leak sensor turns wet.

**Settings → Alarms → Water leak alarm** is on by default and watches every moisture sensor. Under
**Water sensors** you can stop watching one (✕) or add any other binary sensor. Another toggle than
`input_boolean.water_detected` goes under **Water alert entity**.

![Alarm settings](../images/settings-alarms.png)

## Package alarm

When a package is at the door, the screens glow brown with a banner. **Picked up** (two taps)
clears it.

![The package alarm](../images/alarm-package.png)

**Needs:** an on/off entity that something turns on when a package arrives, and haview turns off:

1. Make a toggle helper: Settings → Devices & services → Helpers → **Create helper → Toggle**, name
   it *Package at the front door* (`input_boolean.package_at_front_door`).
2. Make an automation that turns it on: for example on UniFi Protect's *package detected* sensor of
   the doorbell, or Frigate's package object, or a delivery notification.
3. In haview, **Settings → Alarms → Package alarm** on, and pick the helper under **Package
   entity**.

A camera can't see a package being taken in, which is why **Picked up** turns the helper off.

## Internet alarm

For a house with a second internet connection. While the house runs on the backup, the screens glow
purple with a banner. It stops by itself when the normal connection is back; **Got it** (two taps)
clears it sooner, on every screen.

![The internet alarm](../images/alarm-internet.png)

**Needs:** a toggle helper that an automation turns on and off:

1. Make a toggle helper named what the banner should say, for example *Internet is on the 4G
   backup*, and give it the entity ID `input_boolean.internet_on_backup`.
2. Make an automation that turns it on when the router moves to the backup connection, and off when
   the normal one is back.
3. In haview, **Settings → Alarms → Internet alarm** on, and pick the helper under **Internet
   entity**.

It goes before the package alarm, and a water leak goes before both.

## Camera pop-ups

When someone walks up to the door, a big live view of that camera opens over every page, also over
the screensaver. It stays while the person is seen, and closes a set time after.

![A camera pop-up](../images/alarm-doorcam.png)

**Needs:** cameras with a **person detected** sensor in Home Assistant, such as UniFi Protect's
`binary_sensor.<camera>_person_detected`. The screen must reach Home Assistant for live video.

1. **Settings → Alarms → Camera pop-ups** on (off by default).
2. **Cameras**: tap the cameras that may pop up.
3. **Keep open**: how long after the person is gone.

The title names the camera's Home Assistant area. Several cameras at once sit side by side. ✕ or a
tap beside it closes them until the next detection. A water alarm always wins.

[← Widgets](3-widgets.md) · [Guide](README.md) · Next: [Settings →](5-settings.md)
