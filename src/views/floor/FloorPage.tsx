import { useState } from 'preact/hooks';
import { settings, updateFloorOptions, type FloorOptions } from '../../lib/settings';
import {
  areasOfFloor,
  ensureFloorStructure,
  floors,
  useFloorContents,
  type AreaInfo,
  type FloorContents,
} from '../../lib/ha/floors';
import { useEntity } from '../../lib/ha/entities';
import EntityCard from '../../elements/EntityCard';
import { MdiIcon } from '../../components/MdiIcon';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Spinner';
import { GEAR_ICON } from '../../lib/icons';
import { FloorOptionsDialog } from './FloorOptionsDialog';
import {
  areaCards,
  areaGroups,
  areaIconNames,
  domainOf,
  hiddenAreas,
  orderedAreas,
  shownOnFloor,
  usable,
} from './floorModel';
import popup from '../../elements/popup.module.css';
import styles from './floor.module.css';

const CHEVRON = 'M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z';

/**
 * A nav tab built live from one Home Assistant floor: a panel per area with
 * its devices as normal (interactive) entity cards, summary chips, and a
 * popup with everything in the area. Nothing here is stored except the
 * per-floor display options (settings.floorOptions).
 */
export default function FloorPage({ pageId }: { pageId: string }) {
  const page = settings.value.pages.find((p) => p.id === pageId);
  const floorId = page?.floorId ?? '';
  ensureFloorStructure();
  const floor = floors.value?.find((f) => f.floor_id === floorId);
  const areas = areasOfFloor(floorId);
  const opts: FloorOptions = settings.value.floorOptions[floorId] ?? {};
  const { data, error } = useFloorContents(floorId);
  const [openArea, setOpenArea] = useState<AreaInfo | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);

  if (!page) return null;

  const hidden = hiddenAreas(opts, areas);
  const shown = orderedAreas(opts, areas).filter((a) => !hidden.has(a.area_id));
  const hiddenList = orderedAreas(opts, areas).filter((a) => hidden.has(a.area_id));

  return (
    <div class={styles.page}>
      <header class={styles.head}>
        <h1 class={`view-title ${styles.title}`}>{page.title}</h1>
        <span class={styles.sub}>
          {floors.value && !floor
            ? 'This floor no longer exists in Home Assistant'
            : `${areas.length} area${areas.length === 1 ? '' : 's'} · from Home Assistant`}
        </span>
        <button
          class={styles.gear}
          onClick={() => setOptionsOpen(true)}
          aria-label="Floor options"
          title="Floor options"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={GEAR_ICON} fill="currentColor" />
          </svg>
        </button>
      </header>

      {!data ? (
        <div class={styles.loading}>
          {error ? (
            <span>Couldn't load this floor from Home Assistant. It retries when HA changes.</span>
          ) : (
            <Spinner />
          )}
        </div>
      ) : (
        <>
          <div class={styles.areas}>
            {shown.map((a) => (
              <AreaPanel
                key={a.area_id}
                area={a}
                opts={opts}
                data={data}
                onOpen={() => setOpenArea(a)}
              />
            ))}
          </div>
          {hiddenList.length > 0 && (
            <p class={styles.hiddenLine}>
              Hidden here:{' '}
              {hiddenList.map((a, i) => (
                <>
                  {i > 0 && ' · '}
                  <button class={styles.linkBtn} onClick={() => setOpenArea(a)}>
                    {a.name}
                  </button>
                </>
              ))}
            </p>
          )}
        </>
      )}

      {openArea && data && (
        <AreaModal
          area={openArea}
          floorId={floorId}
          pageId={pageId}
          opts={opts}
          data={data}
          onClose={() => setOpenArea(null)}
        />
      )}
      {optionsOpen && (
        <FloorOptionsDialog
          floorId={floorId}
          title={page.title}
          areas={areas}
          onClose={() => setOptionsOpen(false)}
        />
      )}
    </div>
  );
}

function card(pageId: string, id: string) {
  return (
    <EntityCard
      pageId={pageId}
      editing={false}
      element={{ id, type: 'entity', x: 0, y: 0, w: 6, h: 4, options: { entityId: id } }}
    />
  );
}

function AreaPanel({
  area,
  opts,
  data,
  onOpen,
}: {
  area: AreaInfo;
  opts: FloorOptions;
  data: FloorContents;
  onOpen: () => void;
}) {
  const isDead = (id: string) => useEntity(id).value?.state === 'unavailable';
  const { cards, more } = areaCards(area.area_id, opts, data, isDead);
  const total = (data.areas[area.area_id] ?? []).filter((id) => usable(id, data)).length;

  return (
    <section class={styles.panel}>
      <button class={`${popup.panelHead} ${styles.areaHead}`} onClick={onOpen}>
        <MdiIcon names={areaIconNames(area)} class={popup.panelHeadIcon} />
        <span class={popup.panelTitle}>{area.name}</span>
        <svg class={styles.chev} viewBox="0 0 24 24" aria-hidden="true">
          <path d={CHEVRON} fill="currentColor" />
        </svg>
      </button>
      {opts.chips !== false && <AreaChips ids={data.areas[area.area_id] ?? []} data={data} />}
      {cards.length > 0 ? (
        <div class={styles.cards}>
          {cards.map((id) => (
            <div key={id} class={styles.cardCell}>
              {card('', id)}
            </div>
          ))}
        </div>
      ) : (
        <button class={styles.emptyArea} onClick={onOpen}>
          {total > 0
            ? `No controls here · ${total} more in the area view`
            : 'Nothing in this area yet'}
        </button>
      )}
      {more > 0 && (
        <button class={styles.more} onClick={onOpen}>
          + {more} more
        </button>
      )}
    </section>
  );
}

