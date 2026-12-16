# Looks that follow the weather

Settings → Look → ② Colours → **Follow the weather** (per profile, off by default).

While it is on, haview reads a Home Assistant `weather.*` entity (the one picked
under "Weather from", else the profile's weather entity, else the first weather
entity HA has) and `sun.sun`, works out a mood and shows the look mapped to it.
"While the weather is unknown" sets the look used until HA reports the weather.

**Start from** fills every mood at once: *Weather looks* (the table below), *haview looks*
(Daylight, Classic, Midnight glass, Warm dusk) or *EnvView looks* (EnvView light by day and in
mild weather, EnvView for rain, storms, night and cold). Change any line afterwards; the row then
says "Changed by hand".

| Mood | When | Default look |
|---|---|---|
| ☀️ Sunny | `sunny`, daytime | Sunny (light, warm) |
| ⛅ Partly cloudy | `partlycloudy`, daytime | Daylight |
| ☁️ Cloudy | `cloudy`, `windy`, `windy-variant` | Overcast |
| 🌧️ Rain | `rainy`, `pouring` | Rain |
| ⛈️ Storm | `lightning`, `lightning-rainy`, `hail`, `exceptional` | Storm |
| ❄️ Snow | `snowy`, `snowy-rainy` | Snow (light) |
| 🌫️ Fog | `fog` | Fog |
| 🌙 Night | `clear-night`, or sunny/partly cloudy with the sun down | Midnight glass |
| 🥶 Cold | dry weather below "Cold below" (default 40°) | Cold |
| 🥵 Hot | sunny above "Hot above" (default 90°) | Heat |

- Every mood's look can be changed, and each has a **Preview** button.
- After the first mood, a change must last 5 minutes before the look switches,
  so a condition flipping back and forth doesn't make screens flicker.
- Code: `src/lib/looks.ts` (moods, `moodOf`), `src/components/WeatherLook.tsx`,
  `src/views/settings/WeatherLookSettings.tsx`, `src/views/settings/LookChooser.tsx`; looks in `src/styles/theme.css`.

## Weather effects

Settings → Background & weather → **Weather effects** (per profile, off by default; works
with or without Follow the weather). A quiet animated layer behind the cards:

| Weather | Effect |
|---|---|
| sunny (day) | glowing sun, slow pulse and turning rays (bigger and redder when hot) |
| clear night | the moon in its real phase (worked out locally) with a halo, twinkling stars |
| partly cloudy | sun or moon plus a few drifting clouds |
| cloudy / windy | drifting clouds (faster when windy) |
| rainy / pouring | falling rain (heavier when pouring) |
| lightning / storm | rain plus a distant flash every 7–18 s |
| hail | short, thick falling stones |
| snowy / sleet | swaying snowflakes (plus rain for sleet) |
| fog | slow fog banks |
| cold and dry | frost glints |

Previews in the Follow the weather list also show the effect. For the Pi: one
canvas at most 1280 px wide stretched by CSS, 30 fps only while something falls
(15 fps otherwise), paused when hidden or under the screensaver, and glass cards
skip their live blur while it runs (`html[data-fx]`). Code:
`src/lib/weatherFx.ts`, `src/components/WeatherEffects.tsx`.
