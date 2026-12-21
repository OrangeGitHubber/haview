# Home Assistant setup for HAView

The dashboard container connects to Home Assistant on your behalf (it reverse-proxies HA),
so there are only two one-time steps — **no CORS configuration is needed** anymore.

## 1. Create a long-lived access token

1. In Home Assistant, click your user (bottom left) → **Security** tab.
2. Scroll to **Long-lived access tokens** → **Create token**, name it e.g. `haview`.
3. Paste it into the dashboard's setup screen **once**. It is stored in the container
   (the `/data` volume) and used by the server — it is never sent to any browser, so you
   never enter it per device.

Tip: create a dedicated HA user for the dashboard so a token can be revoked without
affecting your own account.

## 2. Camera streaming

- Live streams use WebRTC (the same path HA's own UI uses for UniFi Protect / go2rtc),
  falling back to HLS via the `stream` integration (part of HA's `default_config:`).
- WebRTC media is peer-to-peer between the viewing device and go2rtc on your LAN, so the
  viewing device must be able to reach Home Assistant on the network. For UniFi Protect,
  enable **RTSPS** on the camera channel if a stream fails to start.

## Reachability

The **dashboard container** must be able to reach the Home Assistant URL you enter (it
makes the connection, not the browser). Browsers only need to reach the dashboard. If the
dashboard is served over https, use an https HA URL (the container still connects directly,
but WebRTC media between the device and HA should not be mixed-content-blocked).

## Wall displays / kiosk

Point a kiosk browser at the dashboard URL, e.g.:

- **Android tablets**: Fully Kiosk Browser or WallPanel
- **Old iPads**: Guided Access + Safari
- **Raspberry Pi / any Linux box**: Chromium in kiosk mode, e.g. under the `cage` Wayland kiosk
  compositor (`cage -s -- chromium --kiosk https://your-dashboard/`) started by a systemd service

### Kiosks on a separate network: live video

Chromium hides a device's local address from web pages. When a firewall also stops the kiosk from
contacting Home Assistant (a separate IoT network), neither side can find the other: live video hangs
on "Connecting live view…" and falls back to a picture every 2 seconds. Two things make it work:

1. The firewall lets **Home Assistant contact the kiosk** (UDP). The other direction can stay blocked.
2. Chromium tells your dashboard, and only your dashboard, the kiosk's address:

```bash
sudo mkdir -p /etc/chromium/policies/managed
sudo tee /etc/chromium/policies/managed/haview-webrtc.json >/dev/null <<'EOF'
{ "WebRtcLocalIpsAllowedUrls": ["https://your-dashboard"] }
EOF
sudo systemctl restart kiosk   # or however your kiosk browser is started
```

Open `chrome://policy` on the kiosk to check that the browser has read the file. The folder depends on
the browser:

| Browser | Folder |
| --- | --- |
| Chromium on Debian and Raspberry Pi OS | `/etc/chromium/policies/managed` |
| Google Chrome on Linux | `/etc/opt/chrome/policies/managed` |
| Chromium from another distribution | Can differ, see its documentation |

**Android tablets** (Fully Kiosk Browser, WallPanel) hide their address too, and this file doesn't work
there. Let the firewall allow the tablet to contact Home Assistant instead: **TCP port 18555**, the WebRTC
port of the go2rtc server that Home Assistant runs itself. With your own go2rtc server it is the port in
its `webrtc` settings (8555 unless you changed it). This way has not been tested on a tablet yet.

### Linux kiosks: install an emoji font

Minimal Linux installs (Raspberry Pi OS Lite, Debian without a desktop) often have **no emoji
font**. haview shows emoji in a few places (the 🏠 / 🌍 Plex columns in the network tile), and so
do your own texts: calendar event titles, entity names, alert messages. Without the font they
show as empty boxes on the kiosk while looking fine on a laptop.

```bash
sudo apt-get install fonts-noto-color-emoji
fc-cache -f
sudo systemctl restart kiosk   # or however your kiosk browser is started: Chromium only reads fonts at start
```

Check with `fc-list | grep -i emoji`; it should list `Noto Color Emoji`.

The app reconnects automatically after HA restarts or network drops, so displays never need
a manual reload. Each screen can show a different **profile** (Settings → Profiles); the
selection is remembered per device.
