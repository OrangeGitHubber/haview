import { useEffect, useState } from 'preact/hooks';
import { settings } from '../lib/settings';
import { headerAlerts } from '../lib/sharedPills';
import { WeatherPopup } from './WeatherPopup';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { fmtDate, fmtTime } from '../lib/datetime';
import { conditionIcon, conditionLabel } from '../views/main/weather/weatherIcons';
import { AttentionBar } from './AttentionBar';
import { HousePills, useWetItems } from './HousePills';
import { pickPills, ruleKey } from '../lib/pills';
import { FreezeLine } from './FreezeLine';
import styles from './pageHeader.module.css';

/** re-render on each minute boundary (the shared minuteTick drifts up to 59 s) */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: number;
    const arm = () => {
      const ms = 60_000 - (Date.now() % 60_000) + 50;
      t = window.setTimeout(() => {
        setNow(new Date());
        arm();
      }, ms);
    };
    arm();
    return () => clearTimeout(t);
  }, []);
  return now;
}

function hourIn(d: Date): number {
  const h = Number(fmtTime(d, { hour: 'numeric', hourCycle: 'h23' }));
  return Number.isFinite(h) ? h : d.getHours();
}

function greeting(d: Date): string {
  const h = hourIn(d);
  if (h >= 5 && h < 12) return 'Good morning';
  if (h >= 12 && h < 17) return 'Good afternoon';
  if (h >= 17 && h < 22) return 'Good evening';
  return 'Good night';
}

function WeatherChip() {
  const all = useEntitiesByDomain('weather').value;
  const id = settings.value.weather.entityId ?? all[0]?.entity_id ?? '__none__';
  const w = useEntity(id).value;
  if (!w || w.state === 'unavailable') return null;
  const t = w.attributes.temperature;
  return (
    <span class={styles.chip} title={conditionLabel(w.state)}>
      <span class={styles.wx}>{conditionIcon(w.state, 18)}</span>
      {typeof t === 'number' ? `${Math.round(t)}°` : conditionLabel(w.state)}
    </span>
  );
}

/**
 * Optional header above grid pages (Settings → Header):
 * greeting and page title with house status on the left, a big clock with
 * the date and the weather on the right.
 */
export function PageHeader({
  title,
  skip,
}: {
  title: string;
  /** pills a Heads-up card on this page shows instead */
  skip?: (key: string) => boolean;
}) {
  const now = useMinute();
  const h = skip ? pickPills(settings.value.header, (k) => !skip(k)) : settings.value.header;
  const alerts = headerAlerts.value.filter((a) => !skip?.(ruleKey(a.id)));
  const wetItems = useWetItems(alerts);
  // EnvView's attention bar instead of alert pills (Settings → Header)
  const bar = h.alertStyle === 'bar';
  const [weather, setWeather] = useState(false);
  const time = fmtTime(now, { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
  const ampm = fmtTime(now, { hour: 'numeric' }).match(/[AP]M$/i)?.[0];
  return (
    <header class={styles.head}>
      <div class={styles.left}>
        <div class={styles.greet}>{greeting(now)}</div>
        {title && <h1 class={styles.title}>{title}</h1>}
        <div class={styles.chips}>
          <HousePills h={h} rules={bar ? [] : alerts} wet={bar ? [] : wetItems} />
        </div>
      </div>
      <button
        type="button"
        class={`${styles.right}${
          h.clockLayout === 'row' ? ` ${styles.clockRow}` : h.clockLayout === 'side' ? ` ${styles.clockSide}` : ''
        }`}
        style={{ '--clock-color': h.clockFollowAccent ? 'var(--accent)' : h.clockColor }}
        onClick={() => setWeather(true)}
        aria-label="Show the weather"
      >
        <div class={styles.time}>
          {time}
          {ampm && <small>{ampm}</small>}
        </div>
        <div class={styles.date}>
          <span>{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <WeatherChip />
          {h.freeze && h.clockLayout !== 'stacked' && <FreezeLine />}
        </div>
        {h.freeze && h.clockLayout === 'stacked' && <FreezeLine />}
      </button>
      {bar && <AttentionBar items={[...wetItems, ...alerts]} class={styles.attention} />}
      {weather && <WeatherPopup onClose={() => setWeather(false)} />}
    </header>
  );
}
