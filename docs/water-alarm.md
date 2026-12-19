# Water leak alarm

Settings → Alarms → **Water leak alarm** (`settings.waterAlarm`, on by default).

- Watches every Home Assistant `binary_sensor` with device class `moisture`, except rain sensors (entity id or name contains the word "rain", e.g. an irrigation controller's rain sensor). Under the setting the watched sensors are pills (✕ stops watching one) with a type-ahead field (`src/components/EntityTokenInput.tsx`): it suggests binary sensors, water sensors first, and Enter or a tap adds the highlighted one, so any binary sensor can be added (`settings.waterSensors`: `true` watch, `false` ignore, unset = the default rule). Logic: `src/lib/ha/water.ts`.
- **The alert that stays** (`src/components/WaterAlert.tsx`, z-index 202): while `settings.waterAlertEntity` (default `input_boolean.water_detected`) is `on`, a big "Water detected" covers every page over a pulsing red background. Home Assistant decides: it turns the helper on when a leak sensor reports water, and the alert stays after the sensor is dry and after a restart of Home Assistant, until someone clears it.
  - It shows Home Assistant's own sentence from `input_text.<same name>_info` (left out when empty, `unknown` or missing), since when (`last_changed` of the helper), and whether a watched sensor still reads wet.
  - **Clear alert** needs two taps within 4 s and calls `input_boolean.turn_off` on the helper, so it is gone on every screen at once. No PIN. The setting only takes an `input_boolean`, so Clear can never switch a valve. When it fails (no connection, refused, no answer in 8 s, still on after 4 s) the alert says so and stays; a failed tap is not sent later.
  - The page behind can't be used meanwhile. The text scrolls when it doesn't fit, the button always stays on the screen.
- **While a sensor is wet without that alert** (the helper is off or missing, or someone cleared it too soon), `src/components/WaterAlarm.tsx` shows on every page:
  - a red glow around the whole screen that pulses (opacity only, its own layer; steady when the OS asks for reduced motion);
  - a red **Water detected** banner at the top naming the sensor(s); tap a name for its device popup.
- Takeover (`src/lib/useWaterWake.ts`): the moment the alert or a wet sensor starts the alarm, the screen jumps to the main (first) page from any page, room or Settings, and the night dim and screensaver stop, even if they were already showing. The alarm is drawn above both anyway (z-index 200/201). The package alarm and camera pop-ups wait until it is over.
- After the alert is cleared and the last sensor reads dry, the screen stays awake for the night-mode resume time (Night & screensaver → resume minutes) before the dim/screensaver may come back.
- The page header shows the sensor's red alert pill first, unless a header alert rule already shows that sensor as "is on".
- The banner cannot be dismissed: it goes away by itself when the sensor reads dry.
