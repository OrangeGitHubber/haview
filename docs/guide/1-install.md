# 1. Install and connect

[← Guide](README.md) · Next: [Pages, tiles and rooms →](2-pages.md)

Four steps, in this order. Plan about 30 minutes; most of it is the Google part, which you do once.

1. [Google sign-in](#1-google-sign-in): who may open the dashboard
2. [Start the container](#2-start-the-container)
3. [Connect Home Assistant](#3-connect-home-assistant)
4. [Set up the screens](#4-set-up-the-screens): wall tablets, a Raspberry Pi, phones

Afterwards: [protect changes with a PIN](#5-protect-changes-with-a-pin) and
[keep it up to date](#6-update-and-back-up).

## 1. Google sign-in

haview shows your home and can control it, so it never opens without a sign-in, not even on your
own network. It uses Google accounts and an allow-list of addresses you choose. There are no
haview passwords. Without the settings below the server refuses to start the dashboard and shows a
"not configured" page instead.

**You need:** a Google account to create the sign-in with (any Gmail address works), and the
address people will open haview at, for example `https://haview.example.com`. A local address
like `http://192.168.1.20:8090` works too, but Google only accepts `http://` for `localhost`, so
for other screens you need a name with `https://` (a reverse proxy such as Nginx Proxy Manager,
Caddy or Traefik, or a tunnel such as Cloudflare Tunnel or Tailscale Funnel).

1. Open [Google Cloud Console](https://console.cloud.google.com/), create a project (any name,
   for example *haview*).
2. Go to **APIs & Services → OAuth consent screen**. Choose **External**, fill in an app name
   and your email. You don't have to send it for verification: while it is in *Testing*, add each
   person's Google address under **Test users**.
3. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**, type **Web
   application**.
4. Under **Authorized redirect URIs** add your address followed by `/auth/google/callback`:

   ```
   https://haview.example.com/auth/google/callback
   ```

   It must match `PUBLIC_URL` below exactly: same `https://`, same name, no slash at the end.
5. Choose **Create** and copy the **Client ID** and the **Client secret**.

More detail: [Google sign-in setup](../google-auth-setup.md).

## 2. Start the container

haview is one container, `ghcr.io/orangegithubber/haview:latest`. It listens on port 80 inside
the container and keeps everything it saves in `/data`.

```bash
docker run -d --name haview --restart unless-stopped \
  -p 8090:80 \
  -v /path/to/haview-data:/data \
  -e GOOGLE_CLIENT_ID=1234-abcd.apps.googleusercontent.com \
  -e GOOGLE_CLIENT_SECRET=GOCSPX-... \
  -e ALLOWED_GOOGLE_EMAILS=you@gmail.com,partner@gmail.com,kitchen.screen@gmail.com \
  -e PUBLIC_URL=https://haview.example.com \
  -e HAVIEW_ADMIN_EMAILS=you@gmail.com \
  -e TZ=America/New_York \
  ghcr.io/orangegithubber/haview:latest
```

**On Unraid:** Docker → **Add Container**, repository `ghcr.io/orangegithubber/haview:latest`,
port 80 → 8090, path `/data` → `/mnt/user/appdata/haview`, and each variable below as a
*Variable*.

**With Compose:** use [`deploy/docker-compose.yml`](../../deploy/docker-compose.yml) as a start.

| Variable | Needed? | What it is |
| --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Yes | From step 1 |
| `GOOGLE_CLIENT_SECRET` | Yes | From step 1 |
| `ALLOWED_GOOGLE_EMAILS` | Yes | Everyone who may sign in, comma separated. Others get "not authorized" even after a good Google sign-in |
| `PUBLIC_URL` | Yes | The address haview is opened at, without a slash at the end. Passkeys also only work at this address. More than one address, or one with a path: see [Google sign-in setup](../google-auth-setup.md#more-than-one-address-or-a-path) |
| `HAVIEW_ADMIN_EMAILS` | Recommended | Who may change **Connections** (Home Assistant, Plex, UniFi…). Without it, and without `TRAFFIC_BLOCK_EMAILS`, nobody can change them after the first Home Assistant setup |
| `TRAFFIC_BLOCK_EMAILS` | Optional | Who may block apps in the network tile and set the PIN. Also the fallback for `HAVIEW_ADMIN_EMAILS` |
| `TZ` | Optional | The server's time zone, for its log. Each screen picks its own in Settings → Screen |
| `SESSION_SECRET` | Optional | Signs the sign-in cookies. Made and kept in `/data` when left out |
| `TRAFFIC_PIN_FILE` | Optional | A file holding the PIN, instead of setting it in haview ([PIN](#5-protect-changes-with-a-pin)) |

Connections to Plex, UniFi, Unraid, Infinite Campus and the rest are **not** container variables
any more: you enter them in **Settings → Connections**. The old variables still work and then win;
see [connections](../connections.md).

**Tip, shared screens:** give a wall tablet its own Google account (for example
`kitchen.screen@gmail.com`) that is in `ALLOWED_GOOGLE_EMAILS` but not in `HAVIEW_ADMIN_EMAILS`.
It can show and control everything, but it can never change connections.

## 3. Connect Home Assistant

**You need:** Home Assistant 2024.4 or newer, reachable **from the haview container** (the server
makes the connection, not the browser), and a long-lived access token.

1. In Home Assistant, open your profile (bottom left) → **Security** → **Long-lived access tokens
   → Create token**, name it `haview`, and copy it. It is shown once.

   Better: make a separate Home Assistant user called *haview* (Settings → People → Users) and make
   the token as that user. You can then remove it without touching your own account. Make that user
   an **administrator**: haview reads floors, areas and energy meters through Home Assistant's
   template API, which only administrators may use.
2. Open haview at your `PUBLIC_URL` and sign in with Google.
3. The first time, haview asks for Home Assistant. Enter its address as the haview server sees it,
   for example `http://192.168.1.10:8123` or `http://homeassistant.local:8123`, paste the token, and
   choose **Test & save**.

![The first-time Home Assistant screen](../images/setup-ha.png)

This is the only time you enter it. The token is kept in `/data` on the server and never sent to a
browser, so new screens just sign in. Home Assistant needs no CORS or `trusted_proxies` settings
for this.

You now see a first dashboard. Change it with ✎ ([Pages, tiles and rooms](2-pages.md)) and the
settings ([Settings](5-settings.md)).

**Later changes** to the address or token are in **Settings → Connections → Home Assistant**, and
need the admin steps in [Settings → Connections](5-settings.md#connections).

## 4. Set up the screens

Any modern browser works. Each screen signs in with Google; the sign-in lasts 30 days, then the
screen asks again.

| Screen | How |
| --- | --- |
| **Android tablet** | [Fully Kiosk Browser](https://www.fully-kiosk.com/): start URL = your `PUBLIC_URL`, turn on *Keep screen on*. Sign in once with the screen's Google account |
| **iPad** | Safari → Share → **Add to Home Screen**, open it from there, then Settings → Accessibility → **Guided Access** to keep it on haview |
| **Raspberry Pi 4/5 or any Linux box** | Chromium in kiosk mode, for example under the `cage` compositor: `cage -s -- chromium --kiosk https://haview.example.com/`, started by a systemd service. Install `fonts-noto-color-emoji` too, or emoji show as boxes |
| **Phone** | Open the address and add it to the home screen. Pick the *Phone* style profile or make one ([Profiles](5-settings.md#profiles)) |
| **Laptop** | Just a browser tab |

![haview on a phone](../images/home-phone.png)

A screen remembers which **profile** it shows (Settings → Profiles), so the kitchen tablet, the
hallway Pi and your phone can each show a different dashboard from the same server.

The dashboard reconnects by itself after a Home Assistant restart or a network drop. Kiosks never
need a manual reload.

**Live camera video** goes straight from Home Assistant to the screen (WebRTC), so a screen must
also be able to reach Home Assistant on your network for live video. Snapshots always work through
haview.

## 5. Protect changes with a PIN

On a wall screen anyone in the room can tap ✎ or Settings. A PIN stops that:

1. Open **Settings → System → PIN for changes → Set a PIN…** and enter 4 to 12 digits.
2. From now on every screen asks for the PIN before edit mode, Settings, or anything else it would
   save. A correct PIN unlocks that screen for 5 minutes after the last change; a green **Unlocked**
   badge shows this, tap it to lock at once.

Five wrong PINs lock changes for 15 minutes, for everyone. Only logins in `TRAFFIC_BLOCK_EMAILS`
may set or change the PIN (anyone signed in while that list is empty). You can also keep the PIN in
a file and point `TRAFFIC_PIN_FILE` at it; see [network traffic](../traffic-matrix.md).

Using the dashboard (turning lights on, locking a door) never needs the PIN.

## 6. Update and back up

**Update:** pull the image and recreate the container. On Unraid: Docker → haview → **Force
update**. Everything you made is in `/data` and stays.

```bash
docker pull ghcr.io/orangegithubber/haview:latest
docker rm -f haview   # then the same docker run as before
```

Turn on **Settings → System → Update banner** to get a banner asking to refresh on screens that are
still showing the old version after an update.

**Back up** the `/data` folder. It holds the connections (with their passwords and keys, so keep
the backup safe), every profile, shared alert pills, uploaded photos and saved alerts. To copy just
one profile to another install, use **Settings → System → Export settings…** and **Import file…**;
that export never contains passwords or keys.

[← Guide](README.md) · Next: [Pages, tiles and rooms →](2-pages.md)
