# Dryer: running and done

A header pill while the clothes dryer runs (*Dryer · 42 min*), then a teal banner on every screen
and a green pill, *Dryer is done*, until someone taps **Clear** or the dryer starts again.

Home Assistant decides, haview shows it. It needs a power sensor on the dryer: a clamp in the
electrical panel, or a plug that measures (and can take) the load.

## Why not simply "0 W = done"

A dryer's heater goes on and off all the time while it dries, so one reading of 0 W means nothing.
Many clamps also sit on the one hot wire that feeds only the heater, and then the turning drum
doesn't show at all. So a load counts as done after a while **without heat**. Look at your own
dryer's history first: take a time well above its longest normal pause. In the house this was made
for, pauses are under a minute, at most about 2.5, and the wait is 5 minutes.

What it can't know: a cool-down without heat still running, or someone who opens the door for longer
than the wait. The second gives a "done" that goes away by itself when the heat is back.

## Home Assistant

Copy [dryer.yaml](dryer/dryer.yaml) to `/config/packages/`, add it under `homeassistant: packages:`,
change `sensor.dryer_power`, the 500 W and the 300 seconds to fit your dryer, and put your own
notification in place of `notify.notify`. Then reload *Template entities*, *Input booleans* and
*Automations*.

| Entity | What it is |
| --- | --- |
| `binary_sensor.dryer_running` | On while a load runs. `started`, `last_heat` (to about 30 s); of the last load: `ended`, `minutes` |
| `input_boolean.dryer_done` | On from the end of a load of 5 minutes or more, until Clear or a new load. Its name is the banner's text |

The reminder automation repeats every 10 minutes between 7 AM and 10 PM while the helper is on.

## haview

- **Settings → Header → House pills → Dryer** (`header.dryer`, default on). Tap the pill for the times
  and, once it is done, **Clear**. The drum in the picture turns while the load runs, and glows while
  the heater is on: no glow for a while (*COOL*) means a cool-down, or that the dryer has just stopped.
- **Settings → Alarms → Dryer alarm** (`dryerAlarm`, default on) and its helper (`dryerEntity`).
  **Clear** takes two taps. The banner waits behind a package, the internet alarm and water.

Without these entities nothing shows. Code: `src/lib/ha/dryer.ts`, `DryerAlarm.tsx`, `DryerDialog.tsx`,
`DryerDrawing.tsx`.

The dryer drawing is adapted from
[Appliance Électroménager Cards](https://github.com/skyrotter/ha-appliance-electromenager-cards) by
skyrotter and contributors, MIT License
([full text](../public/licenses/appliance-electromenager-cards.txt)).
