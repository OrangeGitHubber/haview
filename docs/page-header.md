# Page header

Settings → Header → **Page header** (Off / Main page / All pages), with its options below it on the same tab (`settings.header`, per profile).

## House pills
Lights on, unlocked locks, doors and windows open (`header.lights|locks|open`). The lock pill ("1 unlocked") is the lock's bolt and shows only while a lock is unlocked; the open pill ("1 door open") is the door/window sensors (binary_sensor door/window/opening/garage_door, garage/door/gate covers). "Lights on" counts light entities plus switches with the light label (`header.lightLabel`, an HA label id, default `lights` = "Lights") or whose name says light or lamp. Extra groups (`header.lightGroups`: label + pill name, e.g. "Kids lights") get their own pill while any member is on; members still count in "lights on". A label counts on the entity or on its device (`labelsOf`, device labels from `config/device_registry/list`). Labels are read with `config/label_registry/list` (`src/lib/ha/labels.ts`) (smart wall switches, lamp plugs: `src/lib/lightish.ts`; room cards use the same rule), and only real ones: not light groups, and not device settings such as status LEDs and button backlights (HA's entity category `config`/`diagnostic`, or hidden), read with `config/entity_registry/get_entries` (`src/lib/ha/registryFlags.ts`). Per-light overrides in `header.lightCount` (options → Lights counted → Choose…). Tapping a pill opens `HouseListDialog`: the entities behind it grouped by area, in Home Assistant's floor order. Area and floor names come from one `/api/template` call (`src/lib/ha/areaOf.ts`, cached per session). Every list shows the same entity cards a room page uses: lights (tap on/off, chevron for brightness/colour, "Turn all off"), locks (green closed / red open padlock; tap locks, "Lock all"; unlocking asks for a second tap within 4 s via the card option `confirmOpen`, which also guards opening a garage cover), and doors/windows (sensor cards open the device popup; a garage cover closes on one tap). Hold any card for a nickname. Every list closes by itself after `header.weatherClose` seconds like the weather popup (shared hook `src/lib/useAutoClose.ts`: any tap on the screen restarts it, including in dialogs opened on top). The thermostat popup (widget, device card, header pills; both popup styles) closes the same way.

Thermostat set points (`src/elements/setPoints.ts`): taps on − / + add up and go out as one `climate.set_temperature` 0.9 s after the last tap, also when the popup has closed by then. The screen keeps the picked values for 9 s (an ecobee first answers with its old values and settles after up to 8 s, and drops a change that comes while it works on another), then compares: sent once more if the thermostat has something else, and the popup says so if it still does. An ecobee keeps heat and cool 5 °F apart (its "Heat/Cool min delta", not reported over HomeKit), so the other set point moves along.

## Alert pills
Drawn by `src/elements/AlertPill.tsx` (round tinted icon, name, reason; red alerts have a soft ring pulse), the same component the alert ribbon uses. Tapping one opens `DevicePopup`: the device's own entity card, big, with its state in words (Locked, Wet, Open, On…), tap to toggle like on the pages, plus room, "changed … ago" and the extra light/thermostat/player controls.

`header.alerts` are the alert ribbon's "show while…" rules (same shape and editor, `src/elements/AlertRulesEditor.tsx`). A pill shows only while its rule holds, reading "name · reason" (`alertReason`), and opens the device's details. The options dialog lists any alert ribbons: **Copy rules**, then **Remove ribbon** once all its rules are in the header.

## Weather popup
Tapping the clock/date/weather opens `WeatherPopup` (`src/components/WeatherPopup.tsx`, styles `weatherPopup.module.css`), its own layout rather than the weather card:

