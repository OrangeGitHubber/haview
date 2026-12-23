import { settings } from '../lib/settings';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { useForecast } from '../views/main/weather/useForecast';
import { minuteTick } from '../lib/clock';
import { freezeText, freezingDays } from '../lib/freeze';
import { headerWeatherOf } from './WeatherPopup';
import { MdiIcon } from './MdiIcon';
import styles from './pageHeader.module.css';

/** "Freeze Thu 30°, Fri 27°" under the clock; nothing while it stays above
    freezing. Reads the same weather entity as the weather popup. */
export function FreezeLine() {
  const all = useEntitiesByDomain('weather').value;
  const id =
    headerWeatherOf().entityId || settings.value.weather.entityId || all[0]?.entity_id || '';
  const w = useEntity(id || '__none__').value;
  const ok = !!w && w.state !== 'unavailable';
  const features = Number(w?.attributes.supported_features) || 0;
  const { forecast: daily } = useForecast(id, 'daily', ok && (features & 1) !== 0);
  const { forecast: hourly } = useForecast(id, 'hourly', ok && (features & 2) !== 0);
  if (!ok) return null;
  const unit = String(w.attributes.temperature_unit ?? '');
  const text = freezeText(freezingDays(daily, hourly, unit, new Date(minuteTick.value)));
  if (!text) return null;
  return (
    <div class={styles.freeze}>
      <MdiIcon names={['mdi:snowflake-alert']} />
      {text}
    </div>
  );
}
