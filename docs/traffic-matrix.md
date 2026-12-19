# Network traffic matrix tile

A grid tile that shows **devices × apps**: how much each device used each app
in the last 5 min / 15 min / 30 min / 1 h / 24 h / 7 d, read from the UniFi
gateway's traffic identification (DPI). Clicking a cell can **block that app
for that device** with a UniFi firewall policy.

## How it works

- `server/unifi.mjs` logs in to UniFi Network with a local account and serves
  `/unifi/status`, `/unifi/traffic`, `/unifi/live`, `/unifi/names`,
  `/unifi/block` and `/unifi/block-device` (all behind the normal haview login).
- One `GET /v2/api/site/<site>/traffic?start&end` call returns every device's
  per-app bytes for the window. UniFi keeps this in ~5-minute buckets, so
  "5 min" really covers the last 5–10 minutes.
- The **Now** column is each online device's current download rate
  (`/stat/sta`, refreshed every 15 s). It is per device, not per app.
- The **24 h ↓** column is each device's total download over the last 24 h,
  all apps, whatever window is selected (refreshed every 5 min); the bar is
  relative to the busiest shown device, which gets a 🏆.
- The **Other** column is the traffic of every app that has no column of its
  own, for the selected window, so a row always adds up. It can be hidden in
  the tile's settings.
- App cells and **Other** count download plus upload; **24 h ↓** and the
  traffic flow below count download only.
- Apps are identified by UniFi's compound DPI id = `category × 65536 + app`
  (the same id UniFi firewall policies use).
- Cell outlines: **solid red + ⛔** = a haview block is on; **dotted red** =
  a hand-made UniFi rule blocks it; **dashed red** = a hand-made rule blocks
  it only at scheduled times.

## Where did it go: the traffic flow

Click a device's **24 h ↓** number (or its **Other** cell, for the selected
window) to see its download as strings that fan out from the total to groups
and then to apps. More strings means more traffic.

- Click a **group** to open it on its own; **←** goes back.
- Click an **app** for its exact numbers, to move it to another group, or to
  block it (same rules and PIN as a cell).
- **Traffic flow look** in the tile's settings switches between **Strings**
  (more strings = more traffic) and **Sankey** (solid bands, thicker = more
  traffic).
- Small apps are gathered as "N more"; click that to see them.

There are 10 standard groups (Social, Video & music, Games, Calls & messages,
Apple services, Google & Microsoft, Work & tools, Downloads & VPN, Web &
encrypted, Unidentified). In the tile's settings, **Traffic groups** lets you
add, rename, recolour and delete groups and choose their apps. An app is
always in one group; the groups apply to every device in the tile.

## Blocking

- A block is a UniFi zone firewall policy named `haview: block <app> – <device>`
  (source = the device's MAC in its network's zone, destination = the app in
  the External zone). Unblocking disables it; it is never deleted, so the next
  block just re-enables it.
- haview only ever edits policies whose name starts with `haview: `.
- Only logins listed in `TRAFFIC_BLOCK_EMAILS` see the Block button. Writes
  also need the same-origin `X-Haview: 1` header (CSRF guard).
- If an earlier hand-made **ALLOW** rule matches the same app (for example
  "Allow Spotify on KIDS"), UniFi applies it first; the tile warns about this.
- After every block, unblock or undo that changes a rule, haview **reconnects
  the device's Wi-Fi** (about 4 s later, so the gateway has the new rule
  first). Otherwise connections that were already open can keep going for a few
  minutes. The device drops off Wi-Fi for a few seconds; changes in quick
  succession give one reconnect. Wired devices can't be reconnected this way
  (the message says so), content an app already loaded stays visible, and a
  phone can still use mobile data. Rules switched in the UniFi app itself don't
  trigger this.
- Phones with a *rotating* private Wi-Fi address get a new MAC and escape the
  block. Set the phone's Private Wi-Fi Address to **Fixed**.

## PIN for changes (public screens)

Wall screens are usually in shared rooms, so changes can need a **PIN** on
top of the login check. It is **one PIN for everything**: firewall blocks on
this tile and every settings change on every screen.

