import { useCallback, useRef, useState } from 'preact/hooks';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity, useEntitiesByDomain } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { useElementSize } from '../lib/useElementSize';
import { MdiIcon } from '../components/MdiIcon';
import { stateTone } from './EntityCard';
import { DOING_LABEL } from './vacuumModel';
import {
  BatteryRing,
  CommandButtons,
  DoingChip,
  NeedChips,
  useStatusLine,
  useVacuum,
  VacuumPopup,
  WeekBars,
} from './VacuumPopup';
import { useCleanHistory } from './useCleanHistory';
import el from './elements.module.css';
import styles from './vacuum.module.css';

/**
 * Robot vacuums widget: one panel per vacuum (any HA vacuum entity) with the
 * battery as a ring around the robot, what it is doing, the last clean, what
 * it needs (bin full, water tank empty), how long it cleaned on each of the
 * last 7 days, and its buttons. Tap a panel for suction, rooms and counts.
 */
export interface VacuumsOptions {
  title?: string;
  /** vacuum entities to show, in this order; empty/missing = every vacuum */
  entityIds?: string[];
  /** Start / Pause / Send home on the card (default on) */
  showButtons?: boolean;
  /** the 7-day bars (default on) */
  showWeek?: boolean;
}

/** `full`: the ring with its text, the week and worded buttons. `row`: one
    line with round icon buttons. */
type PanelLayout = 'full' | 'row';

interface Layout {
  panel: PanelLayout;
  cols: number;
  /** how wide one panel is: `slim` has no room for buttons, `narrow` for one and no chip */
  width: 'wide' | 'narrow' | 'slim';
  /** rows so low that a narrow one only holds the name and one line */
  tight: boolean;
  /** the 7-day bars: beside the words, on a line of their own, or no room */
  week: 'side' | 'below' | 'none';
}

/* All in text units (unitOf): what a panel needs side by side, as a full
   panel, as a row in a list, and as a narrow column. */
const FULL_W = 15;
const FULL_H = 9;
const ROW_H = 3.9;
const TIGHT_H = 5;
const WEEK_W = 20;
const WEEK_H = 17;
const COL_W = 9;
/** a card this low (one tile row) has no room for a heading above its panels */
const LOW_H = 9.5;
/** the heading and the card's padding */
const HEAD_H = 2.4;
const PAD = 1.6;

/** px per text unit: 1rem on a Free layout page; on a Tiles page the text is
    sized from the tile (bigger tiles on a phone), so the unit is too */
