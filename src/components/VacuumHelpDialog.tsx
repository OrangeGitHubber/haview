import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { clearBinPill, clearVacuumPill, type StuckVacuum } from '../lib/ha/vacuumHelp';
import { DevicePopup } from '../elements/DevicePopup';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { fmtDate, fmtTime } from '../lib/datetime';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

function since(t: string): string {
  const d = new Date(t);
  const time = fmtTime(d, { hour: 'numeric', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString()
    ? `since ${time}`
    : `since ${fmtDate(d, { weekday: 'short' })} ${time}`;
}

/**
 * Behind the stuck-vacuum pill: each vacuum that needs a hand, what it says is
 * wrong and since when. A row opens the vacuum's own popup (start, send home,
 * find it). It closes once every vacuum was helped; "Clear" hides the pill on
 * this screen until then. With `bin` it is the list behind the full-bin pill:
 * the vacuums to empty, and it closes once every bin was emptied.
 */
export function VacuumHelpDialog({
  stuck,
  bin = false,
  onClose,
}: {
  stuck: StuckVacuum[];
  bin?: boolean;
  onClose: () => void;
}) {
  const [places, setPlaces] = useState<Record<string, EntityPlace>>({});
  const [details, setDetails] = useState<string | null>(null);
  const ids = stuck.map((v) => v.entityId).join(',');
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

  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  // helped: nothing left to show, but leave the vacuum's popup open if it is
  const done = !stuck.length && !details;
  useEffect(() => {
    if (done) onClose();
  }, [done]);
  const clear = () => {
    (bin ? clearBinPill : clearVacuumPill)(stuck);
    onClose();
  };
  const own = details && <DevicePopup key="own" entityId={details} onClose={() => setDetails(null)} />;
  if (!stuck.length) return <>{own}</>;
  return (
    <>
    <Modal key="list" onClose={onClose} maxWidth={520} label={bin ? 'Robot vacuums with a full bin' : 'Robot vacuums that need help'}>
      <header class={opt.header}>
        <span>
          {bin
            ? stuck.length > 1
              ? `Vacuum bins to empty · ${stuck.length}`
              : 'Empty the vacuum’s bin'
            : stuck.length > 1
              ? `Vacuums that need help · ${stuck.length}`
              : 'Vacuum needs help'}
        </span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <ul class={styles.batList}>
          {stuck.map((v) => (
            <li key={v.entityId}>
              <button
                type="button"
                class={`${styles.batRow} ${styles.vacRow}${bin ? ` ${styles.binRow}` : ''}`}
                onClick={() => setDetails(v.entityId)}
              >
                <MdiIcon
                  names={bin ? ['mdi:delete-alert-outline'] : ['mdi:robot-vacuum-alert', 'mdi:robot-vacuum']}
                  class={styles.batIcon}
                />
                <span class={styles.batName}>
                  {v.name}
                  {places[v.entityId]?.area && <small>{places[v.entityId].area}</small>}
                </span>
                <span class={styles.batLevel}>
                  <small>{since(v.since)}</small>
                </span>
                <span class={styles.vacProblem}>{v.problem ?? 'It stopped and needs a hand'}</span>
              </button>
            </li>
          ))}
        </ul>
        <div class={styles.batFoot}>
          <span class={opt.dim}>
            {bin
              ? 'Take the bin out, empty it and put it back: this goes away by itself.'
              : 'Tap a vacuum to start it, send it home or find it.'}
          </span>
          <button type="button" class={styles.allOff} onClick={clear}>
            <MdiIcon names={['mdi:check']} />
            Clear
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
    </Modal>
    {own}
    </>
  );
}