- Anyone signed in can **view**. A locked screen asks for the PIN on an
  on-screen keypad (a physical keyboard works too) before it opens
  **Settings** or **edit mode** (✏️), before a block / unblock / undo, and
  before any other change it would save (a nickname, moving an app to another
  traffic group, …). Cancel undoes that change.
- A correct PIN unlocks that screen for **5 minutes after the last change**
  (every change restarts the time). A green **🔓 Unlocked · N min · Lock**
  badge at the top shows this; tap it to lock straight away.
- **5 wrong PINs lock changes for 15 minutes** (for everyone); every attempt
  is logged in the container log.
- **Settings → History** lists every PIN entry and what was changed with it, on
  which screen. A block's own popup in this tile says when that block was last
  switched. haview can also post a message for each PIN entry; see
  [change-history.md](change-history.md).
- The server checks the PIN and hands out a short-lived token per screen and
  login; the browser never stores the PIN. Settings saves, uploads, shared
  pills, the Home Assistant and plugin connections and blocks are all refused
  without a valid token, so an old or locked screen can't overwrite settings.
  (Only the very first Home Assistant setup, before any connection exists, is
  allowed without it.)
- Changes a screen makes on its own (floor tabs following Home Assistant)
  stay on that screen while it is locked.
- Where the PIN comes from, in order: `TRAFFIC_PIN` (fixed, change it in the
  container), `TRAFFIC_PIN_FILE` (recommended), or, with neither, a PIN set in
  haview itself (stored in `/data/secrets/haview_pin`). If `TRAFFIC_PIN_FILE`
  is set but can't be read, changes stay **locked** (fails closed). Changing
  the file takes effect immediately, no restart.
- **Settings → System → PIN for changes** sets, changes or (for a PIN set in
  haview) removes it, 4 to 12 digits. Only logins in `TRAFFIC_BLOCK_EMAILS`
  may do this (anyone signed in when that list is empty). Other screens then
  need the new PIN.

```bash
read -rs PIN && printf %s "$PIN" > /mnt/user/appdata/haview/secrets/traffic_pin && chmod 600 /mnt/user/appdata/haview/secrets/traffic_pin
```

Voice recognition was considered instead and rejected for this: Home
Assistant has no built-in speaker verification, and community speaker-ID
add-ons guess *who* is talking for personalisation; a recording or a
similar voice can pass.

## Sections and sub headings

Devices are shown in **sections**, each with a heading and a gap before it,
and a section can hold **sub headings** (groups) that split it further, for
example "Personal devices" › "Kid's devices", or a section "Alexas" or
"TVs". All of it is set in the tile's settings (⚙️ on the tile in edit mode →
**Sections**):

