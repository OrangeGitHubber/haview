# Connections

**Settings → Connections** holds every outside service haview talks to, for every screen at once.
Only Home Assistant is required. Everything else is optional: a widget whose service isn't
connected says so and links here.

| Connection      | Can there be several? | Used by                                                              |
| --------------- | --------------------- | -------------------------------------------------------------------- |
| Home Assistant  | No (required)         | The whole dashboard                                                  |
| EnvView         | Yes                   | EnvView pages (Settings → Plugins), one per EnvView                  |
| Plex            | No                    | Recently added, Now playing, the Plex column in the FW tile          |
| Infinite Campus | No                    | Assignments                                                          |
| UniFi           | No                    | Network traffic and blocking (FW tile), device names and pictures    |
| Unraid          | No                    | haview's own view of the server (its key is not EnvView's)           |
| Slack           | Yes, one per channel  | System alerts (see [system-alerts.md](system-alerts.md))             |
| Discord         | Yes, one per channel  | System alerts                                                        |
| Incoming webhook| Yes                   | System alerts: an address senders post to                            |
| Change messages | No                    | A message for each PIN entry (see [change-history.md](change-history.md)) |

## Adding or changing one

1. Open **Settings → Connections** and press **Connect …** (or **Change**).
2. Fill in the address and the login or key. Each field says where to find it.
3. Press **Check and save**. haview tries it from its server first and saves it only when it works.
   Some connections also say what they can do, for example whether a UniFi account may block apps,
   or that an Unraid key is an admin key when a Viewer key would do.

**Test** checks a saved connection again. The chip on each connection shows when it last worked,
or why it doesn't.

## Safety rules

- **Passwords and keys are write-only.** They stay on the haview server, in
  `/data/connections/<kind>.json` (mode 600). The page only learns that one is saved, and since when.
  They are never part of profiles or exports.
- **A new address forgets the saved secrets.** Change the address (or the UniFi or school username)
  and the password or key must be typed again, so a changed address can't be used to collect a saved
  one. haview also doesn't follow redirects: a secret only goes to the address you entered.
- **Plain `http://` only inside the home.** A private address (192.168.x.x, 10.x, `.home`, a
  container name) may use `http://`; any other needs `https://`.
- **Who may change connections:** only the logins in `HAVIEW_ADMIN_EMAILS` (or, when that isn't
  set, `TRAFFIC_BLOCK_EMAILS`). With neither list, nobody may (only Home Assistant's very first
  setup works without it).
- **Confirm it's you, every time.** Changing, testing or removing a connection also needs the PIN
  and a confirmation: a **passkey** (Face ID, fingerprint, Windows Hello) or, as a backup, a 6-digit
  code from an **authenticator app**. It counts for 10 minutes, on that screen only. (Google can't
  be made to ask for the password again, so a second Google sign-in proves nothing.)
  - **The first one** needs the setup code haview writes to its log at start, in the line that
    starts with `stepup:` (Unraid → Docker → haview → Logs). So only someone who can see the server
    can set it up. After that, adding or removing a passkey or the app needs a confirmation first.
  - **Add a passkey on each device** you change settings from: under **Ways to confirm it's you**,
    once confirmed. A passkey works only at the address in `PUBLIC_URL`.
  - **Lost every device?** Delete `stepup.json` in haview's data folder and restart; the log shows a
    new setup code.
  - An authenticator code works once, and five wrong codes stop all tries for 15 minutes.
- **Shared screens:** sign wall screens and kiosks in with a Google account of their own that is
  in `ALLOWED_GOOGLE_EMAILS` but not in `HAVIEW_ADMIN_EMAILS`. They can show everything and can
  never change connections, even with the PIN.
- **Infinite Campus can't be locked by haview.** After a refused login, haview never tries that
  login again for an hour, and after two refused logins in an hour (widget and Test together) it
  tries nothing until the hour is over.

## Container settings still work, and win

The older container variables keep working. When one is set, that connection shows **Set by the
container** and can't be changed in haview:

| Connection      | Variables                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------- |
| Plex            | `PLEX_URL`, `PLEX_TOKEN` (or `PLEX_TOKEN_FILE`)                                                      |
| Infinite Campus | `CAMPUS_URL`, `CAMPUS_DISTRICT`, `CAMPUS_USERNAME`, `CAMPUS_PASSWORD` (or `_FILE`)                   |
| UniFi           | `UNIFI_HOST`, `UNIFI_SITE`, `UNIFI_USERNAME`, `UNIFI_PASSWORD`, `UNIFI_API_KEY` (or `_FILE`), `UNIFI_VERIFY_TLS` |
| Unraid          | `UNRAID_URL`, `UNRAID_API_KEY` (or `UNRAID_API_KEY_FILE`)                                            |
| Change messages | `CHANGES_ACTION`, `CHANGES_CHANNEL`                                                                 |

To manage one in haview instead, remove its variables from the container and restart it.

Google sign-in (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_GOOGLE_EMAILS`, `PUBLIC_URL`)
stays in the container on purpose: it guards the settings page itself.

## Moving from an older haview

On its first start, haview copies `/data/connection.json` (Home Assistant) and
`/data/plugins/envview.json` (EnvView) into `/data/connections/`. The old files are left as they
are, so an older haview started on the same `/data` still works.

## For developers

- `server/connections.mjs`: the kinds, the store, the checks and `/config/connections`.
- A module registers its check with `registerTest(kind, fn)`, reads its settings with
  `getConnectionConfig(kind, id?)` at each use (never once at start), clears its caches in
  `onConnectionChange(kind, fn)`, and reports how a use went with `reportStatus(kind, id, …)`.
- `src/views/settings/ConnectionsSettings.tsx`: the Settings tab.