function unitOf(card: Element | null): number {
  const tile = card ? parseFloat(getComputedStyle(card).getPropertyValue('--tile-u')) : NaN;
  if (tile > 0) return tile / 8;
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

/** how to show `n` vacuums in a card of w × h units: full panels when they all
    fit, else rows under each other, else as many columns as it takes */
function layoutFor(n: number, w: number, h: number, head: boolean): Layout {
  const room = h - PAD - (head ? HEAD_H : 0);
  const inner = w - PAD;
  const wide = Math.max(1, Math.min(n, Math.floor(inner / FULL_W)));
  const widthOf = (cols: number, narrow: number) =>
    !w || inner / cols > narrow ? 'wide' : inner / cols > 12 ? 'narrow' : 'slim';
  const tall = room / Math.ceil(n / wide);
  if (!h || tall >= FULL_H)
    return {
      panel: 'full',
      cols: wide,
      width: widthOf(wide, 17),
      tight: false,
      week: !w || inner / wide >= WEEK_W ? 'side' : tall >= WEEK_H ? 'below' : 'none',
    };
  let cols = 1;
  while (cols < n && room / Math.ceil(n / cols) < ROW_H && inner / (cols + 1) >= COL_W) cols++;
  return {
    panel: 'row',
    cols,
    width: widthOf(cols, 19),
    tight: room / Math.ceil(n / cols) < TIGHT_H,
    week: 'none',
  };
}

export default function Vacuums({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as VacuumsOptions;
  const tile = useTile();
  const all = useEntitiesByDomain('vacuum').value;

  const picked = Array.isArray(o.entityIds) ? o.entityIds.filter((x) => typeof x === 'string') : [];
  const ids = picked.length ? picked : all.map((e) => e.entity_id);
  const many = ids.length > 1;
  const title = o.title?.trim() || 'Robot vacuums';
  const { ref, size } = useElementSize<HTMLDivElement>();
  const card = useRef<HTMLDivElement | null>(null);
  const setCard = useCallback((node: HTMLDivElement | null) => {
    card.current = node;
    (ref as (n: HTMLDivElement | null) => void)(node);
  }, []);
  const unit = unitOf(card.current);
  const low = size.height > 0 && size.height / unit <= LOW_H;
  const head = (many && !low) || !!o.title?.trim();
  const layout = layoutFor(ids.length, size.width / unit, size.height / unit, head);
  // one vacuum: the card is coloured like its device card (State colours)
  const single = ids.length === 1 ? useEntity(ids[0]).value : undefined;
  const tone = single ? stateTone(single) : null;

  return (
    <div
      ref={setCard}
      class={`${el.card} ${styles.card}`}
      data-tile={tile ?? undefined}
      data-tone={tone ?? undefined}
      style={tone ? { '--tone': `var(--tone-${tone})` } : undefined}
    >
      {head && (
        <div class={el.graphHead}>
          <span class={el.titleRow}>
            <MdiIcon names={['mdi:robot-vacuum']} class={el.titleIcon} />
            <span class={`${el.name} card-title`} data-fit-ignore>
              {title}
            </span>
          </span>
        </div>
      )}
      {ids.length === 0 ? (
        <p class={styles.note}>No robot vacuums in Home Assistant yet.</p>
      ) : (
        <div
          class={styles.grid}
          data-panel={layout.panel}
          data-width={layout.width}
          data-week={layout.week}
          data-tight={layout.tight ? '' : undefined}
          style={{ gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))` }}
        >
          {ids.map((id) => (
            <Panel
              key={id}
              id={id}
              editing={editing}
              showName={many || !o.title?.trim()}
              nameIsTitle={!many}
              showButtons={o.showButtons !== false}
              showWeek={o.showWeek !== false && layout.week !== 'none'}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Panel({
  id,
  editing,
  showName,
  nameIsTitle,
  showButtons,
  showWeek,
}: {
  id: string;
  editing: boolean;
  showName: boolean;
  /** one vacuum: its name is the card's title (hidden with titles, title colour) */
  nameIsTitle: boolean;
  showButtons: boolean;
  showWeek: boolean;
}) {
  const view = useVacuum(id);
  const history = useCleanHistory(view.entity);
  const [line, more] = useStatusLine(view, history);
  const [open, setOpen] = useState(false);
  const nameClass = `${styles.name}${nameIsTitle ? ' card-title' : ''}`;

  if (!view.entity) {
    return (
      <div class={styles.panel} data-doing="offline">
        <span class={nameClass}>{id}</span>
        <p class={styles.note}>Not found in Home Assistant.</p>
      </div>
    );
  }

  const name = displayName(view.entity, id);
  return (
    <>
      <div class={styles.panel} data-doing={view.doing}>
        {/* the whole panel opens the popup; the buttons sit above this one */}
        <button
          type="button"
          class={styles.open}
          disabled={editing}
          onClick={() => setOpen(true)}
          aria-label={`${name}: ${DOING_LABEL[view.doing]}${line ? `, ${line}${more}` : ''}`}
        />
        <span class={styles.top}>
          {showName && <span class={nameClass}>{name}</span>}
          <DoingChip doing={view.doing} />
        </span>
        <span class={styles.main}>
          <BatteryRing battery={view.battery} doing={view.doing} charging={view.charging} />
          <span class={styles.side}>
            {line && (
              <span class={styles.line} data-problem={view.problem ? '' : undefined}>
                {line}
                {more && <span class={styles.more}>{more}</span>}
              </span>
            )}
            <NeedChips needs={view.needs} />
          </span>
          {showWeek && view.doing !== 'offline' && history.cleans.length > 0 && (
            <WeekBars days={history.days} />
          )}
        </span>
        {showButtons && (
          <CommandButtons entity={view.entity} doing={view.doing} disabled={editing} />
        )}
      </div>
      {open && <VacuumPopup entityId={id} onClose={() => setOpen(false)} />}
    </>
  );
}
