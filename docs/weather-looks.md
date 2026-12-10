# Looks that follow the weather

Settings → Appearance → **Follow the weather** (per profile, off by default).

While it is on, haview reads a Home Assistant `weather.*` entity (the one picked
under "Weather from", else the profile's weather entity, else the first weather
entity HA has) and `sun.sun`, works out a mood and shows the look mapped to it.
The Look picked above is used while the weather is unknown.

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
  `src/views/settings/WeatherLookSettings.tsx`; looks in `src/styles/theme.css`.
