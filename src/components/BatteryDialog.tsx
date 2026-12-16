import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { clearBatteryPill, type BatteryPill } from '../lib/ha/batteries';
import { DevicePopup } from '../elements/DevicePopup';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { fmtDate, fmtTime } from '../lib/datetime';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

function batteryIcon(level: number | null): string {
  if (level === null) return 'mdi:battery-unknown';
  const step = Math.max(1, Math.min(9, Math.round(level / 10)));
  return level < 5 ? 'mdi:battery-outline' : `mdi:battery-${step}0`;
}

function when(d: Date): string {
  const today = new Date().toDateString() === d.toDateString();
  const t = fmtTime(d, { hour: 'numeric', minute: '2-digit' });
  return today ? `today at ${t}` : `${fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' })} at ${t}`;
}

/**
 * Behind the low-battery pill: each device below its Battery Notes threshold
 * with its level, where it is and what battery it takes, plus a shopping
 * line. "Clear" hides the pill on this screen until the battery check runs
 * again. Closes by itself like the other pill lists (header.weatherClose).
 */
export function BatteryDialog({ pill, onClose }: { pill: BatteryPill; onClose: () => void }) {
  const { low } = pill;
  const [places, setPlaces] = useState<Record<string, EntityPlace>>({});
  const [details, setDetails] = useState<string | null>(null);
  const ids = low.map((b) => b.entityId).join(',');
  useEffect(() => {
    let alive = true;
    if (ids)
      placesOf(ids.split(','))
        .then((p) => alive && setPlaces(p))
        .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ids]);

  // what to buy: disposable batteries only, counted per type
  const buy = new Map<string, number>();
  for (const b of low) if (b.type && !b.rechargeable) buy.set(b.type, (buy.get(b.type) ?? 0) + 1);
  const shopping = [...buy].map(([t, n]) => (n > 1 ? `${t} (×${n})` : t));

  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  const clear = () => {
    clearBatteryPill(pill.anchor);
    onClose();
  };
  return (
    <Modal onClose={onClose} maxWidth={520} label="Low batteries">
      <header class={opt.header}>
        <span>Low batteries · {low.length}</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <ul class={styles.batList}>
          {low.map((b) => {
            const p = places[b.entityId];
            const lvl = b.level === null ? null : Math.round(b.level);
            return (
              <li key={b.entityId}>
                <button type="button" class={styles.batRow} onClick={() => setDetails(b.entityId)}>
                  <MdiIcon names={[batteryIcon(b.level), 'mdi:battery-alert']} class={styles.batIcon} />
                  <span class={styles.batName}>
                    {b.name}
                    {p?.area && <small>{p.area}</small>}
                  </span>
                  <span class={styles.batLevel}>
                    <b>{lvl === null ? '?' : `${lvl}%`}</b>
                    <small>
                      {b.threshold !== null && `alert at ${b.threshold}%`}
                      {b.type && ` · ${b.type}`}
                    </small>
                  </span>
                  <span
                    class={styles.batBar}
                    style={{
                      '--lvl': `${Math.max(0, Math.min(100, lvl ?? 0))}%`,
                      '--thr': `${b.threshold ?? 0}%`,
                    } as Record<string, string>}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
        {shopping.length > 0 && (
          <p class={styles.batBuy}>
            <MdiIcon names={['mdi:cart-outline']} /> To buy: {shopping.join(' · ')}
          </p>
        )}
        <div class={styles.batFoot}>
          <span class={opt.dim}>
            {pill.checkedAt
              ? `Battery check ran ${when(pill.checkedAt)}.`
              : 'No battery-check automation found; clearing lasts until tomorrow.'}
          </span>
          <button type="button" class={styles.allOff} onClick={clear}>
            <MdiIcon names={['mdi:check']} />
            Clear until the next check
          </button>
        </div>
      </div>
      {secs > 0 && (
        <div
          key={round}
          class={`${styles.wxTimer} ${styles.listTimer}`}
          style={{ animationDuration: `${secs}s` }}
          aria-hidden="true"
        />
      )}
      {details && <DevicePopup entityId={details} onClose={() => setDetails(null)} />}
    </Modal>
  );
}
