# Water leak alarm

Settings → General → **Water leak alarm** (`settings.waterAlarm`, on by default).

- Watches every Home Assistant `binary_sensor` with device class `moisture`, except rain sensors (entity id or name contains the word "rain", e.g. an irrigation controller's rain sensor). Each sensor has its own switch under the setting (`settings.waterSensors`: `true` watch, `false` ignore, unset = the default rule). Logic: `src/lib/ha/water.ts`.
- While any watched sensor is `on` (wet), `src/components/WaterAlarm.tsx` shows on every page:
  - a red glow around the whole screen that pulses (opacity only, its own layer; steady when the OS asks for reduced motion);
  - a red **Water detected** banner at the top naming the sensor(s); tap a name for its device popup.
- It is drawn above the night dim and the screensaver (z-index 200/201), and a wet sensor stops both from starting, so the screen stays bright and awake.
- The page header shows the sensor's red alert pill first, unless a header alert rule already shows that sensor as "is on".
- It cannot be dismissed: it goes away by itself when the sensor reads dry.
