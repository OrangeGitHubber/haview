# Plugins

A plugin adds one page to haview, for example one that shows another app. Plugins are optional. You turn each one on
in **Settings → Plugins**, for each profile separately, and nothing of it is downloaded before that.
Turning a plugin on adds its page to the navigation. Turning it off removes the page but remembers
your options.

| Plugin              | What its page shows                                                          |
| ------------------- | ---------------------------------------------------------------------------- |
| [EnvView](#envview) | Your servers, apps and network: what is online, uptime, versions and updates |
| [House](#house)     | A 3D model of your home: which lights are on and which doors are open        |

## EnvView

EnvView is a separate self-hosted app that keeps a board of everything you run: servers, Docker
containers, apps and devices, in groups you choose. It checks them every minute. This plugin shows
that board inside haview, so one screen covers your home and the machines behind it.

You need an EnvView server of your own. EnvView's code is not public at the moment.

### What you see

**At the top**: "All 24 online" or "2 of 24 need a look", how many updates are ready, and when
EnvView last checked. While something is wrong, a red line names it. Tap a name for its details.

**Groups**: each EnvView group is a panel, in the same order as in EnvView. Groups can sit inside
other groups. The page flows to fit the screen, so it also works on a phone.

**Tiles**: one per service, with its icon and name, and:

- how long it has been up and its version, or how fast it answers;
- an **Update** badge when a newer version is ready;
- a warning sign when it is offline, stopped or failing its health check;
- a thin bar with the last 24 hours, so you also see what went down while nobody was looking.

**Your server**: the machine EnvView runs on shows its CPU, memory, disk and temperature.

**Your UniFi router**: CPU, memory and temperature, the internet connection and its speed, how many
access points and switches are online, how many are on the VPN, and each network with its number of devices.
Tap a network to see which devices are on it, with their icon and IP address; tap a heading to sort by
name or address. This needs a router connected in EnvView. A wrong icon? Change it in EnvView: click a
network there, then the icon.

**Details**: tap a service to see its state in words, health, uptime, version, response time, the
last 24 hours and its address, with a QR code to open it on your phone.

The page only shows things. It can't start, stop or change a service; you edit the board in EnvView.

### Set it up

1. In EnvView, sign in as admin, open **Settings → Other apps → Access keys** and create a key. Copy
   it; a key can only read the board.
2. In haview, open **Settings → Connections → EnvView → Connect EnvView**. Give it a name, and enter
   EnvView's address, for example `http://192.168.1.10:7577`, and the key. The address must work
   from the haview server, not only from your own computer.
3. Press **Check and save**. haview checks the address and key, and saves them only when they work.
4. Open **Settings → Plugins** and turn on **EnvView**.

You enter a connection once: all screens share it. For another profile, only turn the plugin on.

### More than one EnvView

Add each one in **Settings → Connections → EnvView → Add another EnvView**, with a name of its own
("Home", "Mom's house"). Each EnvView uses its own access key, and reads its own servers with its own
keys: haview never mixes them. In **Settings → Plugins → EnvView**, the first EnvView always has a
page; turn on a page for each of the others. An EnvView at another address must use `https://`.

### What you need for what

| EnvView version | Adds to the page                                                                        |
| --------------- | --------------------------------------------------------------------------------------- |
| 1.5.21          | The board: groups, services, and what is online or offline                              |
| 1.5.22          | Uptime, versions, updates, health, the last 24 hours, and the server's own numbers      |
| 1.5.23          | The UniFi router, its networks and who is on them (connect the router in EnvView first) |
| 1.5.25          | IP addresses and icons of the devices on a network                                      |

### Options

These are per profile, so a wall screen can behave differently from a phone.

| Option                     | What it does                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tapping a service          | **Show details** (default), or **Open it** in a new tab. Open it also adds a link to EnvView at the top of the page. Holding a service always shows its details    |
| Open button in the details | A button that opens the service. On by default                                                                                                                     |
| Tile size                  | Small, medium (default) or large                                                                                                                                   |
| List what needs a look     | The red line at the top, only while something is offline, stopped or failing its health check, or the internet, an access point or a switch is down. On by default |

**On a wall screen**: a full-screen browser always shows details and never has links, whatever the
options say. A site opened there can't be closed. Scan the QR code with your phone instead.

### If something doesn't work

| What you see                                | What to do                                                                                                        |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| "EnvView isn't connected yet"               | Add it in Settings → Connections                                                                                  |
| "Can't reach EnvView at …"                  | Check the address, that EnvView is running, and that no firewall sits between the haview server and EnvView       |
| "EnvView doesn't accept this access key"    | The key was deleted or mistyped. Create a new one                                                                 |
| "No EnvView 1.5.21 or newer at …"           | The address belongs to something else, or EnvView needs an update                                                 |
| "… redirects somewhere else"                | Enter the address you end up at. haview doesn't follow redirects, so the key only goes to the address you entered |
| "Showing the last known board"              | EnvView stopped answering. haview keeps the last board up and refreshes it once EnvView is back                   |
| "No numbers from UniFi" in the router panel | The router connection in EnvView has a problem. Check it in EnvView under Settings → Other apps → UniFi router    |

### Privacy and security

- The addresses and keys are in `/data/connections/envview.json` on the haview server (see
  [connections.md](connections.md)). A key is never sent to a browser and is not part of profiles
  or exports.
- The router's login stays in EnvView; haview never gets it.
- QR codes are drawn in your browser, not by a website.
- haview asks EnvView for the board about every 30 seconds while a screen shows the page, and not at
  all otherwise. Screens that ask at the same moment share one answer.

## House

A 3D model of your own home, made from a scan with a phone. Lights that are on glow in their room,
and doors with a sensor swing open and closed.

### What you see

- **At the top**: how many lights are on and how many doors are open in the rooms of the model. The
  header's pills count the whole house.
- **The model**: drag to turn it, pinch or scroll to zoom. Walls between you and the room turn
  see-through. **Reset view** puts it back.
- **Quick actions**: large buttons for the whole house: **Lights off** (the lights the header's pill
  counts), **Clean** and **Dock** for the robot vacuums, **Lock** for smart locks, and your own scripts
  and scenes. Each says how many things it will touch. Lights off, Clean and your own buttons need a
  second tap. A robot that needs help or is offline is left alone.
- **The list below**: every light and door in the model with its state, also when the screen can't
  show 3D.

Tap a light, in the model or in the list, to switch it. Hold it for its details. Tap a door for its
details.

A door without an open/closed sensor is see-through. So is a door whose sensor is offline: haview
never shows a door as closed when it doesn't know.

### Set it up

1. Scan your home with an app that keeps walls and doors as separate parts. This was made for the
   GLB files of **5DPlan** (iPhone or iPad with LiDAR).
2. On the haview server, make the folder `plugins/house` in haview's data folder. Put the scan there
   as `house.glb`.
3. Put a `house.json` next to it that says where the lights, doors and TVs are:

   ```json
   {
     "scale": 20,
     "lights": [
       { "entity": "light.bedside_lamp", "kind": "lamp", "at": [-3.6, -0.7, 0.5] },
       { "entity": "switch.bedroom_ceiling", "kind": "ceiling", "at": [-0.9, 1.1, -0.6] }
     ],
     "doors": [{ "entity": "binary_sensor.front_door", "at": [0.5, -0.5, -3.0] }],
     "tvs": [{ "entity": "sensor.bedroom_tv_now_playing", "at": [1.7, -0.8, -0.4] }]
   }
   ```

   `at` is a place in metres in the scan's own directions: x, y (up) and z. A door belongs to the
   entry within 1.2 metres of its hinge, a TV to the entry within 1.2 metres of it. 5DPlan makes its files 20 times too small, so `scale` is 20.

4. Open **Settings → Plugins** and turn on **House**.

A new scan or list shows after reloading the page. No restart is needed.

### Options

| Option          | What it does                                                      |
| --------------- | ----------------------------------------------------------------- |
| Tapping a light | **Switch it** (default), or **Show details**                      |
| Furniture       | Shows the beds and cabinets the scan found. On by default         |
| Quick actions   | The row of large buttons. On by default                           |
| More buttons    | Scenes, scripts and automations of Home Assistant to add to that row ([which one?](guide/3-widgets.md#action-buttons)) |

### Good to know

- The model is a full map of your home. It stays on the haview server and is only sent to screens
  that are signed in. Don't put it in a public place.
- A TV shows the app and the title on its screen, and on a label above it, while something plays. Its
  entity is a "now playing" sensor whose state reads `App - Title`, `App - Title (paused)` or `idle`,
  or a `media_player`. Tapping it opens the same popup as the TV's pill in the header.
- The page draws only when something changes, so it costs a wall screen little while nothing happens.
- The first 8 lights in the list cast shadows. The others shine through walls a little.

## Adding a plugin

For developers:

- **Browser**: a folder in `src/plugins/` that exports a `PluginDef` (`src/plugins/types.ts`), and an
  entry in `src/plugins/registry.ts`. Its page and settings are separate chunks, loaded when opened.
- **Server** (only if it needs one): a handler in `server/plugins/`, and an entry in
  `server/plugins/index.mjs`. It gets every request to `/plugins/<id>/…`, after the sign-in check.
- Options per profile: `updatePluginOptions(id, …)`, read back from `settings.plugins[id].options`.
  Check the values when reading them.
- Secrets belong in a file in `/data/plugins/` on the server, never in the profile (profiles go to
  every browser and into exports).
