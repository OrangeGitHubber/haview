import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { callSvc } from '../lib/ha/service';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { ensureFloorStructure, floors } from '../lib/ha/floors';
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

/* sizes in rem: card, gap between cards, gap between rooms, the dialog's side
   padding (options.module.css .form, 18px), most cards side by side */
const CARD = 11.5;
const GAP = 0.5;
const AREA_GAP = 1.5;
const PAD = 18 / 16;
const MAX_COLS = 5;

/**
 * How wide the dialog should be for these rooms: rooms sit side by side and
 * wrap (like CSS flex-wrap does with the same widths), so the panel is only as
 * wide as its widest packed row, never a big box around two cards. On a phone
 * the cards shrink so two fit across.
 */
function fitLayout(counts: number[]): { card: number; width: number; cols: number } {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const avail = (window.innerWidth * 0.96) / rem - 2 * PAD - 0.2;
  const card = Math.max(7.5, Math.min(CARD, (avail - GAP) / 2));
  const span = (n: number) => n * card + (n - 1) * GAP;
  const cols = Math.max(1, Math.min(MAX_COLS, Math.floor((avail + GAP) / (card + GAP))));
  const maxRow = span(cols);
  let widest = 0;
  let row = 0;
  for (const n of counts) {
    const w = span(Math.min(n, cols));
    if (row > 0 && row + AREA_GAP + w > maxRow + 0.01) {
      widest = Math.max(widest, row);
      row = 0;
    }
    row += (row > 0 ? AREA_GAP : 0) + w;
  }
  widest = Math.max(widest, row, 18);
  return { card, cols, width: widest + 2 * PAD + 0.2 };
}

/**
 * What's behind a page-header pill: the lights that are on (or the locks, or
 * what's open), grouped by area, as the same cards a room page shows: tap a
 * light for on/off (chevron = brightness/colour), tap a lock to lock it,
 * tap a door/window sensor for its details; hold any card for a nickname.
 * Unlocking or opening a garage asks for a second tap (confirmOpen). Lights
 * can all be switched off and locks all locked at once. Every list closes by
 * itself like the weather popup (header.weatherClose).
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

  const fit = fitLayout(ordered.map(([, g]) => g.ids.length));
  const lightsOn = list.kind === 'lights';
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  return (
    <Modal onClose={onClose} maxWidth={Math.ceil(fit.width * 16)} label={list.title}>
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
        {list.kind === 'locks' && ids.length > 1 && (
          <button
            class={styles.allOff}
            onClick={() => callSvc('lock', 'lock', undefined, { entity_id: ids })}
          >
            <MdiIcon names={['mdi:lock']} />
            Lock all
          </button>
        )}
        {!places && !failed && <p class={opt.dim}>Finding the rooms…</p>}
        {failed && <p class={opt.dim}>Couldn't look up the rooms; showing the list anyway.</p>}
        {(places || failed) && (
          <div
            class={styles.listAreas}
            style={{ '--card-w': `${fit.card}rem`, '--area-gap': `${AREA_GAP}rem` } as Record<string, string>}
          >
          {ordered.map(([area, g]) => (
            <section
              key={area}
              class={styles.listGroup}
              style={{ '--n': String(Math.min(g.ids.length, fit.cols)) } as Record<string, string>}
            >
              <h3 class={styles.listArea}>
                {area}
                {g.floor && g.floor !== area && <span> · {g.floor}</span>}
              </h3>
              <div class={styles.lightCards}>
                {g.ids.map((id) => {
                  // sensors (door/window) have no tap of their own: open the details
                  const sensor = id.startsWith('binary_sensor.');
                  return (
                    <div
                      key={id}
                      class={`${styles.lightCell}${sensor ? ` ${styles.cellTap}` : ''}`}
                      onClick={sensor ? () => setDetails(id) : undefined}
                    >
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
                          options: { entityId: id, confirmOpen: true },
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          </div>
        )}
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