- **+ New section** / **+ Sub heading**, rename them, move sections and sub
  headings up or down, delete them (a deleted sub heading's devices stay in
  its section; a deleted section's devices leave the tile).
- An **icon** per section heading (the device type icons). An empty heading
  is not drawn.
- **View only** per section or per sub heading: no Block buttons, and
  clicking the name explains why. Use it for the NAS/Unraid, VMs, Home
  Assistant, Plex, the gateway: blocking those would take down services,
  possibly haview itself.
- **+ Add devices** in a section or sub heading (type to search; a device
  that is somewhere else moves). Tap a device chip for ‹ › to change its row
  order; × takes it off the tile.
- A section with no devices can show the **busiest N** devices that are not
  in another section instead.
- The **Devices** list below has a section picker per device, which does the
  same as + Add devices.

A device is in one place at most. Devices directly in a section come first,
then each sub heading with its devices (slightly indented).

The first section uses the accent colour and gets the 🏆 for the most data in
24 h. Every other section has blue-grey heat. Each section has its own heat
and 24 h bar scales, so a busy server or TV doesn't wash out the phones.

Options: `sections: [{ id, title, icon?, viewOnly?, busiest?, devices: [mac],
groups: [{ id, title, viewOnly?, devices: [mac] }] }]` (src/elements/
trafficSections.ts). Tiles from before sections had `devices`,
`infraDevices` and `mediaDevices`; `sectionsOf()` reads those as "Personal
devices" plus "Network, servers & media" with the sub headings "Network &
servers" (view only) and "Media", and the first change in the editor saves
them as `sections`.

## Device pictures

Next to each name the tile shows the device's picture from UniFi's own device
catalogue (the pictures UniFi shows in its client list), loaded from
Ubiquiti's public site (static.ui.com). `server/devicePictures.mjs` picks it
the same way EnvView does:

1. the device type picked by hand in UniFi (client → device type),
2. a model number in the name (e.g. "HS103") that matches a catalogue entry,
3. UniFi's automatic guess, but only when it agrees with the name or the
   network-card maker (UniFi often takes laptops for smoke detectors).

Otherwise, or when the picture doesn't load, the tile shows its own symbol
for the device type. A type picked by hand in the tile settings also shows
the symbol. To give a device a picture, set its device type in UniFi.
Tile setting **Device pictures**: *From UniFi* (default) or *Symbols only*.
The catalogue (`fingerprint_devices/0`) is fetched once a day.

## Blocking a whole device

Click a **device name** → **Block all internet**. This is one policy per
device, `haview: block internet – <device>` (device MAC → External zone,
any traffic). Home-network traffic (printer, casting, Home Assistant) is not
affected. Like app blocks, unblocking only disables it. The device's row turns
red and dims while blocked; hand-made UniFi rules that already block the whole
device (e.g. "XXX BLOCK devices completely to EXTERNAL XXX", when enabled)
are listed in the dialog.

## App names

UniFi reports apps as numbers. Names come from, in order:

1. the tile's own **Rename** fields (settings dialog),
2. the UniFi Network integration API (`UNIFI_API_KEY[_FILE]`) when set,
3. a small built-in list (YouTube, TikTok, Spotify, Instagram).

## Setting it up

The tile is optional. Without the settings below, haview works as before and
the tile says "UniFi is not set up for haview".

### 1. Requirements

- A UniFi console running **UniFi Network 9 or newer** (UDM, UDM Pro/SE, UDR,
  UCG, Cloud Key Gen2+ or a self-hosted Network app). The tile reads the v2
  traffic API those versions have.
- **Traffic Identification** switched on: UniFi Network → Settings →
  Security (or Traffic & Firewall, depending on version) → *Traffic
  Identification*. Without it the tile stays empty.
- Zone-based firewall (Network 9+) for blocking. Viewing works without it.

### 2. A local UniFi account for haview

UniFi OS → **Admins & Users** → **Add Admin**:

| Field | Value |
|---|---|
| Username | e.g. `haview_local` |
| Restrict to local access only | **on** (no Ubiquiti cloud account) |
| Two-factor / MFA | **off**: haview logs in without a person present |
| Network role | **Site Admin**. *View Only* is enough if you never block (leave `TRAFFIC_BLOCK_EMAILS` unset) |
| Protect / other apps | None |

Use a long random password and give haview its own account, so it can be
removed without touching yours.

### 3. Network API key (optional, for app names)

UniFi Network → **Settings → Control Plane → Integrations → Create API Key**
(name it e.g. `haview`). Without a key the tile shows apps as numbers
("App 4/112") plus a few built-in names, and you can rename them in the tile
settings. With it, all ~2,000 apps get their UniFi names.

### 4. Network access

The haview container must reach the UniFi console on **TCP 443**. On a flat
home network that already works. If haview runs on an isolated VLAN/zone that
UniFi blocks from the gateway (a common hardening step), add a firewall rule
that **allows** the haview host's IP → the console IP, TCP 443 only, and put
it above the block rule. Symptom when this is missing: the tile and the
container log say *"No answer from UniFi at https://… Check that this
container's network may reach the UniFi console on TCP 443"*.

Quick test from the Docker host:
`docker exec haview node -e "require('https').get({host:'<console-ip>',rejectUnauthorized:false},r=>console.log(r.statusCode))"`
should print a status code (e.g. 200), not hang.

### 5. Store the secrets

Prefer files over putting the password/key in plain env vars (they then don't
show up in `docker inspect` or the Unraid template). Put them in the folder
that is already mapped to `/data`:

```bash
# on the Docker host (Unraid example: appdata is mapped to /data)
mkdir -p /mnt/user/appdata/haview/secrets && chmod 700 /mnt/user/appdata/haview/secrets
read -rs P && printf %s "$P" > /mnt/user/appdata/haview/secrets/unifi_password
read -rs K && printf %s "$K" > /mnt/user/appdata/haview/secrets/unifi_api_key
chmod 600 /mnt/user/appdata/haview/secrets/*
```

(`read -rs` waits silently for you to paste, then Enter.) Inside the container
these are `/data/secrets/unifi_password` and `/data/secrets/unifi_api_key`.

### 6. Connect it

**Easiest:** open **Settings → Connections → UniFi**, enter the console address, the
local username and password, and the API key, then **Check and save**. It also tells you
whether the account may block apps ([Connections](connections.md)). Then skip the
`UNIFI_*` rows below; `TRAFFIC_BLOCK_EMAILS` and `TRAFFIC_PIN_FILE` still go on the
container.

**Or in the container** (variables win over Settings). **Unraid** (Docker tab → haview →
Edit → *Add another Path, Port, Variable…* → Variable, once per row):

| Key | Value |
|---|---|
| `UNIFI_HOST` | `https://<console-ip>` |
| `UNIFI_USERNAME` | `haview_local` |
| `UNIFI_PASSWORD_FILE` | `/data/secrets/unifi_password` |
| `UNIFI_API_KEY_FILE` | `/data/secrets/unifi_api_key` |
| `TRAFFIC_BLOCK_EMAILS` | the Google login(s) allowed to block, comma-separated |
| `TRAFFIC_PIN_FILE` | `/data/secrets/traffic_pin` (recommended on shared screens) |

**Docker Compose**: see the commented block in
[`deploy/docker-compose.yml`](../deploy/docker-compose.yml).

`TRAFFIC_BLOCK_EMAILS` only works for logins that are **also** in
`ALLOWED_GOOGLE_EMAILS` (they have to be able to sign in first). Everyone else
who can sign in sees the tile read-only.

### 7. Add the tile

Apply/restart the container, then in haview: edit a page → **Add element** →
**Network traffic matrix**, and pick devices/apps in its settings (gear
badge). Tip: give it its own page with *Fit height* on.

### Troubleshooting

The container log (`docker logs haview`) prints a hint at startup for common
mistakes (unreadable secret file, block email not in the allow-list, missing
settings) and a specific message when something fails:

| Message | Fix |
|---|---|
| *No answer from UniFi* / *Can't connect to UniFi* | Network access (step 4), or wrong `UNIFI_HOST` |
| *Can't find the host …* | Typo in the host name; use the IP |
| *UniFi rejected the login* | Wrong username/password, or MFA is on for that account |
| *UniFi rejected the Network API key* | Create a new key (step 3); apps show as numbers meanwhile |
| *certificate this container doesn't trust* | Unset `UNIFI_VERIFY_TLS` (the console's certificate is self-signed) |
| *Your login may view traffic but not block it* | Add that login to `TRAFFIC_BLOCK_EMAILS` (and `ALLOWED_GOOGLE_EMAILS`) |
| *The PIN file can't be read, so changes are locked* | Create the file from `TRAFFIC_PIN_FILE` (see "PIN for changes"); until then no screen can save settings either |
| *Too many wrong PINs* | Wait 15 min (or restart the container) |
| Tile empty, no error | Traffic Identification is off, or the window is too short (try 24 h) |

## Configuration (container env)

| Variable | Needed | Meaning |
|---|---|---|
| `UNIFI_HOST` | yes | the console, e.g. `https://192.168.1.1` (`https://` is added if missing) |
| `UNIFI_USERNAME` | yes | local UniFi admin for haview (Network: Site Admin, local access only, no MFA) |
| `UNIFI_PASSWORD` / `UNIFI_PASSWORD_FILE` | yes | its password (prefer the file) |
| `UNIFI_API_KEY` / `UNIFI_API_KEY_FILE` | no | Network API key, for app names |
| `UNIFI_SITE` | no | default `default` |
| `UNIFI_VERIFY_TLS` | no | `true` to verify the controller's certificate (off by default: self-signed) |
| `TRAFFIC_BLOCK_EMAILS` | no | comma-separated logins allowed to block; unset = view only |
| `TRAFFIC_PIN` / `TRAFFIC_PIN_FILE` | no (recommended) | one PIN for every change: blocks and settings; see "PIN for changes" |
| `CHANGES_ACTION`, `CHANGES_CHANNEL` | no | a message for each PIN entry; see [change-history.md](change-history.md) |
