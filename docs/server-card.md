# Server card

A tile (Add → **Server card**) for one machine: a server, router, Raspberry Pi or virtual machine. It holds any Home Assistant entities you pick, each drawn the way you set it, so the whole machine reads at a glance. User steps are in the [guide](guide/3-widgets.md#server-card).

![Server cards](images/w-server.png)

![More server cards: one with two things to watch, a gateway, a Raspberry Pi and an offline VM](images/ex-servers.png)

## Data

Everything comes from Home Assistant; the card needs no connection of its own. Useful integrations:

| Machine | Integration | Gives |
| --- | --- | --- |
| Unraid | Unraid | CPU, RAM, temperatures, power, array and per-disk use, spin and health, containers and VMs as switches, container updates, parity check, mover, up since |
| UniFi gateway | UniFi Network | CPU and memory use, uptime, state, firmware update |
| UniFi Protect console | UniFi Protect | recorder storage use (always full: tick **Full is normal**) |
| Linux, Raspberry Pi, a VM | Glances (`glances -w --disable-webui --password`, Glances 4.x: HA reads API 4) | CPU, memory, disk use, temperatures, network rates, load, uptime |
| The Home Assistant machine | System Monitor | the same, for the machine HA runs on (enable the sensors you want) |

## Kinds

| Show as | Part | Looks like |
| --- | --- | --- |
| Dial | top | 240° arc with amber and red marks, value in the middle, a second line under the name |
| Number + trend | top | big number with the last 24 hours as a line behind it |
| Tile | top | tinted box (state colour) with a fill bar, or the trend for temperatures and numbers without a scale |
| Meter | middle | one row: name, a 20-segment bar (green / amber / red by the limits), value; the trend when there's no scale |
| Drive bays | middle | one bay per disk: fill = % used, LED green spinning / grey asleep (zz) / red health problem; striped when there is no use sensor. The parity drive shows the array's parity instead: **Valid** / **Invalid** or the progress of a running check, and how long ago the last finished check was (`…_parity_valid`, `…_parity_check_running`, `…_parity_progress`, `…_last_parity_check`; the last one is off by default in HA). A pool's second drive (`cache2` next to `cache`, taken to be a mirror) is left out unless it has a problem |
| Dots | middle | one dot per switch (green on, grey off, red ring not reporting, blue ring update available) and "45 of 52 running · 1 update" |
| Chip | bottom | icon, name, value |
| Status light | bottom | coloured lamp, name, state in words |

States read as words where HA gives a device class: `update` → Update / Up to date, `problem` → Problem / OK, `running` → Running / Idle, `connectivity` → Connected / Offline. Numbers: `%` gets a 0–100 scale (amber 60, red 85), temperatures 20–100 °C / 68–212 °F (amber 70 °C, red 85 °C); everything is overridable per metric. Units: MiB/GiB shown as MB/GB, bit rates shortened, temperatures as °, word units ("containers") left off.

## Suggestions

Picking a device (`serverModel.ts` `suggest()`) looks at its enabled entities, also while the machine is offline (HA keeps their units):

- dials (★) for CPU (amber 75, red 90), memory (amber 80, red 92, the used amount as the second line) and the CPU temperature;
- drive bays from `…_disk_<name>_usage / _health / _spin_status` (parity first, then disks, then cache; flash/boot left out);
- meters for array, disk and storage use (amber 85, red 95; recorder storage full-is-normal);
- dots for `switch.*_container_*` and `switch.*_vm_*` (updates from `update.<same>_update` or `binary_sensor.<same>_update`);
- network in/out of the main interface as numbers;
- chips for CPU power, container updates, load and firmware; lights for parity check, mover and state;
- the uptime from a `timestamp`/`uptime` sensor named like uptime / up since / last boot.

## The big view

`ServerPopup.tsx`: the same parts in a `Modal` as tall as its contents (it scrolls), drawn with `ctx.big`: a 24 h trend under each dial, names next to the dots (off per group with `names: false`), disk temperatures under the bays.

- **What a tap opens** (`options.tap`): unset = the whole card opens the big view when it is small (under 20 rem wide or 14 rem tall, or showing only its ★ metrics), otherwise the tapped reading's popup; `detail` = always the big view; `reading` = always the reading. The header opens the big view whenever the rest of the card doesn't. The tap area is one button over the card, absent in edit mode.
- **What it shows** (`options.detail.metrics`): its own list once something was changed in the settings. Until then `autoDetail()`: the suggested set, with the card's own version of a metric where it has one (name, limits, kind), then the card's extras; containers and VMs as the machine has them now. This needs the device registry, loaded on the first open; until it is in (at most 3 s) the window says "Reading the machine…", after that it shows the card's metrics.
- `options.detail.fontScale`: its text size.
- It closes by itself after `header.weatherClose` seconds (not when opened with **Show it** from the settings). A reading's popup opens on top; Esc closes only the top one (`Modal`).

## Fitting

Any size (`freeSize`). The card measures its body after each render and on size changes of its parts (icons and trend lines arrive late):

1. too tall: drive bays and dots get smaller (dots become a bar); on a wide card the top part also goes on one line and groups of dots sit next to each other;
2. still too tall: metrics are left out one at a time: status lights, then chips, numbers and tiles, meters, groups (★ never; on a wide card meters go first, as its chips and lights share one line);
3. once it fits, the ones left out before the last are tried again, most important first, and kept if they fit;
4. if even the ★ metrics don't fit (or the card is under 210 × 150 px), only they show, filling the card.

It starts over when the card's size or its metric list changes. A card at least twice as wide as it is tall (and 640 px wide) puts the middle part beside the top part.

## Files

- `src/elements/serverModel.ts`: options, reading an entity (value, text, tone, scale), labels, icons, disk/dot discovery, suggestions
- `src/elements/ServerCard.tsx` + `serverCard.module.css`: the card and how it fits
- `src/elements/serverParts.tsx`: the header and one component per kind, shared by the card and the big view
- `src/elements/ServerPopup.tsx`: the big view
- `src/elements/ServerCardOptionsEditor.tsx` + `serverCardOptions.module.css`: settings (machine, name, second line, icon, uptime; metrics by part for the card and for the big view, each part with its own + Add; text size of each)
