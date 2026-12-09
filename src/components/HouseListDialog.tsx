import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { useEntity } from '../lib/ha/entities';
import { callSvc } from '../lib/ha/service';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { ensureFloorStructure, floors } from '../lib/ha/floors';
import { displayName } from '../lib/names';
import { entityIcon, stateText } from '../elements/EntityCard';
import { EntityDetailsModal } from '../elements/EntityDetailsModal';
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
 * what's open), grouped by area. Lights can be switched off from here, one
 * by one or all at once; any row opens that device's details.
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
  return (
    <Modal onClose={onClose} maxWidth={520} label={list.title}>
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
            onClick={() => callSvc('light', 'turn_off', undefined, { entity_id: ids })}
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
                {g.floor && <span> · {g.floor}</span>}
              </h3>
              {g.ids.map((id) => (
                <Row key={id} id={id} kind={list.kind} onDetails={() => setDetails(id)} />
              ))}
            </section>
          ))}
      </div>
      {details && <EntityDetailsModal entityId={details} onClose={() => setDetails(null)} />}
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
  const on = e.state === 'on';
  const icon = entityIcon(e);
  const bri = e.attributes.brightness;
  const state =
    kind === 'lights' && on && typeof bri === 'number'
      ? `${Math.round((bri / 255) * 100)}%`
      : stateText(e);
  return (
    <div class={`${styles.listRow}${kind === 'lights' && !on ? ` ${styles.listOff}` : ''}`}>
      <button class={styles.listMain} onClick={onDetails}>
        <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} class={styles.listIcon} />
        <span class={styles.listName}>{displayName(e, id)}</span>
        <span class={styles.listState}>{state}</span>
      </button>
      {kind === 'lights' && (
        <button
          class={`${styles.listToggle}${on ? ` ${styles.listToggleOn}` : ''}`}
          onClick={() => callSvc('light', 'toggle', undefined, { entity_id: id })}
          aria-label={`${on ? 'Turn off' : 'Turn on'} ${displayName(e, id)}`}
          aria-pressed={on}
        >
          <span />
        </button>
      )}
    </div>
  );
}
