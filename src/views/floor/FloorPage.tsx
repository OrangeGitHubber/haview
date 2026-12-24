import { Glyph } from '../../components/Glyph';
import { at } from '../../lib/base';
import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { settings, updateFloorOptions, type FloorOptions } from '../../lib/settings';
import {
  areaList,
  areasOfFloor,
  ensureFloorStructure,
  floors,
  useFloorContents,
  type AreaInfo,
  type FloorContents,
} from '../../lib/ha/floors';
import { useEntity } from '../../lib/ha/entities';
import { currentRoute, navigate, subOfRoute } from '../../lib/router';
import { deleteMedia, preparePhoto, uploadMedia } from '../../lib/lookPhotos';
import EntityCard from '../../elements/EntityCard';
import { MdiIcon } from '../../components/MdiIcon';
import { Spinner } from '../../components/Spinner';
import { showToast } from '../../components/Toast';
import { GEAR_ICON } from '../../lib/icons';
import { FloorOptionsDialog } from './FloorOptionsDialog';
import {
  areaCards,
  areaGroups,
  areaIconNames,
  areaSummary,
  DEFAULT_MOTION_HOLD,
  hiddenAreas,
  orderedAreas,
  shownOnFloor,
  usable,
  type AreaChip,
} from './floorModel';
import popup from '../../elements/popup.module.css';
import styles from './floor.module.css';

const CHEVRON = 'M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6z';
const BACK = 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z';
/** room photos never fill the screen: a smaller sharp copy is enough */
const ROOM_PHOTO_EDGE = 1280;

const stateOf = (id: string) => useEntity(id).value;

/** a clock for "motion a moment ago": ticks every 5 s while a floor shows */
const nowTick = signal(Date.now());
let tickUsers = 0;
let tickTimer: ReturnType<typeof setInterval> | undefined;
function useNowTick(): number {
  useEffect(() => {
    if (tickUsers++ === 0) {
      nowTick.value = Date.now(); // the clock stood still while no floor showed
      tickTimer = setInterval(() => (nowTick.value = Date.now()), 5000);
    }
    return () => {
      if (--tickUsers === 0) clearInterval(tickTimer);
    };
  }, []);
  return nowTick.value;
}

const summaryOf = (ids: string[], data: FloorContents, opts: FloorOptions) =>
  areaSummary(ids, data, stateOf, opts.motionHold ?? DEFAULT_MOTION_HOLD, nowTick.value);

/**
 * A nav tab built live from one Home Assistant floor. Room style (default):
 * a 2×2 card per area (photo or accent tint, icon, climate, state chips)
 * that opens the room's own page at #/<page>/<area_id>. Panel style: the
 * area's cards inline. Nothing is stored except the per-floor display
 * options and room photos (settings.floorOptions).
 */
