# Plugins

A plugin adds one page that shows another app. Plugins are optional: each is off until it is turned
on in **Settings → Plugins**, per profile, and nothing of it is downloaded before that. Turning one
on adds its page to the navigation; turning it off takes the page away but keeps the options.

## EnvView

Shows the board of an EnvView server (1.5.21 or
newer): its groups as panels, its services as tiles with an online/offline dot. EnvView stays a
separate app with its own login, and everything is still edited there.

1. In EnvView, sign in as admin, open **Settings → Access keys** and create a key. A key can only
   read the board.
2. In haview, open **Settings → Plugins**, turn on EnvView, and enter its address and the key.

The connection is shared by all screens and kept on the haview server, in
`/data/plugins/envview.json`. The key is never sent to a browser. These options are per profile:

| Option | What it does |
| --- | --- |
| Tapping a service | Show its details (default), or open it in a new tab. A full-screen browser (a kiosk) always shows details and has no links, because a site opened there can't be closed. Holding always shows the details |
| Tile size | Small, medium or large |
| List what is offline | A red line at the top of the page, only while something is offline |

The order of groups and tiles is the reading order of EnvView's layout. The positions themselves are
not copied: the page flows to fit the screen, so it also works on a phone.

EnvView does the status checks. haview asks for the board every 30 seconds while the page is open,
once for all screens together. If EnvView stops answering, the last board stays up with a note.

## Adding a plugin

- **Browser**: a folder in `src/plugins/` that exports a `PluginDef` (`src/plugins/types.ts`), and an
  entry in `src/plugins/registry.ts`. Its page and settings are separate chunks, loaded when opened.
- **Server** (only if it needs one): a handler in `server/plugins/`, and an entry in
  `server/plugins/index.mjs`. It gets every request to `/plugins/<id>/…`, after the sign-in check.
- Options per profile: `updatePluginOptions(id, …)`, read back from `settings.plugins[id].options`.
  Check the values when reading them.
- Secrets belong in a file in `/data/plugins/` on the server, never in the profile (profiles go to
  every browser and into exports).