- **Sky hero**: the background follows the condition and day/night (`skyOf`; a warm sunset gradient when the sun's elevation is within about ±5° and the sky is clear or partly cloudy). Big icon, temperature, condition, today's high/low and feels-like, and chips for humidity, wind (speed + compass from `wind_bearing`), UV index (with a scale), sunrise and sunset (`sun.sun` `next_rising`/`next_setting`) and pressure. Only chips with data show.
- **Live sky** (`header.weather.liveSky`, default on): the background effects' animation (`src/lib/fxEngine.ts`, shared with `WeatherEffects`) runs in a canvas behind the hero: rain, snow, a pulsing sun, the moon in its phase with stars, clouds, fog, lightning. The scene comes from `sceneOf` with the profile's cold/hot thresholds. It works whether or not background effects are on and stops when the popup closes.
- **Next hours** (`header.weather.hourlyCurve`, default on): a smooth temperature curve (now, high and low in bold), a rain-chance box per hour (percent shown from 20%), dashed sunrise/sunset lines, then each hour's icon and time. 6, 8 or 12 hours depending on width. Off: a plain row of hour, icon, temperature and rain chance.
- **The week**: one row per day (`forecastDays`) with a low→high bar on one scale for the whole week; today's bar has a dot at the current temperature.

Settings in `header.weather` (entity, forecast days, live sky, temperature curve, text size; Settings → Header → Weather popup). Until changed it copies the first weather card on any page; with no entity anywhere it uses the profile's weather entity, then the first `weather.*` entity in HA. It closes by itself after `header.weatherClose` seconds (default 30, 0 = never); any tap restarts the countdown (the bar along the bottom; `useAutoClose`).

## Tile size without dragging
In Tiles edit mode every tile has a size button (bottom left) that opens a list of the sizes that widget supports. Dragging the corner still works.


## Shared alert pills (2026-12-09)

The "show while…" alert-pill rules are shared by every profile by default:

- Stored once on the server: `/data/shared/pills.json` (`GET`/`PUT /config/shared/pills`), as
  `{ alerts: HeaderAlert[], names: { entityId: pillName } }`. Separate from the profiles, so a
  screen saving its whole profile never overwrites them.
- `header.sharedAlerts` (default on) picks the shared list; off = the profile's own `header.alerts`.
- Every screen re-reads the shared list every minute and when it wakes, so edits reach the others
  within a minute.
- Saving shared rules also stores the haview names this profile gave those entities, so pills read
  the same everywhere (a profile's own nickname still wins).
- Settings → Header → Alert pills: **Share these rules with all
  profiles**. Turning it off copies the shared list into the profile's own list; a profile with its
  own list gets **Push to all** to make its list the shared one.

## Clock and weather colour (2026-12-09)

The big clock, the date and the weather chip next to it follow the profile's accent colour
(`header.clockFollowAccent`, default on). Untick **Follow the profile colour (accent)** in
Settings → Header → Clock and weather colour to give them their own
colour (`header.clockColor`, kept when you turn following back on). The date and AM/PM are drawn
slightly fainter than the time.

## Stuck robot vacuum (2026-12-19)

House pill option **Robot vacuum needs help** (`header.vacuums`, default on): a red pill while any
`vacuum.*` entity needs a hand, "<name>: <what it says>" ("<name> needs help" when that is long or
missing, "2 vacuums need help" for more). It opens `VacuumHelpDialog`: each one with its room, what
is wrong and since when; a row opens the vacuum's own popup. `src/lib/ha/vacuumHelp.ts` decides, for
the pill, the Robot vacuums widget and the popup alike (`helpOf`):

- state `error` always counts (Roomba and most integrations);
- a reported problem (`error`, `error_message`, or Shark's `last_error_message` with a
  `last_error_code` above 0) counts while the vacuum is paused or stopped away from its dock;
- while it still says cleaning or returning, the problem only counts when it was not there yet as
  that state began: one look in HA's history per state change (`useStartLookup`). Shark never
  reports `error` and can keep an old code. A low battery doesn't count on the way home.

Docked or moving again = no pill. **Clear** keeps the vacuum's `last_changed` in this browser
(`haview.vacuumPillCleared`), so it hides the pill on that screen only; the mark goes away once the
vacuum was helped, also when this screen was off in between.

## Plex viewer pills (2026-12-09)

House pill option **Plex** (`header.plex`, default on): one pill per stream, "<user> · <title>",
with the player in the tooltip; tap opens the Plex sensor. Source: Home Assistant's Plex server
sensor (unit `watching`, e.g. `sensor.unraid_plexserver`), whose attributes are one per stream,
`"<user> - <player>": "<title>"`. It covers every player, at home or away; it can't tell home
from away (HA's Plex integration doesn't expose that).
