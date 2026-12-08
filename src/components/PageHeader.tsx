import { useEffect, useState } from 'preact/hooks';
import { settings } from '../lib/settings';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { fmtDate, fmtTime } from '../lib/datetime';
import { conditionIcon, conditionLabel } from '../views/main/weather/weatherIcons';
import { MdiIcon } from './MdiIcon';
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

interface Chip {
  text: string;
  icon: string;
  tone?: 'warm' | 'warn' | 'ok';
}

const OPEN_CLASSES = new Set(['door', 'garage_door', 'opening', 'window']);

/** lights on, locks, open doors and windows, across the whole house */
function useHouseChips(): Chip[] {
  const lights = useEntitiesByDomain('light').value;
  const locks = useEntitiesByDomain('lock').value;
  const binaries = useEntitiesByDomain('binary_sensor').value;
  const covers = useEntitiesByDomain('cover').value;
  // a light group (attributes.entity_id) would count its members twice
  const on = lights.filter((l) => l.state === 'on' && !Array.isArray(l.attributes.entity_id));
  const live = locks.filter((l) => l.state !== 'unavailable' && l.state !== 'unknown');
  const unlocked = live.filter((l) => l.state !== 'locked');
  const open =
    binaries.filter((b) => b.state === 'on' && OPEN_CLASSES.has(String(b.attributes.device_class)))
      .length +
    covers.filter((c) => {
      const dc = c.attributes.device_class;
      return (dc === 'garage' || dc === 'door' || dc === 'gate') && c.state === 'open';
    }).length;
  const chips: Chip[] = [];
  chips.push(
    on.length
      ? {
          text: `${on.length} light${on.length > 1 ? 's' : ''} on`,
          icon: 'mdi:lightbulb-on',
          tone: 'warm',
        }
      : { text: 'Lights off', icon: 'mdi:lightbulb-outline' },
  );
  if (live.length)
    chips.push(
      unlocked.length
        ? { text: `${unlocked.length} unlocked`, icon: 'mdi:lock-open-variant', tone: 'warn' }
        : { text: 'Locked', icon: 'mdi:lock', tone: 'ok' },
    );
  if (open) chips.push({ text: `${open} open`, icon: 'mdi:door-open', tone: 'warn' });
  return chips;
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
 * Optional header above grid pages (Settings → Appearance → Page header):
 * greeting and page title with house status on the left, a big clock with
 * the date and the weather on the right.
 */
export function PageHeader({ title }: { title: string }) {
  const now = useMinute();
  const chips = useHouseChips();
  const time = fmtTime(now, { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
  const ampm = fmtTime(now, { hour: 'numeric' }).match(/[AP]M$/i)?.[0];
  return (
    <header class={styles.head}>
      <div class={styles.left}>
        <div class={styles.greet}>{greeting(now)}</div>
        <h1 class={styles.title}>{title}</h1>
        <div class={styles.chips}>
          {chips.map((c) => (
            <span key={c.text} class={`${styles.chip}${c.tone ? ` ${styles[c.tone]}` : ''}`}>
              <MdiIcon names={[c.icon]} class={styles.chipIcon} />
              {c.text}
            </span>
          ))}
        </div>
      </div>
      <div class={styles.right}>
        <div class={styles.time}>
          {time}
          {ampm && <small>{ampm}</small>}
        </div>
        <div class={styles.date}>
          <span>{fmtDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <WeatherChip />
        </div>
      </div>
    </header>
  );
}