/** Small state summary for an area header. */
function AreaChips({ ids, data }: { ids: string[]; data: FloorContents }) {
  const chips: { text: string; tone?: 'warm' | 'warn' }[] = [];
  let lightsOn = 0;
  let temp: string | null = null;
  let hum: string | null = null;
  let motion = false;
  let open = 0;
  let locks = 0;
  let unlocked = 0;
  let playing = 0;
  for (const id of ids) {
    const d = domainOf(id);
    if (!['light', 'sensor', 'binary_sensor', 'lock', 'media_player', 'cover'].includes(d))
      continue;
    if (!usable(id, data)) continue;
    const e = useEntity(id).value;
    if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
    const dc = e.attributes.device_class;
    if (d === 'light' && e.state === 'on') lightsOn++;
    else if (d === 'sensor' && dc === 'temperature' && temp === null) {
      const n = Number(e.state);
      if (Number.isFinite(n)) temp = `${Math.round(n)}°`;
    } else if (d === 'sensor' && dc === 'humidity' && hum === null) {
      const n = Number(e.state);
      if (Number.isFinite(n)) hum = `${Math.round(n)}% RH`;
    } else if (d === 'binary_sensor' && e.state === 'on') {
      if (dc === 'motion' || dc === 'occupancy' || dc === 'presence') motion = true;
      else if (dc === 'door' || dc === 'window' || dc === 'garage_door' || dc === 'opening') open++;
    } else if (d === 'cover' && (dc === 'garage' || dc === 'door') && e.state === 'open') open++;
    else if (d === 'lock') {
      locks++;
      if (e.state !== 'locked') unlocked++;
    } else if (d === 'media_player' && e.state === 'playing') playing++;
  }
  if (lightsOn)
    chips.push({ text: `${lightsOn} light${lightsOn > 1 ? 's' : ''} on`, tone: 'warm' });
  if (temp) chips.push({ text: temp });
  if (hum) chips.push({ text: hum });
  if (motion) chips.push({ text: 'Motion', tone: 'warm' });
  if (open) chips.push({ text: `${open} open`, tone: 'warn' });
  if (locks) chips.push(unlocked ? { text: 'Unlocked', tone: 'warn' } : { text: 'Locked' });
  if (playing) chips.push({ text: 'Playing' });
  if (!chips.length) return null;
  return (
    <div class={styles.chips}>
      {chips.map((c) => (
        <span
          key={c.text}
          class={`${styles.chip}${c.tone === 'warm' ? ` ${styles.chipWarm}` : ''}${
            c.tone === 'warn' ? ` ${styles.chipWarn}` : ''
          }`}
        >
          {c.text}
        </span>
      ))}
    </div>
  );
}

/** Everything in one area, grouped by device; also where cards are chosen. */
function AreaModal({
  area,
  floorId,
  pageId,
  opts,
  data,
  onClose,
}: {
  area: AreaInfo;
  floorId: string;
  pageId: string;
  opts: FloorOptions;
  data: FloorContents;
  onClose: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const groups = areaGroups(area.area_id, data, showAll);

  const toggle = (id: string) => {
    const pinned = new Set(opts.pinnedEntities ?? []);
    const hidden = new Set(opts.hiddenEntities ?? []);
    if (shownOnFloor(id, opts, data)) {
      pinned.delete(id);
      hidden.add(id);
    } else {
      hidden.delete(id);
      pinned.add(id);
    }
    updateFloorOptions(floorId, { pinnedEntities: [...pinned], hiddenEntities: [...hidden] });
  };

  return (
    <Modal onClose={onClose} maxWidth={1100} label={area.name}>
      <header class={popup.popupHeader}>
        <MdiIcon names={areaIconNames(area)} class={popup.popupHeaderIcon} />
        <span class={popup.popupHeaderTitle}>{area.name}</span>
        <button
          class={`${styles.modeBtn}${choosing ? ` ${styles.modeOn}` : ''}`}
          onClick={() => setChoosing(!choosing)}
          aria-pressed={choosing}
        >
          {choosing ? 'Done' : 'Choose cards'}
        </button>
        <button class={popup.popupClose} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={`${popup.popupBody} ${styles.modalBody}`}>
        {choosing && (
          <p class={styles.hint}>
            Tick what shows on the {area.name} panel. Ticked cards come first; the rest stay in this
            popup.
          </p>
        )}
        {groups.length === 0 && <p class={styles.hint}>Nothing in this area.</p>}
        {groups.map((g) => (
          <section key={g.name} class={styles.group}>
            <h3 class={styles.groupTitle}>{g.name}</h3>
            <div class={styles.groupCards} style={{ '--n': String(Math.min(g.ids.length, 6)) }}>
              {g.ids.map((id) => {
                const on = shownOnFloor(id, opts, data);
                return (
                  <div
                    key={id}
                    class={`${styles.cardCell}${choosing ? ` ${styles.choosing}` : ''}`}
                  >
                    {card(pageId, id)}
                    {choosing && (
                      <button
                        class={`${styles.pick}${on ? ` ${styles.pickOn}` : ''}`}
                        onClick={() => toggle(id)}
                        aria-pressed={on}
                        aria-label={`${on ? 'Remove from' : 'Add to'} the ${area.name} panel`}
                      >
                        <span class={styles.pickBadge}>{on ? '✓' : '+'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <label class={styles.allToggle}>
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll((e.target as HTMLInputElement).checked)}
          />
          Also show hidden, config and diagnostic entities
        </label>
      </div>
    </Modal>
  );
}
