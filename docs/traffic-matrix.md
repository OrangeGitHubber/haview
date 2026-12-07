# Network traffic matrix tile

A grid tile that shows **devices × apps**: how much each device used each app
in the last 5 min / 15 min / 30 min / 1 h / 24 h / 7 d, read from the UniFi
gateway's traffic identification (DPI). Clicking a cell can **block that app
for that device** with a UniFi firewall policy.

## How it works

- `server/unifi.mjs` logs in to UniFi Network with a local account and serves
  `/unifi/traffic`, `/unifi/live` and `/unifi/block` (behind the normal
  haview login).
- One `GET /v2/api/site/<site>/traffic?start&end` call returns every device's
  per-app bytes for the window. UniFi keeps this in ~5-minute buckets, so
  "5 min" really covers the last 5–10 minutes.
- The **Now** column is each online device's current download rate
  (`/stat/sta`, refreshed every 15 s). It is per device, not per app.
- The **24 h ↓** column is each device's total download over the last 24 h,
  all apps, whatever window is selected (refreshed every 5 min); the bar is
  relative to the busiest shown device, which gets a 🏆.
- Apps are identified by UniFi's compound DPI id = `category × 65536 + app`
  (the same id UniFi firewall policies use).
- Cell outlines: **solid red + ⛔** = a haview block is on; **dotted red** =
  a hand-made UniFi rule blocks it; **dashed red** = a hand-made rule blocks
  it only at scheduled times.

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
- Phones with a *rotating* private Wi-Fi address get a new MAC and escape the
  block. Set the phone's Private Wi-Fi Address to **Fixed**.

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

## Configuration (container env)

| Variable | Needed | Meaning |
|---|---|---|
| `UNIFI_HOST` | yes | e.g. `https://192.168.10.1` |
| `UNIFI_USERNAME` | yes | local UniFi admin for haview (Network: Site Admin, local access only, no MFA) |
| `UNIFI_PASSWORD` / `UNIFI_PASSWORD_FILE` | yes | its password (prefer the file) |
| `UNIFI_API_KEY` / `UNIFI_API_KEY_FILE` | no | Network API key, for app names |
| `UNIFI_SITE` | no | default `default` |
| `UNIFI_VERIFY_TLS` | no | `true` to verify the controller's certificate (off by default: self-signed) |
| `TRAFFIC_BLOCK_EMAILS` | no | comma-separated logins allowed to block; unset = view only |
