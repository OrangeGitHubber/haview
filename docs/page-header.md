# Page header

Settings → Look → Page header (Off / Main page / All pages), and **Pills, alerts & weather…** for its options (`settings.header`, per profile).

## House pills
Lights on, unlocked locks, doors and windows open (`header.lights|locks|open`). The lock pill ("1 unlocked") is the lock's bolt and shows only while a lock is unlocked; the open pill ("1 door open") is the door/window sensors (binary_sensor door/window/opening/garage_door, garage/door/gate covers). "Lights on" counts light entities plus switches with the light label (`header.lightLabel`, an HA label id, default `lights` = "Lights") or whose name says light or lamp. Extra groups (`header.lightGroups`: label + pill name, e.g. "Kids lights") get their own pill while any member is on; members still count in "lights on". A label counts on the entity or on its device (`labelsOf`, device labels from `config/device_registry/list`). Labels are read with `config/label_registry/list` (`src/lib/ha/labels.ts`) (smart wall switches, lamp plugs: `src/lib/lightish.ts`; room cards use the same rule), and only real ones: not light groups, and not device settings such as status LEDs and button backlights (HA's entity category `config`/`diagnostic`, or hidden), read with `config/entity_registry/get_entries` (`src/lib/ha/registryFlags.ts`). Per-light overrides in `header.lightCount` (options → Lights counted → Choose…). Tapping a pill opens `HouseListDialog`: the entities behind it grouped by area, in Home Assistant's floor order. Area and floor names come from one `/api/template` call (`src/lib/ha/areaOf.ts`, cached per session). Lights have a switch per row and "Turn all off". Locks have a lock switch (green locked, red unlocked): locking is one tap, unlocking asks for a second tap within 4 s. Any row opens the device popup.

## Alert pills
Drawn by `src/elements/AlertPill.tsx` (round tinted icon, name, reason; red alerts have a soft ring pulse), the same component the alert ribbon uses. Tapping one opens `DevicePopup`: the device's own entity card, big, with its state in words (Locked, Wet, Open, On…), tap to toggle like on the pages, plus room, "changed … ago" and the extra light/thermostat/player controls.

`header.alerts` are the alert ribbon's "show while…" rules (same shape and editor, `src/elements/AlertRulesEditor.tsx`). A pill shows only while its rule holds, reading "name · reason" (`alertReason`), and opens the device's details. The options dialog lists any alert ribbons: **Copy rules**, then **Remove ribbon** once all its rules are in the header.

## Weather popup
Tapping the clock/date/weather opens `WeatherPopup`: the weather card, large. Settings in `header.weather` (entity, forecast days, text size); until changed, it copies the first weather card on any page. It closes by itself after `header.weatherClose` seconds (default 30, 0 = never); a tap inside restarts the countdown (the bar along the bottom).

## Tile size without dragging
In Tiles edit mode every tile has a size button (bottom left) that opens a list of the sizes that widget supports. Dragging the corner still works.
