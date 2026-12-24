import { Glyph } from '../components/Glyph';
import type { ComponentChildren, JSX } from 'preact';
import { GEAR_ICON } from '../lib/icons';
import { useRef } from 'preact/hooks';
import { parseCustom, tileShort } from './tiles';
import { useTextFit, type FitRange } from './useTextFit';
import type { TileSize } from './types';
import styles from './grid.module.css';

/** mdi:resize */
const SIZE_ICON =
  'M10.59,12L14.59,8H11V6H18V13H16V9.41L12,13.41V16H20V4H8V12H10.59M22,2V18H12V22H2V12H6V2H22M10,14H4V20H10V14Z';


const X_ICON =
  'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';

// "open elsewhere" — move this card to another page/collection
const MOVE_ICON =
  'M19 13v6H5V5h6V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z';

// pencil-in-a-box — edit the cards *inside* this collection (on its own page)
const EDIT_INSIDE_ICON =
  'M3 5a2 2 0 0 1 2-2h6v2H5v14h14v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5zm12.7-2.3a1 1 0 0 1 1.4 0l2.2 2.2a1 1 0 0 1 0 1.4l-7.1 7.1H9.4v-2.8l7.1-7.1z';

/**
 * One absolutely-positioned grid element. In edit mode a transparent overlay
 * captures pointer drags (so card-internal buttons are inert), an SE handle
 * resizes, and a ✕ badge deletes. Pointer capture keeps move/up events
 * flowing to the pressed element even outside its bounds.
 */
export function GridItem({
  style,
  editing,
  hideTitle,
  dragged,
  onStart,
  onMove,
  onEnd,
  onDelete,
  onOptions,
  onRelocate,
  onSize,
  onEditInside,
  tile,
  cols,
  tileId,
  fit,
  dropTarget,
  children,
}: {
  style: JSX.CSSProperties;
  editing: boolean;
  /** hides elements marked .card-title inside this item */
  hideTitle?: boolean;
  dragged: boolean;
  onStart: (mode: 'move' | 'resize', clientX: number, clientY: number) => void;
  onMove: (clientX: number, clientY: number) => void;
  onEnd: () => void;
  onDelete: () => void;
  /** present when the element type has a per-instance options editor */
  onOptions?: () => void;
  /** opens the "move this card to another page/collection" picker */
  onRelocate?: () => void;
  /** Tiles layout: open the size picker (touch screens can't always drag) */
  onSize?: () => void;
  /** collections only: open the collection's own page, in edit mode, so the
      cards *inside* it can be edited (the gear edits the container itself) */
  onEditInside?: () => void;
  /** Tiles layout: the tile size (sets data-tile, which re-binds the type
      tokens) and the element id (for drop hit-testing while reordering) */
  tile?: string;
  /** the Tiles page's current column count (the size badge shows real spans) */
  cols?: number;
  tileId?: string;
  /** Tiles layout: text-fit range for the tile's type ramp (useTextFit) */
  fit?: FitRange | null;
  /** Tiles layout: highlighted as the drop spot while another tile is dragged */
  dropTarget?: boolean;
  children: ComponentChildren;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  useTextFit(contentRef, tile ? (fit ?? null) : null);
  const press =
    (mode: 'move' | 'resize') => (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      onStart(mode, e.clientX, e.clientY);
    };
  const move = (e: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    if (dragged) onMove(e.clientX, e.clientY);
  };
  const end = () => {
    if (dragged) onEnd();
  };

  const cls = [
    styles.item,
    tile ? styles.tileItem : '',
    editing ? styles.itemEditing : '',
    dragged ? styles.itemDragging : '',
    dropTarget ? styles.dropTarget : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      class={cls}
      style={style}
      data-tile={tileShape(tile, cols)}
      data-span={tile && parseCustom(tile) ? tile : undefined}
      data-tile-id={tileId}
    >
      <div
        ref={contentRef}
        class={`${styles.itemContent}${hideTitle ? ' hide-card-title' : ''}`}
      >
        {children}
      </div>
      {editing && (
        <>
          <div
            class={styles.moveOverlay}
            onPointerDown={press('move')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
          <div
            class={styles.resizeHandle}
            onPointerDown={press('resize')}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            aria-hidden="true"
          />
          <button
            class={styles.deleteBadge}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onDelete}
            aria-label="Remove element"
          >
            <svg viewBox="0 0 24 24">
              <Glyph name="x" d={X_ICON} />
            </svg>
          </button>
          {onSize && tile && (
            <button
              class={styles.sizeBadge}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onSize}
              aria-label="Change tile size"
              title="Change tile size"
            >
              <svg viewBox="0 0 24 24">
                <path d={SIZE_ICON} fill="currentColor" />
              </svg>
              <span>{tileShort(tile as TileSize, cols)}</span>
            </button>
          )}
          {onRelocate && (
            <button
              class={styles.moveBadge}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onRelocate}
              aria-label="Move to another page or collection"
            >
              <svg viewBox="0 0 24 24">
                <path d={MOVE_ICON} fill="currentColor" />
              </svg>
            </button>
          )}
          {onOptions && (
            <button
              class={styles.optionsBadge}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onOptions}
              aria-label="Element settings"
            >
              <svg viewBox="0 0 24 24">
                <Glyph name="gear" d={GEAR_ICON} />
              </svg>
            </button>
          )}
          {onEditInside && (
            <button
              class={styles.editInsideBadge}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onEditInside}
              aria-label="Edit the cards inside this collection"
              title="Edit the cards inside this collection"
            >
              <svg viewBox="0 0 24 24">
                <path d={EDIT_INSIDE_ICON} fill="currentColor" />
              </svg>
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** A custom "3x2" footprint takes the type step (--tk) of the named size of
    the same shape, so its text matches the tiles around it. */
function tileShape(tile: string | undefined, cols?: number): string | undefined {
  const cr = tile ? parseCustom(tile, cols) : null;
  if (!cr) return tile;
  const [c, r] = cr;
  return r >= 2 && c >= 2 ? 'l' : c >= 2 ? 'm' : 's';
}
