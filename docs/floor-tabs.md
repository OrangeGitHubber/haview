# Floor tabs (Home Assistant floors → nav tabs)

Settings → Pages → **Floor tabs from Home Assistant** adds one nav tab per HA
floor (page `kind: 'floor'`, id `floor-<floor_id>`). Each tab shows a panel per
area on that floor, with the area's devices as normal entity cards, a summary
line (lights on, temperature, humidity, motion, open doors, locks, playing),
and an area popup (tap the area name) with everything in the area grouped by
device.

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
- Up to *Cards per area* (default 6), then "+N more".

Areas named like server gear (unRAID, Server Rack, Home Assistant, network) are
hidden by default and listed under the panels.

## Options (⚙ on the floor tab, stored in `settings.floorOptions[floor_id]`)

Show/hide and reorder areas, card types, cards per area, summary on/off, reset.
Individual devices: area popup → **Choose cards** (pins / hides per entity).
Options survive turning floor tabs off and on; a tab rename does not.

Code: `src/lib/ha/floors.ts`, `src/views/floor/`.
