# 6. When something doesn't work

[← Settings](5-settings.md) · [Guide](README.md)

Start with the container's log (on Unraid: Docker → haview → **Logs**; elsewhere
`docker logs haview`). haview writes a line for each connection problem, PIN attempt and setup
code.

## Signing in

| What you see | What to do |
| --- | --- |
| A "not configured" page | One of `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_GOOGLE_EMAILS` or `PUBLIC_URL` is missing. Set all four and recreate the container |
| Google says **redirect_uri_mismatch** | The redirect address in Google Cloud Console must be exactly `PUBLIC_URL` + `/auth/google/callback`: same `https`, same name, no slash at the end of `PUBLIC_URL` |
| Google says **access blocked** or the app isn't verified | While the consent screen is in *Testing*, every person must be under **Test users** |
| "Not authorized" after Google | That Google address isn't in `ALLOWED_GOOGLE_EMAILS` |
| A screen asks to sign in again | Sign-ins last 30 days per device. To sign out, open `/auth/logout` |

## Home Assistant

| What you see | What to do |
| --- | --- |
| The setup screen says it can't connect | The address must work **from the haview container**, not just your computer. Try `docker exec haview wget -qO- http://<ha>:8123/api/` (an answer of 401 Unauthorized means it is reachable). Use the IP address if a `.local` name doesn't resolve inside Docker |
| "Invalid token" | Make a new long-lived token and enter it in Settings → Connections → Home Assistant |
| A red "reconnecting" bar | Home Assistant is restarting or the network dropped. haview retries by itself; nothing to do |
| Floor tabs, room cards or Energy use stay empty | The token's user must be an administrator (haview uses Home Assistant's template API). Floors need areas, and devices need to be in those areas |
| A device is missing from a floor tab | It is hidden or disabled in Home Assistant, a configuration or diagnostic entity, unavailable, or of a kind the floor doesn't show (floor ⚙ → card types). Pin it on the room page with **Choose cards** |
| A name is wrong | Rename it in Home Assistant (or UniFi for network devices). Hold the card for a haview-only nickname |

## Cameras

| What you see | What to do |
| --- | --- |
| Snapshots work, live video doesn't | Live video goes straight from Home Assistant to the screen, so the screen must reach Home Assistant. For UniFi Protect, turn on an **RTSPS** stream for the camera |
| Live video stutters, or shows "a picture every 2 seconds" | The screen can't decode the video fast enough (a Raspberry Pi has no hardware decoder for it) or its Wi-Fi is weak. Enable the camera's *medium resolution channel* entity in Home Assistant: live video then switches to it by itself when needed. On a wall screen in its own network, first check the next line |
| Live video spins on "Connecting" | The screen can't reach Home Assistant's WebRTC; on a different network (phone on mobile data), only snapshots work unless Home Assistant is reachable from there. For a wall screen that a firewall keeps away from Home Assistant, see [Kiosks on a separate network](../ha-setup.md#kiosks-on-a-separate-network-live-video) |
| Camera pop-ups never open | The camera needs a *person detected* sensor in Home Assistant, the camera must be ticked under Settings → Alarms → Cameras, and pop-ups must be on |

## Widgets and pills

| What you see | What to do |
| --- | --- |
| A widget says it isn't connected | Set up its connection in Settings → Connections; the widget links there |
| Weather is empty | Pick a `weather.*` entity that gives forecasts (Met.no does) in the tile's ⚙ |
| No Plex pill | Add the Plex integration in Home Assistant. The pill is on under Header → House pills → Plex |
| The Plex popup has no poster | Add the Plex connection in haview (Settings → Connections → Plex) |
| No low battery pill | Install Battery Notes and add notes for your devices; the pill only shows below each device's threshold |
| No "New batteries?" or Usenet pill | Those need their Home Assistant packages: [battery questions](../battery-replaced.md), [Usenet quota](../usenet-block.md) |
| A light counts as on that isn't a light | Header → Lights counted → Choose… and leave it out |
| A wall switch doesn't count as a light | Give it (or its device) the **Lights** label in Home Assistant |
| Network traffic shows no apps | Turn on **Traffic Identification** in UniFi Network, and use UniFi Network 9 or newer. Data appears in 5-minute steps |
| The traffic tile has no Block button | Your login isn't in `TRAFFIC_BLOCK_EMAILS`, or the UniFi account is View Only |
| A blocked phone still gets through | Set the phone's private Wi-Fi address to **Fixed**. Mobile data is never blocked |
| School assignments: "login refused, retry at …" | haview waits an hour after a refused login so the school account isn't locked. Check the user name, password and district name |
| News ticker shows nothing | The container needs internet access. Test the source in the ticker's ⚙ |
| Emoji show as empty boxes on a Pi | `sudo apt-get install fonts-noto-color-emoji`, then restart the kiosk browser |

## Changes, PIN and connections

| What you see | What to do |
| --- | --- |
| The PIN pad says changes are locked | Five wrong PINs lock changes for 15 minutes, for everyone |
| Forgot the PIN | A person in `TRAFFIC_BLOCK_EMAILS` can change it in Settings → System. With `TRAFFIC_PIN_FILE`, edit the file |
| A block or setting changed and nobody knows why | Settings → History shows when it changed and on which screen |
| Can't change a connection | Your login must be in `HAVIEW_ADMIN_EMAILS` (or `TRAFFIC_BLOCK_EMAILS`), and you need the PIN and a passkey or authenticator code |
| A connection shows "Set by the container" | It comes from a container variable, which wins. Remove the variable and restart to manage it in haview |
| A passkey doesn't work | Passkeys only work at the `PUBLIC_URL` address, not at an IP address |
| Lost every passkey and the authenticator | Delete `stepup.json` from `/data`, restart, and use the new setup code from the log |
| A screen lost its layout | Check Settings → Profiles: the screen may show another profile. Profiles are on the server, so nothing is lost |
| A screen doesn't dim at night | Turn on Settings → System → Debug overlay to see what keeps it awake (a touch screen reporting phantom touches, for example) |
| Screens show an old version after an update | Reload them, or turn on Settings → System → Update banner |

## Still stuck?

Open an issue on [GitHub](https://github.com/OrangeGitHubber/haview/issues) with what you did, what
you expected, and the lines from the log. Leave out tokens, passwords, addresses and names.

[← Settings](5-settings.md) · [Guide](README.md)
