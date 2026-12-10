# Water leak alarm

Settings → General → **Water leak alarm** (`settings.waterAlarm`, on by default).

- Watches every Home Assistant `binary_sensor` with device class `moisture`, except rain sensors (entity id or name contains the word "rain", e.g. an irrigation controller's rain sensor). Under the setting the watched sensors are pills (✕ stops watching one) with a type-ahead field (`src/components/EntityTokenInput.tsx`): it suggests binary sensors, water sensors first, and Enter or a tap adds the highlighted one, so any binary sensor can be added (`settings.waterSensors`: `true` watch, `false` ignore, unset = the default rule). Logic: `src/lib/ha/water.ts`.
- While any watched sensor is `on` (wet), `src/components/WaterAlarm.tsx` shows on every page:
  - a red glow around the whole screen that pulses (opacity only, its own layer; steady when the OS asks for reduced motion);
  - a red **Water detected** banner at the top naming the sensor(s); tap a name for its device popup.
- Takeover (`src/lib/useWaterWake.ts`): the moment a sensor turns wet, the screen jumps to the main (first) page from any page, room or Settings, and the night dim and screensaver stop, even if they were already showing. The alarm is drawn above both anyway (z-index 200/201).
- After the last sensor reads dry, the screen stays awake for the night-mode resume time (Night & screensaver → resume minutes) before the dim/screensaver may come back.
- The page header shows the sensor's red alert pill first, unless a header alert rule already shows that sensor as "is on".
- It cannot be dismissed: it goes away by itself when the sensor reads dry.
