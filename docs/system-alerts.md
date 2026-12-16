# System alerts

A card that lists the newest alerts from chat channels and from haview's own webhooks, so a
dashboard shows the same thing as the channel your homelab posts its alerts to.

## Sources (Settings → Connections)

Each source is one connection; add as many as you like.

| Kind             | What haview does                                                    | What you set up                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Slack            | Reads the channel every 30 s. Everything posted there shows up.     | A Slack app (api.slack.com/apps → From scratch) with Bot Token Scopes `channels:history` + `channels:read` (`groups:history` + `groups:read` for a private channel). Install it, `/invite @app` in the channel, and paste the `xoxb-` token. |
| Discord          | Reads the channel every 30 s.                                       | A bot (discord.com/developers) with **Message Content Intent** on, invited with View Channel + Read Message History. Paste its token and the channel ID.                                                                                    |
| Incoming webhook | Gives an address anything can post to: `/hook/alerts/<id>/<secret>` | Make a secret ("Make one"), copy it before saving, and point senders at the address.                                                                                                                                                             |

haview only **reads** Slack and Discord. Marking an alert read in haview never marks it read
there (Slack keeps read state per person, and a bot can't set yours).

### Posting to a webhook

No haview login is needed; the secret is the key. The secret goes at the end of the address, or
in `Authorization: Bearer <secret>`. It takes:

- Slack-style JSON: `{"text": "...", "attachments": [{"color": "danger", "title": "...", "text": "..."}]}`
  (so anything that can post to a Slack webhook can post here unchanged)
- Discord-style JSON: `{"content": "...", "embeds": [{"title": "...", "description": "...", "color": 16711680}]}`
- Simple JSON: `{"title": "Deluge", "message": "VPN down", "level": "critical"}`
- Plain text

It answers `ok`, like Slack. At most 60 posts a minute per webhook.

## Severity

Each alert gets a colour bar: red (problem), yellow (warning), green (resolved) or grey (notice),
from the first of these that says something:

1. a `level` / `severity` / `priority` field (webhook)
2. the Slack attachment or Discord embed colour
3. the start of the text: 🚨 🔴 ❌ ⛔ 🛑 🔥 → red, ⚠️ 🟠 🟡 ❗ → yellow, ✅ 🟢 → green (Slack
   `:warning:`-style codes count too), or Unraid's `Alert` / `Warning` / `Normal` at the start

## The card (pencil → card ⚙)

- **Sources**: pick any, or All (includes sources added later)
- **Newest**: how many alerts to list, 1–100 (default 20)
- **One line per alert**, **Show where each alert came from**, **Card title**

Unread alerts are tinted, bold and dotted, with an "N new" badge on the title. Tapping one shows
all of it and marks it read; **Mark all read** clears the card's sources. Read state belongs to
the profile, so every screen on the same profile agrees.

## Storage

`/data/alerts/<kind>-<id>.json` keeps the newest 200 alerts per source (so a restart doesn't empty
the card, and raising "Newest" shows older ones at once). `/data/alerts/read.json` holds read state
per profile. Removing a connection deletes its alerts.