export default function FloorPage({ pageId }: { pageId: string }) {
  const page = settings.value.pages.find((p) => p.id === pageId);
  const floorId = page?.floorId ?? '';
  ensureFloorStructure();
  const floor = floors.value?.find((f) => f.floor_id === floorId);
  const areas = areasOfFloor(floorId);
  const opts: FloorOptions = settings.value.floorOptions[floorId] ?? {};
  const { data, error } = useFloorContents(floorId);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const roomId = subOfRoute(currentRoute.value);
  useNowTick();

  if (!page) return null;

  // a room page (an unknown or deleted area falls back to the floor)
  const room = roomId ? (areaList.value.find((a) => a.area_id === roomId) ?? null) : null;
  if (room && data)
    return <RoomPage area={room} floorId={floorId} pageId={pageId} opts={opts} data={data} />;

  const hidden = hiddenAreas(opts, areas);
  const shown = orderedAreas(opts, areas).filter((a) => !hidden.has(a.area_id));
  const hiddenList = orderedAreas(opts, areas).filter((a) => hidden.has(a.area_id));
  const open = (a: AreaInfo) => navigate(`${pageId}/${encodeURIComponent(a.area_id)}`);
  const style = opts.style ?? 'rooms';
  const rooms = style === 'rooms';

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
            <Glyph name="gear" d={GEAR_ICON} />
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
          <div class={rooms ? styles.rooms : style === 'groups' ? styles.groupsWrap : styles.areas}>
            {shown.map((a) =>
              style === 'groups' ? (
                <AreaGroup key={a.area_id} area={a} opts={opts} data={data} onOpen={() => open(a)} />
              ) : rooms ? (
                <RoomCard key={a.area_id} area={a} opts={opts} data={data} onOpen={() => open(a)} />
              ) : (
                <AreaPanel
                  key={a.area_id}
                  area={a}
                  opts={opts}
                  data={data}
                  onOpen={() => open(a)}
                />
              ),
            )}
          </div>
          {hiddenList.length > 0 && (
            <p class={styles.hiddenLine}>
              Hidden here:{' '}
              {hiddenList.map((a, i) => (
                <>
                  {i > 0 && ' · '}
                  <button class={styles.linkBtn} onClick={() => open(a)}>
                    {a.name}
                  </button>
                </>
              ))}
            </p>
          )}
        </>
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

/** `headings`: what is written above the card, left out of its name */
function card(pageId: string, id: string, headings: string[]) {
  return (
    <EntityCard
      pageId={pageId}
      editing={false}
      element={{
        id,
        type: 'entity',
        x: 0,
        y: 0,
        w: 6,
        h: 4,
        options: { entityId: id, room: true, headings },
      }}
    />
  );
}

function Chips({ chips, extra }: { chips: AreaChip[]; extra?: string[] }) {
  const all: AreaChip[] = [...(extra ?? []).map((text) => ({ text, icon: '' })), ...chips];
  if (!all.length) return null;
  return (
    <span class={styles.chips}>
      {all.map((c) => (
        <span
          key={c.text}
          class={`${styles.chip}${c.tone === 'warm' ? ` ${styles.chipWarm}` : ''}${
            c.tone === 'warn' ? ` ${styles.chipWarn}` : ''
          }${c.tone === 'motion' ? ` ${styles.chipMotion}` : ''}`}
        >
          {c.icon && <MdiIcon names={[c.icon]} class={styles.chipIcon} />}
          {c.text}
        </span>
      ))}
    </span>
  );
}

/** A 2×2 room card: photo (or accent tint), icon badge, climate, chips. */
function RoomCard({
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
  const ids = data.areas[area.area_id] ?? [];
  const sum = summaryOf(ids, data, opts);
  const photo = opts.areaPhotos?.[area.area_id];
  const isDead = (id: string) => stateOf(id)?.state === 'unavailable';
  const controls = areaCards(area.area_id, { ...opts, maxCards: 0 }, data, isDead).cards.length;
  const line = sum.climate.length
    ? sum.climate.join(' · ')
    : controls
      ? `${controls} control${controls === 1 ? '' : 's'}`
      : 'No controls';
  return (
    <button
      class={`${styles.room}${photo ? ` ${styles.roomPhoto}` : ''}${sum.lightsOn ? ` ${styles.lit}` : ''}${
        sum.motion === 'live'
          ? ` ${styles.moving}`
          : sum.motion === 'recent'
            ? ` ${styles.moved}`
            : ''
      }`}
      style={photo ? { '--room-photo': `url("${at(photo.src)}")` } : undefined}
      onClick={onOpen}
      aria-label={`Open ${area.name}`}
    >
      {!photo && <MdiIcon names={areaIconNames(area)} class={styles.roomWatermark} />}
      <span class={styles.roomInner}>
        <span class={styles.roomHead}>
          <span class={styles.roomBadge}>
            <MdiIcon names={areaIconNames(area)} />
          </span>
          <span class={styles.roomSum}>{line}</span>
          {sum.motion && (
            <span class={styles.motionDot} title="Motion">
              <MdiIcon
                names={[sum.chips.find((c) => c.tone === 'motion')?.icon ?? 'mdi:motion-sensor']}
              />
            </span>
          )}
        </span>
        <span class={styles.roomName}>{area.name}</span>
        {opts.chips !== false && sum.chips.length > 0 && (
          <span class={styles.roomChips}>
            <Chips chips={sum.chips} />
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * EnvView group (floor style 'groups'): the room's name with what is going
 * on written at the right ("2 lights on · 1 open", red when something is
 * open or unlocked), then its cards as tiles. Tap the name for the room page.
 */
function AreaGroup({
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
  const isDead = (id: string) => stateOf(id)?.state === 'unavailable';
  const { cards, more } = areaCards(area.area_id, opts, data, isDead);
  const ids = data.areas[area.area_id] ?? [];
  const sum = summaryOf(ids, data, opts);
  const parts = [...sum.chips.map((c) => c.text), ...sum.climate];
  const tone = sum.chips.some((c) => c.tone === 'warn')
    ? 'bad'
    : sum.lightsOn || sum.motion
      ? 'on'
      : undefined;
  return (
    <section class={styles.evGroup}>
      <button class={styles.evHead} onClick={onOpen} aria-label={`Open ${area.name}`}>
        <MdiIcon names={areaIconNames(area)} class={styles.evHeadIcon} />
        <h2 class={styles.evName}>{area.name}</h2>
        <span class={styles.evCount} data-tone={tone}>
          {opts.chips === false ? '' : parts.length ? parts.join(' · ') : 'All quiet'}
        </span>
      </button>
      {cards.length > 0 ? (
        <div class={styles.evTiles}>
          {cards.map((id) => (
            <div key={id} class={styles.evCell}>
              {card('', id, [area.name])}
            </div>
          ))}
        </div>
      ) : (
        <button class={styles.emptyArea} onClick={onOpen}>
          Nothing to control here · open the room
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
  const isDead = (id: string) => stateOf(id)?.state === 'unavailable';
  const { cards, more } = areaCards(area.area_id, opts, data, isDead);
  const ids = data.areas[area.area_id] ?? [];
  const total = ids.filter((id) => usable(id, data)).length;
  const sum = summaryOf(ids, data, opts);

  return (
    <section class={styles.panel}>
      <button class={`${popup.panelHead} ${styles.areaHead}`} onClick={onOpen}>
        <MdiIcon names={areaIconNames(area)} class={popup.panelHeadIcon} />
        <span class={popup.panelTitle}>{area.name}</span>
        <svg class={styles.chev} viewBox="0 0 24 24" aria-hidden="true">
          <Glyph name="chevron" d={CHEVRON} />
        </svg>
      </button>
      {opts.chips !== false && <Chips chips={sum.chips} extra={sum.climate} />}
      {cards.length > 0 ? (
        <div class={styles.cards}>
          {cards.map((id) => (
            <div key={id} class={styles.cardCell}>
              {card('', id, [area.name])}
            </div>
          ))}
        </div>
      ) : (
        <button class={styles.emptyArea} onClick={onOpen}>
          {total > 0
            ? `No controls here · ${total} more in the room view`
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

/**
 * One room as a page: header (photo or tint, back button, climate, chips),
 * the room's controls, then everything else in the room grouped by device.
 * "Choose cards" picks which entities count as the room's controls (the
 * same per-floor pins the panels use).
 */
function RoomPage({
  area,
  floorId,
  pageId,
  opts,
  data,
}: {
  area: AreaInfo;
  floorId: string;
  pageId: string;
  opts: FloorOptions;
  data: FloorContents;
}) {
  const [choosing, setChoosing] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = data.areas[area.area_id] ?? [];
  const sum = summaryOf(ids, data, opts);
  const photo = opts.areaPhotos?.[area.area_id];
  const isDead = (id: string) => stateOf(id)?.state === 'unavailable';
  const { cards } = areaCards(area.area_id, { ...opts, maxCards: 0 }, data, isDead);
  const inControls = new Set(cards);
  const groups = areaGroups(area.area_id, data, showAll)
    .map((g) => ({ ...g, ids: g.ids.filter((id) => !inControls.has(id)) }))
    .filter((g) => g.ids.length);
  const moreCount = groups.reduce((n, g) => n + g.ids.length, 0);
  const moreOpen = showMore || choosing || cards.length === 0;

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

  const setPhoto = (next: { src: string; blur: string } | null) => {
    const all = { ...(settings.peek().floorOptions[floorId]?.areaPhotos ?? {}) };
    const old = all[area.area_id];
    if (next) all[area.area_id] = next;
    else delete all[area.area_id];
    updateFloorOptions(floorId, { areaPhotos: Object.keys(all).length ? all : undefined });
    if (old) {
      void deleteMedia(old.src);
      void deleteMedia(old.blur);
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const { sharp, blur } = await preparePhoto(file, ROOM_PHOTO_EDGE);
      const src = await uploadMedia(sharp);
      const blurUrl = await uploadMedia(blur);
      setPhoto({ src, blur: blurUrl });
    } catch (e) {
      showToast({ message: (e as Error).message, duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  const cell = (id: string, heading = '') => {
    const on = shownOnFloor(id, opts, data);
    return (
      <div key={id} class={`${styles.cardCell}${choosing ? ` ${styles.choosing}` : ''}`}>
        {card(pageId, id, [heading, area.name])}
        {choosing && (
          <button
            class={`${styles.pick}${on ? ` ${styles.pickOn}` : ''}`}
            onClick={() => toggle(id)}
            aria-pressed={on}
            aria-label={`${on ? 'Remove from' : 'Add to'} the ${area.name} controls`}
          >
            <span class={styles.pickBadge}>{on ? '✓' : '+'}</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div class={styles.page}>
      <header
        class={`${styles.roomHero}${photo ? ` ${styles.roomPhoto}` : ''}${sum.lightsOn ? ` ${styles.lit}` : ''}`}
        style={photo ? { '--room-photo': `url("${at(photo.blur)}")` } : undefined}
      >
        <button
          class={styles.back}
          onClick={() => navigate(pageId)}
          aria-label="Back to the floor"
          title="Back"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <Glyph name="back" d={BACK} />
          </svg>
        </button>
        <span class={styles.roomBadge}>
          <MdiIcon names={areaIconNames(area)} />
        </span>
        <span class={styles.heroText}>
          <h1 class={styles.heroName}>{area.name}</h1>
          <Chips chips={sum.chips} extra={sum.climate} />
        </span>
        <span class={styles.heroBtns}>
          <label class={`${styles.modeBtn}${busy ? ` ${styles.busy}` : ''}`}>
            {busy ? 'Uploading…' : photo ? 'Change photo' : 'Add photo'}
            <input
              type="file"
              accept="image/*"
              hidden
              disabled={busy}
              onChange={(e) => {
                const input = e.target as HTMLInputElement;
                const f = input.files?.[0];
                input.value = '';
                if (f) void upload(f);
              }}
            />
          </label>
          {photo && (
            <button
              class={styles.modeBtn}
              onClick={() => {
                if (confirm(`Remove the ${area.name} photo?`)) setPhoto(null);
              }}
            >
              Remove photo
            </button>
          )}
          <button
            class={`${styles.modeBtn}${choosing ? ` ${styles.modeOn}` : ''}`}
            onClick={() => setChoosing(!choosing)}
            aria-pressed={choosing}
          >
            {choosing ? 'Done' : 'Choose cards'}
          </button>
        </span>
      </header>

      {choosing && (
        <p class={styles.hint}>
          Tick what shows as {area.name}'s controls (also on the panel layout). The rest stays under
          More in this room. Hold any card to give it a nickname.
        </p>
      )}

      {cards.length > 0 && <div class={styles.roomCards}>{cards.map((id) => cell(id))}</div>}
      {cards.length === 0 && !choosing && (
        <p class={styles.hint}>
          {moreCount > 0 ? 'No controls chosen for this room.' : 'Nothing in this room yet.'}
        </p>
      )}

      {moreCount > 0 && !moreOpen && (
        <button class={styles.more} onClick={() => setShowMore(true)}>
          More in this room ({moreCount})
        </button>
      )}
      {moreOpen && moreCount > 0 && (
        <div class={styles.modalBody}>
          {groups.map((g) => (
            <section
              key={g.name}
              class={styles.group}
              style={{ '--n': String(Math.min(g.ids.length, 6)) }}
            >
              <h3 class={styles.groupTitle}>{g.name}</h3>
              <div class={styles.groupCards}>{g.ids.map((id) => cell(id, g.name))}</div>
            </section>
          ))}
        </div>
      )}
      {moreOpen && (
        <label class={styles.allToggle}>
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll((e.target as HTMLInputElement).checked)}
          />
          Also show hidden, config and diagnostic entities
        </label>
      )}
    </div>
  );
}
