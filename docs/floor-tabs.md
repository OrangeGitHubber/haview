# Floor tabs (Home Assistant floors → nav tabs)

Settings → Pages & navigation → **Floor tabs from Home Assistant** adds one nav tab per HA
floor (page `kind: 'floor'`, id `floor-<floor_id>`).

Each tab shows its areas in one of two layouts (⚙ → Layout):

- **Room cards** (default): a 2×2 card per area with an icon badge, a climate
  line (temperature · humidity, else the number of controls), state chips
  (lights on, motion, open, locks, playing) and an optional **photo**. Without
  a photo the card is tinted with the look's accent. The badge glows while a
  light is on.
- **Panels**: the area's devices as entity cards right on the tab, up to
  *Cards per panel*.

Tapping a room (or a panel's name) opens the **room page** at
`#/floor-<floor_id>/<area_id>`: back button (the browser/phone back works
too), the room's controls, and **More in this room** with everything else
grouped by device. **Add photo** uploads a picture for the room card; the
browser makes a 1280 px copy and a pre-blurred copy (the room page header
uses the blurred one), stored like look photos in `/data/media`, saved per
profile in `floorOptions[floor_id].areaPhotos`. A room page counts as
"away from the main page" for Return to main page.

## Where the data comes from

| What | How | Size here |
|---|---|---|
| Floors, areas | `config/floor_registry/list`, `config/area_registry/list` | a few KB |
| Entities per area | one `POST /api/template` per floor (`floor_areas`, `area_entities`, `area_devices`, `device_entities`) | 25–100 KB |
| Which to hide | `config/entity_registry/get_entries` for only those ids | ~1.4 MB |
| States | the normal `subscribe_entities` feed | — |

The full entity registry is **never** loaded here: on this install it is ~70 MB
(134k entries, mostly UniFi client trackers and their sensors).

Tabs follow HA: new floors appear, deleted floors disappear, a renamed floor
renames its tab unless the tab was renamed in haview. Contents are refetched
each time a floor tab opens (the cached copy shows meanwhile, so a device moved
while the tab was closed appears there), and, debounced, while a floor tab is
open whenever HA's area/device/entity registries change.

## What shows as a card

- Not disabled, not hidden in HA, not a config/diagnostic entity.
- Domain in the floor's card types (default: lights, switches, fans, covers,
  thermostats, locks, media players, vacuums, toggle helpers).
- Not a *secondary* switch: a switch on a device that already has a main
  control (e.g. an Echo's Do not disturb / Repeat / Shuffle).
- Not unavailable (dead devices), unless pinned.
- Panels: up to *Cards per panel* (default 6), then "+N more". The room page shows all of them.

Areas named like server gear (unRAID, Server Rack, Home Assistant, network) are
hidden by default and listed under the panels.

## Cards on room pages and panels

`FloorPage` draws its cards with `options.room`, which gives `EntityCard` a
richer look (`roomFace.ts`, `roomFace.module.css`). Cards on normal pages are
unchanged.

- Icon badge in the card's colour: its state (`stateTone`), the kind of sensor
  (`kindColor`: orange temperature, blue humidity, yellow power and light,
  green battery), else the accent. Filled and glowing when on.
- The name leaves out what the heading above says (`options.headings`: device
  and area name). Display only; the popup and `aria-label` keep the full name,
  nicknames are never shortened.
- Numbers are big; on/off things show a small switch and the state in words;
  moments (events, last seen) read "3 h ago"; a playing player shows its cover.
- Numeric sensors in `GRAPHED` (temperature, humidity, power, light level…)
  show their last 24 h (`Sparkline`); a tap opens `GraphPopup` with low,
  average and high and a choice of 3 h to 7 d. `GRAPHED` also holds the least
  range the line's height stands for, so small wobbles stay small.
- The line runs on to now at the last reading (`useHistory(…, holdLast)`),
  because battery sensors only report changes; not when the sensor went
  unavailable. Low, high and average come from every reading, not the thinned
  out points. Holding a card still gives it a nickname.

## Options (⚙ on the floor tab, stored in `settings.floorOptions[floor_id]`)

Layout (room cards / panels), show/hide and reorder areas, card types, cards per panel, summary chips on/off, reset.
Individual devices: room page → **Choose cards** (pins / hides per entity).
Hold any entity card (here or on a grid page) to give it a haview nickname
(`settings.entityNames`, per profile; HA's name stays the source, a ✎ marks
renamed cards and its tooltip shows HA's name). Code: `src/lib/names.ts`.
Options survive turning floor tabs off and on; a tab rename does not.

Code: `src/lib/ha/floors.ts`, `src/views/floor/`.

## Motion on room cards

`areaSummary` (floorModel.ts) looks at every binary sensor in the area whose device class is motion, occupancy or presence, plus UniFi Protect smart detections (`*_person_detected`, `*_vehicle_detected`, `*_animal_detected`, which have no device class in HA).

- **Live** (a sensor is on): the room card flashes once, then its edge pulses in the motion colour (`--tone-motion`). A corner icon and a chip show what was seen: Person, Vehicle, Animal or Motion, in that order of preference.
- **Recent** (cleared less than `floorOptions.motionHold` seconds ago, default 60): a steady soft edge and a dimmed icon. 0 = live only. Set in the floor options under "Motion stays on".
- A `motion` sensor that has been on for more than an hour is treated as stuck and ignored (occupancy and presence sensors are not).
- UniFi cameras report each movement for roughly 10–25 seconds (measured 2026-12-09: kitchen 18 s, garage 17 s, G5 Pro 24 s, doorbell 9 s on average).
- The "recent" check uses a clock that ticks every 5 s while a floor page is open. Only opacity is animated, so it stays cheap on the Pi.
