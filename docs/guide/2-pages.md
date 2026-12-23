# 2. Pages, tiles and rooms

[← Install](1-install.md) · [Guide](README.md) · Next: [Widgets →](3-widgets.md)

A dashboard is a set of **pages**. Each page holds **tiles**: device cards and widgets. Floor
tabs add pages that build themselves from your Home Assistant floors and areas.

- [Navigation](#navigation)
- [Edit mode](#edit-mode)
- [Add tiles](#add-tiles)
- [Tile sizes and layouts](#tile-sizes-and-layouts)
- [Settings of one tile](#settings-of-one-tile)
- [Nicknames](#nicknames)
- [Collections](#collections)
- [Floor tabs and room pages](#floor-tabs-and-room-pages)
- [Pages, order and the main page](#pages-order-and-the-main-page)

## Navigation

The pages are in a sidebar on the left, or in a floating dock at the bottom (Settings → Pages &
navigation → **Navigation**). The first page is the **main page**: the one a screen returns to by
itself, and where the [page header](4-header-and-alarms.md) shows by default.

![The Devices page](../images/devices.png)

Tapping a card does what you expect: a light turns on or off, a lock locks. The **›** on a card
opens its details: brightness and colour, thermostat set points, a player's controls, a sensor's
history.

## Edit mode

Tap **✎** (bottom right) to change the page you are on. If a PIN is set, the screen asks for it
first ([PIN](1-install.md#5-protect-changes-with-a-pin)).

![Edit mode](../images/edit-mode.png)

| In edit mode | What it does |
| --- | --- |
| **+ Add** | Add a device card or widget ([Add tiles](#add-tiles)) |
| **Page…** | The page's name, icon and background |
| **Fit height** | Stretches the tiles so the page fills the screen height on any display, for wall screens without scrolling |
| **Tiles ✓** | The page uses fixed tile sizes that fill each row. Tap to go back to a hand-placed layout (kept as it was) |
| Drag a tile | Moves it |
| Size button (bottom left of a tile) | Picks another size; dragging the corner works too |
| **⚙** on a tile | Its settings |
| **↗** on a tile | Moves it to another page or into a collection |
| **✕** on a tile | Removes it |
| **Done** | Leaves edit mode. Changes are saved as you make them |

## Add tiles

**+ Add** opens a picker with four tabs:

| Tab | What you add |
| --- | --- |
| **Devices** | One card per entity. Search by name, room or entity id; tick several at once |
| **Areas** | All the controls of a Home Assistant area at once |
| **Labels** | All entities with a Home Assistant label at once |
| **Widgets** | Clock, weather, calendar, cameras, family, graphs and the rest ([Widgets](3-widgets.md)) |

![Adding a tile](../images/add-element.png)

**Needs in Home Assistant:** the entities. Areas and Labels work best when your devices are in
areas and you use labels (Settings → Areas, labels & zones).

Entities that Home Assistant hides or marks as *configuration* or *diagnostic* (status LEDs, button
backlights, firmware sensors) are left out of the lists unless you tick **Show config & diagnostic
entities**. Some of them belong on a wall board, such as UniFi firewall rule switches.

## Tile sizes and layouts

On a **Tiles** page every tile has one of these sizes. The grid works out how many columns fit the
screen, so the same page works on a 10" tablet and a 27" monitor; on a phone the tiles fold to two
columns.

| Size | Cells (columns × rows) | Good for |
| --- | --- | --- |
| Small | 1×1 | A light, a lock, a sensor |
| Wide | 2×1 | A dimmer, a thermostat, a media player |
| Large | 2×2 | Weather, cameras, recently added |
| Strip | 4×1 | Family, a graph |
| Thin strip | all × thin | The news ticker |
| Full-width strip | all × 1 | Family, the news ticker, traffic |
| Extra large | 4×2 | Weather with the week, cameras, the media player |
| Full width | all × 3 | Calendar, network traffic, energy, school |

Each widget offers only the sizes it looks good in.

A page in **hand-placed** layout uses a free 24-column grid instead: drag and resize any tile
anywhere. Tap **Tiles** to convert; the hand-placed layout is kept in case you go back.

## Settings of one tile

**⚙** on a tile opens its settings: what it shows, its title, its size of text and more. Every
setting has an ⓘ with a short explanation.

![The settings of the Cameras tile](../images/element-settings.png)

A device card's settings are its entity, a name, the number of decimals for a number, and the
text size. Locks and garage doors in the header lists ask for a second tap before they unlock or
open.

## Nicknames

Hold any device card for a second to give it a **nickname** on haview only, for example "Sofa lamp"
for `light.hue_color_lamp_2`. A small ✎ marks renamed cards; its tooltip shows Home Assistant's
name. Nicknames belong to the profile.

Rename the device in Home Assistant itself when the name is wrong for everyone. haview always
follows Home Assistant's names (and UniFi's names for network devices) unless you give a nickname.

## Collections

A **Collection** (Widgets tab) is a group of cards behind one tile: for example *Outdoor lights*
holding eight lights. It shows as a tile that opens a popup with the cards, or as a panel with the
cards inline. Tap the tile's **Edit the cards inside** button to fill it, or move a card into it
with **↗**.

![A collection as a panel, and as tiles](../images/ex-collection.png)

## Floor tabs and room pages

**Needs in Home Assistant:** floors (Settings → Areas, labels & zones → **Floors**), areas on those
floors, and devices in those areas. The token's user must be an administrator.

Turn on **Settings → Pages & navigation → Floor tabs from Home Assistant**. Each floor becomes a
page. A new floor in Home Assistant gets a tab by itself; a renamed floor renames its tab.

**Room cards** (the default): one card per area, with its temperature and humidity, chips for lights
on, motion, open doors, locks and playing media, and an optional photo. The card glows while a light
is on, and pulses when a motion or person sensor in the room is on.

![A floor tab with room cards](../images/floor-rooms.png)

Tap a room for its **room page**: the room's controls first, then **More in this room** grouped by
device. **Add photo** puts a picture on the room card. **Choose cards** picks which entities show.
Number sensors (temperature, humidity, power) show their last 24 hours; tap one for a bigger graph.

![A room page](../images/room-page.png)

**Floor options** (⚙ on the floor tab): room cards or panels (the devices right on the tab), which
areas show and in which order, which kinds of device get a card, how many cards per panel, the
summary chips, and how long motion stays lit (**Motion stays on**).

With the EnvView style ([Settings → Look](5-settings.md#look)), floors can show as groups instead:

![A floor as groups in the EnvView style](../images/floor-groups.png)

What shows as a card: lights, switches, fans, covers, thermostats, locks, media players, vacuums and
toggle helpers, unless you choose other kinds. Not shown: entities hidden or disabled in Home
Assistant, configuration and diagnostic entities, dead (unavailable) devices, and secondary switches
on a device that already has a main control (an Echo's *Do not disturb*). Areas named like server
gear (server rack, network) are hidden by default.

More detail: [floor tabs](../floor-tabs.md).

## Pages, order and the main page

**Settings → Pages & navigation** lists every page:

![Pages & navigation](../images/settings-pages.png)

- **Add page** makes an empty page; rename it and pick an icon on the left.
- ▲ ▼ change the order. The first page is the main page.
- **Hidden** keeps a page out of the navigation; a collection tile or link can still open it.
- **Return to main page** (minutes): a screen left on another page goes back by itself. 0 is off.
- **Status under page names** adds a small live line to each page in the sidebar or dock: lights on for
  a floor, or the temperature, the vacuums, the weather or who is home for a page with such a card.
  Not shown on phones.
- **Dashboard name** and **Subtitle** show at the top of the sidebar.

Pages belong to the **profile**, so the kitchen screen and your phone can have different pages
([Profiles](5-settings.md#profiles)).

[← Install](1-install.md) · [Guide](README.md) · Next: [Widgets →](3-widgets.md)
