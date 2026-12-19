# Change history and messages

haview keeps a list of every PIN entry and what was changed with it, on every screen. It can also
post a message about each one.

## Where to look

| Place | Shows |
| --- | --- |
| **Settings → History** | Everything, on every screen and whichever cards it has |
| A block's own popup in the network traffic tile (tap a cell or a device) | When that block was last switched, and on which screen |

Settings asks for the PIN, so opening the list is itself an entry in it ("opening Settings").
Nothing in haview can clear or edit the list.

**Everything** has one entry per PIN: what it was asked for ("editing page Main", "opening
Settings"), and under it all that was done with it, or "Nothing was changed". Each entry also has
the time, the screen (its name in UniFi when UniFi is connected, otherwise the kind of device) and
the login. The other buttons show one kind of change, or only the wrong PINs.

| What was done | How it reads |
| --- | --- |
| A card | Added card Clock on Main · Removed card … · Moved card … |
| A card's size | Resized card Birthdays (Calendar) on Main: 2×2 → 4×2 |
| A card's settings | Changed settings of card Birthdays (Calendar) on Main: text size 80 → 100 |
| A page | Added page Kids with School assignments · Renamed, moved, removed, or its settings changed |
| A floor tab | Added card Desk lamp on floor Basement · Hid card … · Hid room … |
| Header, look and other settings | Changed the header: garage pill on → off · Changed accent colour default → #ff8800 |
| Header pills | Added header pill Freezer (above 10) |
| Blocks in the traffic tile | YouTube blocked for Tablet |
| Batteries, Usenet | Batteries of Front door marked as replaced · Usenet block of 50 GB added |
| Connections, passkeys, the PIN itself | Added, changed or removed. Passwords, keys and addresses are never written down |

Dashboards are saved at every step, so one entry holds the difference between the start and the end:
a card made bigger and then small again is not in it. After an update of haview, the first save also
stores settings that are new in that version; those are on a line of their own ("New since the last
haview update").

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
  was changed, or says that nothing changed yet.
- More changes while the screen is still unlocked follow in a new message.
- Switching the same block on and off again within one message counts as no change; the history
  shows every step.
- Five wrong PINs post straight away.
- When Home Assistant can't be reached, haview keeps the message and tries again for a day.
