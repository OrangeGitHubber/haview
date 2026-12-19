# Change history and messages

haview keeps a list of every PIN entry and what was changed with it, on every screen. It can also
post a message about each one.

## Where to look

| Place | Shows |
| --- | --- |
| **History** in the header of the network traffic tile | Blocks switched on and off; the buttons at the top also show everything else |
| A block's own popup (tap a cell or a device) | When that block was last switched, and on which screen |
| **Settings → History** | Everything |

Looking in the traffic tile needs no PIN. Nothing in haview can clear or edit the list.

Each entry has the time, what changed, the screen (its name in UniFi when UniFi is connected,
otherwise the kind of device), and the login.

What is recorded:

- **PIN**: a correct PIN, wrong ones, changes locked after five wrong ones, the PIN set, changed or
  removed.
- **Firewall**: an app or a whole device blocked or unblocked in the traffic tile.
- **Settings**: dashboards (profiles) made, changed or deleted, with what changed in them; shared
  header pills; connections; passkeys and the authenticator app. Passwords and keys are never in it.

Changes made in the UniFi app itself are not in this list: those are in UniFi's own log.

The list is in `/data/history/changes.json`, so it survives updates. It keeps the newest 5,000
entries.

## A message for each PIN entry

**Settings → Connections → Change messages**, or the two variables below. Messages go through Home
Assistant, so haview needs no bot or token of its own; the chat app has to work in Home Assistant
first (for example its Slack integration).

| Field | Variable | What to enter |
| --- | --- | --- |
| Home Assistant action | `CHANGES_ACTION` | `notify.…`, or a script of your own: `script.…` |
| Channel | `CHANGES_CHANNEL` | For example `#house-notifications`; leave empty if the action has only one place to post |

A `notify.…` action gets `message` (its first line is the title) and, with a channel, `target`. A
script gets these fields, so it can decide itself where the message goes and whether it pings:

| Field | What is in it |
| --- | --- |
| `event` | `pin_entered`, `changes` (more changes after an earlier message, or without a PIN), `wrong_pin`, `locked_out`, or `test` (from **Check and save**) |
| `title`, `icon`, `message` | The text, in Slack's markdown; the icon is one emoji |
| `source` | haview's address |
| `channel` | Only when one is entered here |
| `alert` | True for `locked_out` |
| `wait_seconds` | Always 0 |

**Check and save** posts a test message. Home Assistant doesn't tell haview when the chat app
refuses a message, so check that it arrived.

- There is **one message per PIN entry**. It is sent 20 seconds after the last change (at most a
  minute after the first), or at once when the screen is locked again. It names the screen and what
  was changed, or says that nothing was.
- More changes while the screen is still unlocked follow in a new message.
- Switching the same block on and off again within one message counts as no change; the history
  shows every step.
- Five wrong PINs post straight away.
- When Home Assistant can't be reached, haview keeps the message and tries again for a day.
