# Page header

Settings → Look → Page header (Off / Main page / All pages), and **Pills, alerts & weather…** for its options (`settings.header`, per profile).

## House pills
Lights on, locks, doors and windows open (`header.lights|locks|open`). Tapping a pill opens `HouseListDialog`: the entities behind it grouped by area, in Home Assistant's floor order. Area and floor names come from one `/api/template` call (`src/lib/ha/areaOf.ts`, cached per session). Lights have a switch per row and "Turn all off"; any row opens the device's details.

## Alert pills
`header.alerts` are the alert ribbon's "show while…" rules (same shape and editor, `src/elements/AlertRulesEditor.tsx`). A pill shows only while its rule holds, reading "name · reason" (`alertReason`), and opens the device's details. The options dialog lists any alert ribbons: **Copy rules**, then **Remove ribbon** once all its rules are in the header.

## Weather popup
Tapping the clock/date/weather opens `WeatherPopup`: the weather card, large. Settings in `header.weather` (entity, forecast days, text size); until changed, it copies the first weather card on any page. It closes by itself after `header.weatherClose` seconds (default 30, 0 = never); a tap inside restarts the countdown (the bar along the bottom).

## Tile size without dragging
In Tiles edit mode every tile has a size button (bottom left) that opens a list of the sizes that widget supports. Dragging the corner still works.
