# EnvView style

haview can borrow the look of EnvView (the app behind the [EnvView plugin](plugins.md)): flat panels with a thin
line, tiles with an icon square and one status line, a thin 24-hour strip, a details popup and a
"needs a look" bar. Every part is its own setting and all of them are off until you pick them, so
nothing changes for an existing profile. Like the rest of Look, they belong to the profile: the
kiosk and a phone can differ.

**Where:** Settings → Look asks two questions, in order:

1. **Style**: two cards, *haview* (rounded, glowing tiles) and *EnvView* (flat rows with a strip),
   each drawn in the current colours. Picking one sets all the parts below at once; it never
   changes the colours. "Fine-tune the style" opens the seven parts; a mix shows as *Custom*.
2. **Colours**: *One look* (looks grouped as haview, EnvView and Weather looks) or *Follow the
   weather* (a look per kind of weather, with "Start from" sets: Weather, haview or EnvView looks;
   see [weather looks](weather-looks.md)).

A "Now showing" line at the top says what is on, e.g. "EnvView style · weather is ☁️ Cloudy →
Overcast look". Any style works with any colours: EnvView style with the Classic look, or the
haview style with the EnvView look.

## The parts

| Setting | Choices | What it does |
|---|---|---|
| Colours | EnvView, EnvView light | Not part of the style: EnvView's own colours (navy with an indigo accent, or the light version) are looks under Colours. Solid cards, no photo wash. |
| Shapes | Rounded, Flat | Flat panels with a 1 px line and no glow or shadow; bordered pills and buttons; the sidebar's current page a tinted box; dialogs on a plain dark overlay without blur (lighter for a Raspberry Pi). |
| Cards | Tiles, Rows | Every device card becomes an icon square, the name and one status line ("On · 80 %", "Locked", "Open"). The card colours itself by state (red for open or unlocked), so State colours only affects classic cards. Tap the card to switch it as before; tap the icon square for the device popup. In a small square tile the icon sits above the text. |
| 24-hour strip | Off, In the popup, Cards + popup | The last 24 hours in blocks: the accent while a light or switch was on or a player played, yellow while a door, cover or lock was open, green for motion and people at home, red for leaks, smoke and alarms. Plain readings (temperatures) have none. |
| Device popup | Big card, Details | What opens from a header pill, an alert or a list: the device's big card, or the details: status in words, the main button (Turn off, Lock, Close…), the light, thermostat or player controls, the last 24 hours as half-hour blocks, and facts (room, floor, last change, how long it was on today, how often). Unlocking and opening ask for a second tap. |
| Alerts in the header | Pills, Attention bar | Also under Settings → Header. The bar sits under the header: "2 need a look", each alert's name and why, and a button that puts it right: Lock for an unlocked lock, Close for an open garage or cover (second tap to confirm), Turn off for a light, switch or fan. Red while any of them is an alert, else the accent. Tap a name for the device popup. |
| Floor tabs | Room cards, Panels, Groups | Per floor with the ⚙ on the floor tab ("Groups (EnvView)"); the Style cards and Fine-tune set every floor at once. Each area is a group: its name, what is going on at the right ("2 lights on · 1 open", red when something is open or unlocked) and its cards as tiles. Tap the name for the room page. |

## How the 24-hour strip gets its data

`src/lib/ha/stripHistory.ts`: every strip on screen registers its entity; one batched
`/api/history/period` request (`minimal_response`, `no_attributes`, 40 entities per request) loads
24 hours for all of them, and again every 10 minutes while the screen is visible. The live state from
the websocket always finishes the strip up to now, so a light switched a moment ago shows at once.

## Code

- Settings: `shapes`, `cardLayout`, `historyStrip`, `devicePopup` (AppSettings), `header.alertStyle`,
  `floorOptions[floor].style = 'groups'`; `<html data-shapes="flat">` (`round` is the Round style,
  `src/styles/round.css`) and `data-card-layout="row"`
- Chooser: `src/views/settings/LookChooser.tsx` (Style, Colours, Now showing); `applyStyle` and
  `styleOf` in `EnvViewStyleSettings.tsx`
- Looks: `envview`, `envlight` (family `envview`) in `src/lib/looks.ts` and `src/styles/theme.css`
- Flat shapes: `src/styles/envview.css`, plus `:global(html[data-shapes='flat'])` rules beside the
  module classes they change
- Icons: `iconStyle` ('filled' or 'outline'), `src/components/Glyph.tsx` and `MdiIcon.tsx`; the outline
  drawings are in `src/lib/lineIcons.ts`, made by `scripts/line-icons.mjs` from Lucide (ISC license, in
  `public/licenses/lucide.txt`)
- Row card: the `rowLayout` branch in `src/elements/EntityCard.tsx` (an element with
  `options.layout: 'classic'` keeps the classic card)
- Details popup: `src/elements/DeviceDetails.tsx` (from `DevicePopup.tsx`)
- Attention bar: `src/components/AttentionBar.tsx` (from `PageHeader.tsx`)
- Floor groups: `AreaGroup` in `src/views/floor/FloorPage.tsx`
- Settings: `src/views/settings/EnvViewStyleSettings.tsx`
