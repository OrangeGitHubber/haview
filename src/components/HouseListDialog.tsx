import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { useEntity } from '../lib/ha/entities';
import { callSvc } from '../lib/ha/service';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { ensureFloorStructure, floors } from '../lib/ha/floors';
import { displayName } from '../lib/names';
import { entityIcon, stateText, stateTone } from '../elements/EntityCard';
import EntityCard from '../elements/EntityCard';
import { DevicePopup } from '../elements/DevicePopup';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

export interface HouseList {
  kind: 'lights' | 'locks' | 'open';
  title: string;
  ids: string[];
}

const NO_AREA = 'No area';

/**
 * What's behind a page-header pill: the lights that are on (or the locks, or
 * what's open), grouped by area. Lights show as the same cards as on a room
 * page (tap = on/off, chevron = brightness/colour, hold = nickname) and can
 * all be switched off at once; the lights list closes by itself like the
 * weather popup (header.weatherClose). Lock and open rows open the device's
 * details.
 */
export function HouseListDialog({ list, onClose }: { list: HouseList; onClose: () => void }) {
  // the pill's own list when it was tapped; rows that change state stay
  // listed (dimmed) so a light switched off by mistake can be turned back on
  const [ids] = useState(list.ids);
  const [places, setPlaces] = useState<Record<string, EntityPlace> | null>(null);
  const [failed, setFailed] = useState(false);
  const [details, setDetails] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    placesOf(ids)
      .then((p) => alive && setPlaces(p))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [ids]);

  // group by area; areas in HA's floor order, then by name; "No area" last
  ensureFloorStructure();
  const floorRank = (name: string | null) => {
    const i = floors.value?.findIndex((f) => f.name === name) ?? -1;
    return i < 0 ? 99 : i;
  };
  const groups = new Map<string, { floor: string | null; ids: string[] }>();
  for (const id of ids) {
    const p = places?.[id];
    const area = p?.area ?? NO_AREA;
    const g = groups.get(area) ?? { floor: p?.floor ?? null, ids: [] };
    g.ids.push(id);
    groups.set(area, g);
  }
  const ordered = [...groups].sort(
    ([a, ga], [b, gb]) =>
      (a === NO_AREA ? 1 : 0) - (b === NO_AREA ? 1 : 0) ||
      floorRank(ga.floor) - floorRank(gb.floor) ||
      a.localeCompare(b),
  );

  const lightsOn = list.kind === 'lights';
  const secs = lightsOn ? settings.value.header.weatherClose : 0;
  const round = useAutoClose(secs, onClose);
  return (
    <Modal onClose={onClose} maxWidth={lightsOn ? 760 : 520} label={list.title}>
      <header class={opt.header}>
        <span>
          {list.title} · {ids.length}
        </span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        {lightsOn && ids.length > 1 && (
          <button
            class={styles.allOff}
            onClick={() => callSvc('homeassistant', 'turn_off', undefined, { entity_id: ids })}
          >
            <MdiIcon names={['mdi:lightbulb-group-off', 'mdi:lightbulb-off']} />
            Turn all off
          </button>
        )}
        {!places && !failed && <p class={opt.dim}>Finding the rooms…</p>}
        {failed && <p class={opt.dim}>Couldn't look up the rooms; showing the list anyway.</p>}
        {(places || failed) &&
          ordered.map(([area, g]) => (
            <section key={area} class={styles.listGroup}>
              <h3 class={styles.listArea}>
                {area}
                {g.floor && g.floor !== area && <span> · {g.floor}</span>}
              </h3>
              {lightsOn ? (
                <div class={styles.lightCards}>
                  {g.ids.map((id) => (
                    <div key={id} class={styles.lightCell}>
                      <EntityCard
                        pageId=""
                        editing={false}
                        element={{
                          id,
                          type: 'entity',
                          x: 0,
                          y: 0,
                          w: 6,
                          h: 4,
                          options: { entityId: id },
                        }}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                g.ids.map((id) => (
                  <Row key={id} id={id} kind={list.kind} onDetails={() => setDetails(id)} />
                ))
              )}
            </section>
          ))}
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

function Row({
  id,
  kind,
  onDetails,
}: {
  id: string;
  kind: HouseList['kind'];
  onDetails: () => void;
}) {
  const e = useEntity(id).value;
  if (!e) return null;
  const icon = entityIcon(e);
  return (
    <div class={styles.listRow}>
      <button class={styles.listMain} onClick={onDetails}>
        <MdiIcon
          names={icon.names}
          fallbackPath={icon.fallbackPath}
          class={styles.listIcon}
          style={{ color: `var(--tone-${stateTone(e) ?? 'off'})` }}
        />
        <span class={styles.listName}>{displayName(e, id)}</span>
        <span class={styles.listState}>{stateText(e)}</span>
      </button>
      {kind === 'locks' && (
        <LockSwitch
          id={id}
          locked={e.state === 'locked'}
          name={displayName(e, id)}
          state={e.state}
        />
      )}
    </div>
  );
}

/**
 * Lock / unlock from the list. Locking is one tap; unlocking asks for a
 * second tap within 4 s ("Tap to unlock"), so a stray touch on the kiosk
 * can't open a door.
 */
function LockSwitch({
  id,
  locked,
  name,
  state,
}: {
  id: string;
  locked: boolean;
  name: string;
  state: string;
}) {
  const [arm, setArm] = useState(false);
  useEffect(() => {
    if (!arm) return;
    const t = setTimeout(() => setArm(false), 4000);
    return () => clearTimeout(t);
  }, [arm]);
  useEffect(() => setArm(false), [state]);
  const busy = state === 'locking' || state === 'unlocking';
  const tap = () => {
    if (busy) return;
    if (!locked) {
      callSvc('lock', 'lock', undefined, { entity_id: id });
    } else if (arm) {
      setArm(false);
      callSvc('lock', 'unlock', undefined, { entity_id: id });
    } else setArm(true);
  };
  return (
    <>
      {arm && <span class={styles.lockAsk}>Tap again to unlock</span>}
      <button
        class={`${styles.listToggle} ${locked ? styles.lockOn : styles.lockOff}${arm ? ` ${styles.lockArm}` : ''}`}
        onClick={tap}
        disabled={busy}
        aria-label={locked ? `Unlock ${name}` : `Lock ${name}`}
        aria-pressed={locked}
      >
        <span />
      </button>
    </>
  );
}
