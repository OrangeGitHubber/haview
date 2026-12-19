import { useEffect, useRef, useState } from 'preact/hooks';
import {
  settings,
  moveResizeElement,
  moveElementToPage,
  removeElement,
  renamePage,
  setPageBackground,
  setPageBackgroundGlass,
  setPageFitHeight,
  setPageHidden,
  setPageIcon,
  setPageShowTitles,
  setPageTiles,
  setElementTile,
  setElementTiles,
  moveElementBefore,
} from '../lib/settings';
import { elementDefs } from './elements';
import { AsyncView } from '../components/AsyncView';
import { EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { IconPickerModal } from '../views/settings/IconPickerModal';
import { iconPath } from '../lib/icons';
import { GridItem } from './GridItem';
import { AddElementModal } from './AddElementModal';
import { editOnArrive, openPageForEditing, pageEditing } from './editMode';
import { UnlockedChip } from '../components/PinLock';
import { withPin } from '../lib/pin';
import { useMediaQuery } from '../lib/useMediaQuery';
import { GRID_COLS, type GridElement, type GridRect, type TileSize, type NamedTile } from './types';
import { collides, stackOrder } from './layout';
import {
  TILE_GAP,
  TILE_LABEL,
  TILE_SPAN,
  nearestTile,
  spanOf,
  packedLayout,
  thinRowPx,
  layoutTile,
  tileFromFree,
  packedGeometry,
  tileGeometry,
  tileOf,
  tileSizesOf,
  freeSizeOf,
  fitRangeOf,
  minSpanOf,
  parseCustom,
  parseSpec,
  pctOfCols,
  hasPctHeight,
  setPctPerRow,
  colsOfPct,
  rowsOfPct,
  PCT_H_STEP,
  customTile,
  MAX_CUSTOM_ROWS,
} from './tiles';
import { TileContext, TileFitContext, type TileFit } from './tileContext';
import opt from '../components/options.module.css';
import styles from './grid.module.css';

// must match --grid-row / --grid-gap in theme.css
const ROW = 28;
const GAP = 12;

const PENCIL =
  'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34a.9959.9959 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z';

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  /** pointer position at drag start (client px) */
  originX: number;
  originY: number;
  /** current deltas from origin (client px) */
  dx: number;
  dy: number;
  start: GridRect;
}

interface TileDrag {
  id: string;
  mode: 'move' | 'resize';
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  /** move: drop before this element id (null = at the end, undefined = no target yet) */
  before?: string | null;
  /** resize: the tile size the handle currently points at */
  size?: TileSize;
}

/** Tile unit in px: 8rem, so it follows Display scale and the root font size. */
function tileUnitPx(): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return rem * 8;
}

/** padding, borders and margins between an element's bottom and the page's */
function spaceBelow(el: HTMLElement): number {
  let sum = 0;
  for (let n: HTMLElement | null = el; n && n !== document.documentElement; n = n.parentElement) {
    const cs = getComputedStyle(n);
    // (a negative margin is the grid's own: 1 % rows hiding the last tile's gap)
    sum += Math.max(0, parseFloat(cs.marginBottom) || 0);
    if (n !== el) sum += (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  }
  return sum;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function UnknownCard({ type }: { type: string }) {
  return <div class={styles.unknown}>“{type}” is not supported in this version</div>;
}

export default function GridPage({
  pageId,
  readOnly,
}: {
  pageId: string;
  /** view-only, no edit FAB — used when embedding a page inside a Popup
      element's modal, where a second fixed-position pencil FAB would
      visually overlap the outer page's own (both are position:fixed, so
      neither is actually scoped to the modal) */
  readOnly?: boolean;
}) {
  const page = settings.value.pages.find((p) => p.id === pageId);
  const narrow = useMediaQuery('(max-width: 699px)');
  const [editing, setEditing] = useState(false);
  // arriving via "edit the cards inside this collection" lands here already in
  // edit mode, so it's one tap rather than navigate-then-find-the-pencil.
  // Read as .value (not .peek) so this component re-renders when the request
  // arrives — the request is set just before navigating, and whether this
  // GridPage remounts or is reused across the route change isn't guaranteed.
  const wantEdit = editOnArrive.value === pageId && !readOnly;
  const [adding, setAdding] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);
  const [iconOpen, setIconOpen] = useState(false);
  const [bgMode, setBgMode] = useState<'none' | 'aurora' | 'image'>(() => {
    const b = settings.peek().pages.find((p) => p.id === pageId)?.background;
    return b === 'aurora' ? 'aurora' : b ? 'image' : 'none';
  });
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [sizeFor, setSizeFor] = useState<string | null>(null);

  useEffect(() => {
    if (!wantEdit) return;
    setEditing(true);
    editOnArrive.value = null;
  }, [wantEdit]);
  // the unlocked pill moves into the edit bar while a page is being edited
  useEffect(() => {
    if (!editing) return;
    pageEditing.value = true;
    return () => {
      pageEditing.value = false;
    };
  }, [editing]);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [tdrag, setTdrag] = useState<TileDrag | null>(null);
  const tiles = page?.layout === 'tiles';
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [availH, setAvailH] = useState(0);
  // the Tiles page's column count as last laid out (the size dialog's Custom
  // width goes up to it; it is picked per screen and per page, see packedGeometry)
  const colsRef = useRef(0);
  // Tiles page: sizes to re-save when edit mode opens (see convertTile)
  const pendingConvert = useRef<Record<string, TileSize> | null>(null);
  // resize drag on a Fit height page: the tile's height when the drag began
  const dragStartH = useRef(0);
  // Tiles page: recent column-count changes, to stop a layout that flips
  const flips = useRef<{ key: string; cols: number; times: number[]; held: number }>({
    key: '',
    cols: 0,
    times: [],
    held: 0,
  });
  // Tiles page: heights tiles asked for (TileFitContext), by element id
  const [fitPx, setFitPx] = useState<Record<string, { px: number; thin: boolean }>>({});
  const fitSetters = useRef(new Map<string, TileFit>());
  const fitSetterFor = (id: string) => {
    let f = fitSetters.current.get(id);
    if (!f) {
      f = (px, floor) =>
        setFitPx((m) => {
          const v = px === null ? undefined : Math.ceil(px);
          const thin = floor === 'thin';
          if (m[id]?.px === v && (v === undefined || m[id]?.thin === thin)) return m;
          const next = { ...m };
          if (v === undefined) delete next[id];
          else next[id] = { px: v, thin };
          return next;
        });
      fitSetters.current.set(id, f);
    }
    return f;
  };

  useEffect(() => {
    if (narrow && !tiles) return;
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // as wide as it would be without the page's scrollbar: a scrollbar that
      // comes and goes must not change the layout (it re-packed the tiles,
      // which made the page fit, which took the scrollbar away, and so on)
      const sb = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
      setWidth(r.width + sb);
      // space from the grid's top to the bottom of the viewport (for fit
      // mode), less what the page keeps below the grid (padding, room for
      // the dock): measured, as it is in rem and grows with the text scale
      // In edit mode the toolbar and hint sit above the grid: measure from
      // where the grid starts outside edit mode (the page's top), so editing
      // lays out exactly what the page shows (the page scrolls a bit instead)
      const top = editing && el.parentElement ? el.parentElement.getBoundingClientRect().top : r.top;
      setAvailH(Math.max(window.innerHeight - (top + window.scrollY) - spaceBelow(el), 120));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [narrow, editing, tiles]);

  useEffect(() => {
    if (!editing || !tiles) return;
    const t = pendingConvert.current;
    if (t && Object.keys(t).length) setElementTiles(pageId, t);
    // once per opening of edit mode, after the first layout (width, height known)
  }, [editing, tiles, width > 0 && availH > 0]);

  if (!page) return null;
  const elements = page.elements;

  /** Per-element card opacity, frost and title options (shared by every layout). */
  const chrome = (el: GridElement) => {
    let style: Record<string, string> = {};
    const elAlpha = el.options?.opacity;
    const effAlpha =
      typeof elAlpha === 'number' && Number.isFinite(elAlpha)
        ? Math.min(Math.max(elAlpha, 0), 100)
        : settings.value.cardOpacity;
    if (typeof elAlpha === 'number' && Number.isFinite(elAlpha)) {
      style['--card-alpha'] = `${effAlpha}%`;
    }
    if (effAlpha === 0) style = { ...style, '--shadow-card': 'none', '--card-blur': 'none' };
    const showTitle =
      typeof el.options?.showTitle === 'boolean'
        ? el.options.showTitle
        : typeof page.showTitles === 'boolean'
          ? page.showTitles
          : settings.value.showTitles;
    const titleColor = el.options?.titleColor;
    if (typeof titleColor === 'string' && titleColor) style['--title-color'] = titleColor;
    return { style, showTitle };
  };

  const editInsideOf = (el: GridElement) => {
    // a collection's cards live on the collection's own page, so the gear
    // here can only ever edit the container
    if (el.type !== 'popup') return undefined;
    const targetId = el.options?.targetPageId;
    if (typeof targetId !== 'string' || targetId === pageId) return undefined;
    if (!settings.value.pages.some((p) => p.id === targetId)) return undefined;
    return () => openPageForEditing(targetId);
  };

  /** Free → Tiles: each element gets the tile size nearest to how big it is now. */
  const convertToTiles = () => {
    const { cols, cell } = tileGeometry(width, tileUnitPx());
    const sizes: Record<string, TileSize> = {};
    for (const el of elements) sizes[el.id] = tileFromFree(el, cols, cell);
    setPageTiles(
      pageId,
      true,
      sizes,
      stackOrder(elements).map((e) => e.id),
    );
  };

  const layoutBtn = (
    <button
      class={`${styles.addBtn}${tiles ? ` ${styles.addBtnOn}` : ''}`}
      onClick={() => (tiles ? setPageTiles(pageId, false) : convertToTiles())}
      title={
        tiles
          ? 'Back to the hand-placed layout (kept as it was)'
          : 'Fixed-size tiles that fill each row; your hand-placed layout is kept'
      }
    >
      {tiles ? 'Tiles ✓' : 'Convert to tiles'}
    </button>
  );

  /** What the size dialog's Custom row starts from: the tile as it is now,
      width as a share of the page, height in rows or (Fit height) a share of
      the screen, read off the screen for a named size. */
  const customNow = (el: GridElement, cur: TileSize): { w: number; h: number; hPct: boolean } => {
    const cols = colsRef.current || 12;
    const fitNow = !!page.fitHeight && !narrow && availH > 0;
    const sp = parseSpec(cur);
    const [sc, sr] = spanOf(cur, cols);
    const w = sp ? (sp.wPct ? sp.w : pctOfCols(Math.min(sp.w, cols), cols)) : pctOfCols(sc, cols);
    if (!fitNow) return { w, h: sp && !sp.hPct ? sp.h : sr, hPct: false };
    if (sp?.hPct) return { w, h: sp.h, hPct: true };
    const box = document.querySelector(`[data-tile-id="${el.id}"]`)?.getBoundingClientRect();
    const pct = box ? ((box.height + TILE_GAP) / (availH + TILE_GAP)) * 100 : 30;
    return { w, h: Math.max(PCT_H_STEP, Math.round(pct / PCT_H_STEP) * PCT_H_STEP), hPct: true };
  };

  const dialogs = (
    <>
      {adding && (
        <AddElementModal
          pageId={pageId}
          onClose={() => setAdding(false)}
          onPlaced={(id) => setOptionsFor(id)}
        />
      )}

      {bgOpen && (
        <Modal onClose={() => setBgOpen(false)} maxWidth={440}>
          <header class={opt.header}>
            <span>Page settings</span>
            <button class={opt.close} onClick={() => setBgOpen(false)} aria-label="Close">
              ✕
            </button>
          </header>
          <div class={opt.form}>
            <label class={opt.row}>
              Name
              <input
                type="text"
                value={page.title}
                onInput={(e) => renamePage(pageId, (e.target as HTMLInputElement).value)}
              />
            </label>
            <div class={opt.row}>
              Icon
              <button
                class={opt.segBtn}
                onClick={() => setIconOpen(true)}
                aria-label="Change the page icon"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', width: 'fit-content' }}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path d={iconPath(page.icon)} fill="currentColor" />
                </svg>
                Change…
              </button>
            </div>
            <label class={opt.row}>
              Card titles
              <select
                value={page.showTitles === undefined ? 'system' : page.showTitles ? 'show' : 'hide'}
                onChange={(e) => {
                  const v = (e.target as HTMLSelectElement).value;
                  setPageShowTitles(pageId, v === 'system' ? undefined : v === 'show');
                }}
              >
                <option value="system">As in Settings → Look</option>
                <option value="show">Show on this page</option>
                <option value="hide">Hide on this page</option>
              </select>
            </label>
            <label class={opt.checkItem}>
              <input
                type="checkbox"
                checked={!!page.hidden}
                onChange={(e) => setPageHidden(pageId, (e.target as HTMLInputElement).checked)}
              />
              <span class={opt.checkName} title="A Popup card or a link can still open it">
                Hidden from the navigation
              </span>
            </label>
            <label class={opt.row}>
              Background
              <select
                value={bgMode}
                onChange={(e) => {
                  const m = (e.target as HTMLSelectElement).value as 'none' | 'aurora' | 'image';
                  setBgMode(m);
                  if (m === 'none') setPageBackground(pageId, undefined);
                  else if (m === 'aurora') setPageBackground(pageId, 'aurora');
                  // image: clear any 'aurora' sentinel; the URL input sets the actual value
                  else if (page.background === 'aurora') setPageBackground(pageId, undefined);
                }}
              >
                <option value="none">None</option>
                <option value="aurora">Aurora — animated gradient</option>
                <option value="image">Image</option>
              </select>
            </label>

            {bgMode === 'aurora' && (
              <p class={opt.dim}>
                A slow, ambient gradient drawn from your accent colour. It pairs especially well with
                the <strong>Glass</strong> card style — the frosted cards finally have something rich
                to blur. The motion is gentle (and pauses when the system prefers reduced motion).
              </p>
            )}

            {bgMode === 'image' && (
              <>
                <label class={opt.row}>
                  Image URL
                  <input
                    type="text"
                    value={page.background && page.background !== 'aurora' ? page.background : ''}
                    placeholder="https://… or /local/wall.jpg (served by HA)"
                    onChange={(e) => {
                      // HA serves config/www at /local/ — auto-correct the common mistake
                      const v = (e.target as HTMLInputElement).value
                        .trim()
                        .replace(/^\/config\/www\//, '/local/');
                      setPageBackground(pageId, v || undefined);
                    }}
                  />
                </label>
                <p class={opt.dim}>
                  The image is shown frosted (blurred and dimmed) behind everything on this page.
                </p>
                <p class={opt.dim}>
                  <strong>Using an image stored in Home Assistant:</strong> copy the file into the
                  “www” folder inside your HA config directory (create the folder and restart HA if
                  it's new), then enter <code>/local/your-image.jpg</code> here — HA serves the www
                  folder under /local/. Typing /config/www/… is corrected automatically.
                </p>
                <p class={opt.dim}>
                  <strong>Using an image from the internet:</strong> paste the full https:// URL.
                </p>
                <label class={opt.row}>
                  Glassiness · {page.backgroundGlass ?? 50}%
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={page.backgroundGlass ?? 50}
                    onInput={(e) =>
                      setPageBackgroundGlass(pageId, Number((e.target as HTMLInputElement).value))
                    }
                  />
                </label>
              </>
            )}
            {/* changes save as they're made: Done only closes */}
            <div class={opt.footerRow}>
              <button class={opt.doneBtn} onClick={() => setBgOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}
      {iconOpen && (
        <IconPickerModal
          current={page.icon}
          onPick={(name) => setPageIcon(pageId, name)}
          onClose={() => setIconOpen(false)}
        />
      )}

      {sizeFor &&
        (() => {
          const el = elements.find((e) => e.id === sizeFor);
          if (!el) return null;
          const cur = tileOf(el);
          return (
            <Modal onClose={() => setSizeFor(null)} maxWidth={560} label="Tile size">
              <header class={opt.header}>
                <span>Tile size</span>
                <button class={opt.close} onClick={() => setSizeFor(null)} aria-label="Close">
                  ✕
                </button>
              </header>
              <div class={opt.form}>
                <div class={styles.sizeList}>
                  {tileSizesOf(el.type).map((t) => {
                    const [c, r] = TILE_SPAN[t as NamedTile];
                    const cc = c === 0 ? 4 : c;
                    return (
                      <button
                        key={t}
                        class={styles.sizeChoice}
                        aria-pressed={t === cur}
                        onClick={() => {
                          setElementTile(pageId, el.id, t);
                          setSizeFor(null);
                        }}
                      >
                        <span
                          class={`${styles.sizePic}${t === 'line' ? ` ${styles.sizePicThin}` : ''}`}
                          aria-hidden="true"
                        >
                          {Array.from({ length: 4 * Math.max(r, 1) }, (_, i) => (
                            <i key={i} data-on={i % 4 < cc ? '' : undefined} />
                          ))}
                        </span>
                        {TILE_LABEL[t as NamedTile]}
                      </button>
                    );
                  })}
                </div>
                {freeSizeOf(el.type) && (
                  <CustomSizeRow
                    min={minSpanOf(el.type)}
                    cols={colsRef.current || 12}
                    {...customNow(el, cur)}
                    custom={!!parseCustom(cur)}
                    onPick={(w, h, hPct) => {
                      setElementTile(pageId, el.id, customTile(w, h, hPct));
                      setSizeFor(null);
                    }}
                  />
                )}
              </div>
            </Modal>
          );
        })()}

      {moveFor && (
        <Modal onClose={() => setMoveFor(null)} maxWidth={380}>
          <header class={opt.header}>
            <span>Move card to…</span>
            <button class={opt.close} onClick={() => setMoveFor(null)} aria-label="Close">
              ✕
            </button>
          </header>
          <div class={opt.form}>
            <p class={opt.dim}>
              Moves this card to another page or collection, placing it in the first free spot
              there. Its size is kept.
            </p>
            <div class={styles.moveList}>
              {settings.value.pages
                // floor tabs and plugin pages hold no cards
                .filter((p) => p.id !== pageId && p.kind === 'grid')
                .map((p) => (
                  <button
                    key={p.id}
                    class={styles.moveTarget}
                    onClick={() => {
                      moveElementToPage(pageId, moveFor, p.id);
                      setMoveFor(null);
                    }}
                  >
                    {p.title}
                    {p.hidden ? ' · collection' : ''}
                  </button>
                ))}
            </div>
          </div>
        </Modal>
      )}

      {optionsFor &&
        (() => {
          const el = elements.find((e) => e.id === optionsFor);
          const loader = el ? elementDefs[el.type]?.optionsLoader : undefined;
          if (!el || !loader) return null;
          return (
            <AsyncView
              load={loader}
              props={{ pageId, element: el, onClose: () => setOptionsFor(null) }}
            />
          );
        })()}
    </>
  );

  /* ---------- Tiles layout: fixed sizes, flowing in order ---------- */

  if (tiles) {
    // "Fit height" on a tiles page: rows stretch so the tiles fill the screen
    // top to bottom (never smaller than a normal row; a taller page scrolls).
    // A page with one full tile (Energy) then fills the screen like the FW page.
    const fitTiles = !!page.fitHeight && !narrow && availH > 0;
    const shown = elements.filter((el) => {
      if (!narrow) return true;
      const raw = el.options?.hideOnMobile;
      return typeof raw === 'boolean' ? !raw : el.type !== 'clock';
    });
    const unit = tileUnitPx();
    // a share-of-the-screen height, where heights are rows (no Fit height):
    // how much of the screen one row is (first guess from the tile unit)
    if (availH > 0) setPctPerRow(((unit + TILE_GAP) / (availH + TILE_GAP)) * 100);
    // a share-of-the-screen height where heights are rows (no Fit height,
    // and every phone): never fewer rows than the type's smallest size, so a
    // calendar made for 2×2 and up doesn't become a one-row strip on a phone
    // (where 40 % of the little room under the header is less than a row)
    const laidOut = (el: GridElement, size: TileSize): TileSize => {
      const sp = fitTiles ? null : parseSpec(size);
      if (!sp?.hPct) return size;
      const mr = minSpanOf(el.type)[1];
      return rowsOfPct(sp.h) >= mr ? size : (`${sp.w}${sp.wPct ? '%' : ''}x${mr}` as TileSize);
    };
    const shownSizes = shown.map((el) =>
      laidOut(el, tdrag?.id === el.id && tdrag.size ? tdrag.size : tileOf(el)),
    );
    // Fit height with share-of-the-screen heights: the grid's rows are 1 % of
    // the screen (between header and dock) each, so "30 %" is 30 rows
    const fine = fitTiles && shownSizes.some(hasPctHeight);
    const pctPx = (availH + TILE_GAP) / 100;
    const fineRowsOf = (size: TileSize, c: number, cl: number, rowPx: number): number => {
      const sp = parseSpec(size);
      if (sp?.hPct) return sp.h;
      if (size === 'line') return Math.max(1, Math.round((thinRowPx(cl) + TILE_GAP) / pctPx));
      const r = spanOf(size, c)[1];
      return Math.max(1, Math.round((r * rowPx + r * TILE_GAP) / pctPx));
    };
    // the column count that packs these tiles best on this screen (cheap: a
    // handful of tiles tried at a handful of column counts)
    const geo = packedGeometry(
      shown.map((el) => laidOut(el, tileOf(el))),
      width,
      unit,
      fitTiles ? availH : 0,
      fine
        ? (sz, c, cl, i) => {
            const n = fineRowsOf(sz, c, cl, cl);
            // a tile that sizes itself to its content (calendar Fit to entries)
            // counts as its smallest, never as what it asks for: that depends
            // on its width, i.e. on this choice, and fed back into it
            if (fitPx[shown[i]?.id] === undefined) return n;
            return Math.min(n, Math.ceil(((sz === 'line' ? thinRowPx(cl) : cl) + TILE_GAP) / pctPx));
          }
        : undefined,
    );
    // guard: a column count that keeps flipping (4 changes within 3 s) is held
    // at the last one until the screen or the tiles change
    const flipKey = `${Math.round(width)}x${Math.round(availH)}|${shown.map((el) => tileOf(el)).join(',')}`;
    const fl = flips.current;
    if (fl.key !== flipKey) {
      flips.current = { key: flipKey, cols: geo.cols, times: [], held: 0 };
    } else if (fl.held) {
      if (geo.cols !== fl.held) {
        const c = fl.held;
        const cl = (width - TILE_GAP * (c - 1)) / c;
        geo.cols = c;
        geo.cell = cl;
        geo.type = Math.min(cl, unit * 1.15);
      }
    } else if (geo.cols !== fl.cols) {
      const now = performance.now();
      fl.times = [...fl.times.filter((t) => now - t < 3000), now];
      fl.cols = geo.cols;
      if (fl.times.length >= 4) fl.held = geo.cols;
    }
    const { cols, cell, type } = geo;
    colsRef.current = cols;
    const pitch = cell + TILE_GAP;
    // rows that hold only thin strips (the News ticker as one line) are short;
    // every other row is a cell (stretched with Fit height)
    const { thin, place } = packedLayout(shownSizes, cols);
    const rowSize = fitTiles ? `minmax(${cell}px, 1fr)` : `${cell}px`;
    const thinPx = thinRowPx(cell);
    const rowList = thin.map((t) => (t ? `${thinPx}px` : rowSize));
    // a tile alone in its rows that asked for less height (TileFitContext):
    // its first row gets that height (one row up to its normal size), the
    // rest of its rows 0 px; with Fit height the other rows share what's freed
    // the most a fitted tile may take: its normal height, which with Fit
    // height is the stretched row (what it would get without fitting)
    const thickRows = thin.filter((t) => !t).length;
    // the row height Fit height gives (also worked out without Fit height: a
    // switch to it converts heights with this, so nothing jumps)
    const stretchedFit =
      thickRows > 0 && availH > 0
        ? Math.max(
            cell,
            (availH - (thin.length - thickRows) * thinPx - (thin.length - 1) * TILE_GAP) /
              thickRows,
          )
        : cell;
    const stretched = fitTiles ? stretchedFit : cell;
    if (availH > 0) setPctPerRow(((stretched + TILE_GAP) / (availH + TILE_GAP)) * 100);
    let fitted = false;
    // Fit height in 1 % rows: rows per tile (others keep the height Fit
    // height gives them; a fitted tile only what it asked for)
    const fineRows: number[] = [];
    if (fine) {
      // tiles whose height is rows (named sizes, strips) stretch like Fit
      // height: the tallest row height at which everything still fits the
      // screen (found by halving; at least a normal cell, else it scrolls)
      const alone = packedLayout(shownSizes, cols, (sz) => fineRowsOf(sz, cols, cell, cell)).place.map(
        (p) => !!p?.alone,
      );
      // `cap`: the most a tile that sizes itself to its content may take
      const rowsAt = (rowPx: number, cap = Infinity) =>
        shown.map((el, i) => {
          let n = fineRowsOf(shownSizes[i], cols, cell, rowPx);
          const want = fitPx[el.id];
          if (want !== undefined && alone[i] && tdrag?.id !== el.id) {
            // as without shares: at least a cell (a thin strip's floor: a thin row)
            const floor = want.thin ? thinRowPx(cell) : cell;
            const px = Math.max(floor, Math.min(want.px, cap));
            n = Math.min(n, Math.max(1, Math.ceil((px + TILE_GAP) / pctPx)));
          }
          return n;
        });
      const total = (rowPx: number, cap = Infinity) => {
        const rs = rowsAt(rowPx, cap);
        return packedLayout(shownSizes, cols, (_sz, i) => rs[i]).thin.length;
      };
      let lo = cell;
      let cap = Infinity;
      if (total(cell) <= 100) {
        let hi = availH;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (total(mid) <= 100) lo = mid;
          else hi = mid;
        }
      } else {
        // too tall even with normal rows: a tile that sizes itself to its
        // content gives way first (the calendar shrinks its text, then shows
        // "+N more"), as it does without shares; only then does the page scroll
        let a = 0;
        let b = availH;
        for (let k = 0; k < 10; k++) {
          const mid = (a + b) / 2;
          if (total(cell, mid) <= 100) a = mid;
          else b = mid;
        }
        cap = a;
      }
      fineRows.push(...rowsAt(lo, cap));
    } else
    shown.forEach((el, i) => {
      const want = fitPx[el.id];
      const p = place[i];
      if (want === undefined || !p?.alone || tdrag?.id === el.id || thin[p.row]) return;
      const max = p.rows * stretched + (p.rows - 1) * TILE_GAP;
      // needs its full size anyway: stays a normal tile, so with Fit height it
      // also shares what other fitted tiles free up. On a phone, where the
      // page scrolls, it may also grow (a calendar's day list)
      if (want.px >= max && !narrow) return;
      const h = Math.max(want.thin ? thinPx : cell, want.px);
      rowList[p.row] = `${Math.round(h - (p.rows - 1) * TILE_GAP)}px`;
      for (let r = 1; r < p.rows; r++) rowList[p.row + r] = '0px';
      fitted = true;
    });
    const rowsCss = !fine && (thin.some(Boolean) || fitted) ? rowList.join(' ') : undefined;

    /** A custom size re-saved for this page as it is shown now: an old column
        count as a share of the width; on a Fit height page (`toFit`) rows as a
        share of the screen, without Fit height shares as rows. */
    const convertTile = (el: GridElement, toFit: boolean, measured: boolean): TileSize | null => {
      const sp = parseSpec(el.tile);
      if (!sp || !freeSizeOf(el.type)) return null;
      const w = sp.wPct ? sp.w : pctOfCols(Math.min(sp.w, cols), cols);
      const rowPx = toFit ? stretchedFit : cell;
      let h = sp.h;
      let hPct = sp.hPct;
      if (toFit && !sp.hPct) {
        // the height it shows now (Fit height already on); a tile shrunk to
        // its content (TileFitContext) or not on screen: its rows at the
        // height the page's stretched rows have
        let px = sp.h * rowPx + (sp.h - 1) * TILE_GAP;
        const box = measured ? document.querySelector(`[data-tile-id="${el.id}"]`) : null;
        if (box && fitPx[el.id] === undefined) px = box.getBoundingClientRect().height;
        else if (measured && wrapRef.current) {
          const rows = getComputedStyle(wrapRef.current).gridTemplateRows.split(' ').map(parseFloat);
          const flex = Math.max(...rows.filter(Number.isFinite), 0);
          if (flex > 0) px = sp.h * flex + (sp.h - 1) * TILE_GAP;
        }
        h = Math.max(1, Math.round(((px + TILE_GAP) / (availH + TILE_GAP)) * 100));
        hPct = true;
      } else if (!toFit && sp.hPct) {
        h = Math.round(((sp.h / 100) * (availH + TILE_GAP)) / (rowPx + TILE_GAP));
        hPct = false;
      }
      const next = customTile(w, h, hPct);
      return next === el.tile ? null : next;
    };
    const conversions = (toFit: boolean, measured = false): Record<string, TileSize> => {
      const out: Record<string, TileSize> = {};
      if (availH <= 0 || narrow) return out;
      for (const el of elements) {
        const t = convertTile(el, toFit, measured);
        if (t) out[el.id] = t;
      }
      return out;
    };
    // entering edit mode re-saves sizes from before shares existed (done once,
    // by the effect below, on the screen being edited)
    pendingConvert.current = editing ? conversions(fitTiles, true) : null;

    const dropAt = (cx: number, cy: number, dragId: string): string | null | undefined => {
      const hits = document.elementsFromPoint(cx, cy);
      for (const h of hits) {
        const t = (h as HTMLElement).closest?.('[data-tile-id]') as HTMLElement | null;
        const id = t?.dataset.tileId;
        if (!t || !id || id === dragId) continue;
        const r = t.getBoundingClientRect();
        if (cx < r.left + r.width / 2) return id;
        const i = elements.findIndex((e) => e.id === id);
        return elements[i + 1]?.id === dragId ? (elements[i + 2]?.id ?? null) : (elements[i + 1]?.id ?? null);
      }
      return undefined;
    };

    const endTileDrag = () => {
      const d = tdrag;
      setTdrag(null);
      if (!d) return;
      const isTap = d.mode === 'move' && Math.abs(d.dx) < 14 && Math.abs(d.dy) < 14;
      if (isTap) {
        const el = elements.find((e) => e.id === d.id);
        if (el && elementDefs[el.type]?.optionsLoader) setOptionsFor(el.id);
        return;
      }
      if (d.mode === 'move' && d.before !== undefined) moveElementBefore(pageId, d.id, d.before);
      if (d.mode === 'resize' && d.size) setElementTile(pageId, d.id, d.size);
    };

    return (
      <div class={styles.pageWrap}>
        {editing && (
          // the bar floats over the header, so the tiles keep the exact place
          // and size they have outside edit mode (in the flow it pushed them
          // down, and the page grew a scrollbar and narrowed); a phone keeps
          // it in the flow, as floating it would cover the top tiles
          <div class={narrow ? undefined : styles.toolbarFloat}>
            <div class={styles.toolbar}>
            <button class={styles.addBtn} onClick={() => setAdding(true)}>
              ＋ Add
            </button>
            <button class={styles.addBtn} onClick={() => setBgOpen(true)}>
              Page…
            </button>
            <button
              class={`${styles.addBtn}${page.fitHeight ? ` ${styles.addBtnOn}` : ''}`}
              onClick={() => setPageFitHeight(pageId, !page.fitHeight, conversions(!page.fitHeight))}
              title="Stretch the tiles to fill the screen height on any display. Custom tile heights become shares of the screen (and back to rows when it's off)."
            >
              Fit height {page.fitHeight ? '✓' : ''}
            </button>
            {layoutBtn}
            <span
              class={styles.colsNote}
              title="Columns this page uses on this screen. haview picks the count that packs the tiles best (and, with Fit height, fits the screen), so it can change when a tile is resized, and differs between screens."
            >
              {cols} columns
            </span>
            <input
              class={styles.toolbarTitle}
              type="text"
              value={page.title}
              aria-label="Page name"
              onInput={(e) => renamePage(pageId, (e.target as HTMLInputElement).value)}
            />
            <UnlockedChip class={styles.unlockChip} />
            <button
              class={styles.doneBtn}
              onClick={() => {
                setEditing(false);
                setTdrag(null);
              }}
            >
              Done
            </button>
          </div>
          <p class={styles.tileHint}>
            Drag a tile to move it. To resize, drag its corner or tap the size button (bottom left). Tap ⚙ for its settings.
          </p>
          </div>
        )}

        <div
          ref={wrapRef}
          class={`${styles.tiles}${editing ? ` ${styles.tilesEditing}` : ''}`}
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridAutoRows: fine ? `${pctPx}px` : rowSize,
            ...(rowsCss ? { gridTemplateRows: rowsCss } : {}),
            ...(fitTiles && !fine ? { minHeight: `${availH}px` } : {}),
            // the last tile's bottom margin isn't part of the page
            ...(fine ? { marginBottom: `${-TILE_GAP}px` } : {}),
            // 1 % rows: no row gap, each tile keeps it as a bottom margin
            gap: fine ? `0 ${TILE_GAP}px` : `${TILE_GAP}px`,
            '--tile-u': `${type}px`,
            '--tile-cell': `${cell}px`,
          }}
        >
          {width > 0 &&
            shown.map((el, i) => {
              const def = elementDefs[el.type];
              const isDragged = tdrag?.id === el.id;
              const size = isDragged && tdrag?.size ? tdrag.size : tileOf(el);
              const laid = shownSizes[i];
              const [c, r] = spanOf(laid, cols);
              const { style: cs, showTitle } = chrome(el);
              const style: Record<string, string> = {
                ...cs,
                gridColumn: `span ${c}`,
                gridRow: `span ${fine ? fineRows[i] : r}`,
                ...(fine ? { marginBottom: `${TILE_GAP}px` } : {}),
              };
              if (isDragged && tdrag?.mode === 'move') {
                style.transform = `translate(${tdrag.dx}px, ${tdrag.dy}px)`;
              }
              return (
                <GridItem
                  key={el.id}
                  style={style}
                  tile={size}
                  cols={cols}
                  tileId={el.id}
                  fit={fitRangeOf(el.type)}
                  editing={editing}
                  hideTitle={!showTitle}
                  dragged={isDragged}
                  dropTarget={!!tdrag && tdrag.mode === 'move' && tdrag.before === el.id}
                  onStart={(mode, cx, cy) => {
                    const box = document.querySelector(`[data-tile-id="${el.id}"]`);
                    dragStartH.current = box ? box.getBoundingClientRect().height : 0;
                    setTdrag({ id: el.id, mode, originX: cx, originY: cy, dx: 0, dy: 0 });
                  }}
                  onMove={(cx, cy) =>
                    setTdrag((d) => {
                      if (!d) return d;
                      const dx = cx - d.originX;
                      const dy = cy - d.originY;
                      if (d.mode === 'move') return { ...d, dx, dy, before: dropAt(cx, cy, d.id) };
                      const [c0, r0] = spanOf(laidOut(el, tileOf(el)), cols);
                      const wantC = Math.max(1, c0 + Math.round(dx / pitch));
                      const wantR = Math.max(1, r0 + Math.round(dy / pitch));
                      // Fit height: a free-size tile's height as a share of the screen
                      const hPct =
                        fitTiles && freeSizeOf(el.type) && dragStartH.current > 0
                          ? ((dragStartH.current + dy + TILE_GAP) / (availH + TILE_GAP)) * 100
                          : undefined;
                      let size = nearestTile(el.type, wantC, wantR, cols, hPct);
                      // same number of columns as before: keep the share it had
                      // (re-saving it from the columns would drift, e.g. 46 → 43 %)
                      const was = parseSpec(tileOf(el));
                      const now = parseSpec(size);
                      if (was?.wPct && now && colsOfPct(was.w, cols) === colsOfPct(now.w, cols)) {
                        size = customTile(was.w, now.h, now.hPct);
                      }
                      return { ...d, dx, dy, size };
                    })
                  }
                  onEnd={endTileDrag}
                  onDelete={() => removeElement(pageId, el.id)}
                  onOptions={def?.optionsLoader ? () => setOptionsFor(el.id) : undefined}
                  onRelocate={
                    settings.value.pages.length > 1 ? () => setMoveFor(el.id) : undefined
                  }
                  onSize={tileSizesOf(el.type).length > 1 ? () => setSizeFor(el.id) : undefined}
                  onEditInside={editInsideOf(el)}
                >
                  <TileContext.Provider value={layoutTile(laid, cols)}>
                    <TileFitContext.Provider
                      value={place[shown.indexOf(el)]?.alone ? fitSetterFor(el.id) : null}
                    >
                      {def ? (
                        <AsyncView load={def.load} props={{ pageId, element: el, editing }} />
                      ) : (
                        <UnknownCard type={el.type} />
                      )}
                    </TileFitContext.Provider>
                  </TileContext.Provider>
                </GridItem>
              );
            })}
          {editing && tdrag?.mode === 'move' && tdrag.before === null && (
            <div class={styles.tileEndDrop} style={{ gridColumn: 'span 1' }} />
          )}
          {elements.length === 0 && !editing && (
            <div class={styles.emptyHint} style={{ gridColumn: '1 / -1' }}>
              <EmptyState message="This page is empty — tap ✎ to add tiles." />
            </div>
          )}
        </div>

        {!editing && !readOnly && (
          <button
            class={styles.fab}
            onClick={() => withPin(`Editing page ${page.title} needs the PIN.`, () => setEditing(true))}
            aria-label="Edit layout"
          >
            <svg viewBox="0 0 24 24">
              <path d={PENCIL} fill="currentColor" />
            </svg>
          </button>
        )}
        {dialogs}
      </div>
    );
  }

  /* ---------- narrow screens: single column by (y, x), no editing ---------- */

  if (narrow) {
    return (
      <div class={styles.stack}>
        {elements.length === 0 && (
          <EmptyState message="This page is empty. Use a wider screen to edit its layout." />
        )}
        {stackOrder(elements)
          .filter((el) => {
            // per-element hide-on-phones; the clock is hidden by default
            const raw = el.options?.hideOnMobile;
            return typeof raw === 'boolean' ? !raw : el.type !== 'clock';
          })
          .map((el) => {
          const def = elementDefs[el.type];
          const stackStyle: Record<string, string> = {
            minHeight: `min(${el.h * (ROW + GAP) - GAP}px, 60vh)`,
          };
          const elAlpha = el.options?.opacity;
          const effAlpha =
            typeof elAlpha === 'number' && Number.isFinite(elAlpha)
              ? Math.min(Math.max(elAlpha, 0), 100)
              : settings.value.cardOpacity;
          if (typeof elAlpha === 'number' && Number.isFinite(elAlpha)) {
            stackStyle['--card-alpha'] = `${effAlpha}%`;
          }
          if (effAlpha === 0) {
            stackStyle['--shadow-card'] = 'none';
            stackStyle['--card-blur'] = 'none'; // no frost on a frameless card
          }
          const stackTitle =
            typeof el.options?.showTitle === 'boolean'
              ? el.options.showTitle
              : typeof page.showTitles === 'boolean'
                ? page.showTitles
                : settings.value.showTitles;
          const stackTitleColor = el.options?.titleColor;
          if (typeof stackTitleColor === 'string' && stackTitleColor) {
            stackStyle['--title-color'] = stackTitleColor;
          }
          return (
            <section
              key={el.id}
              class={`${styles.stackItem}${stackTitle ? '' : ' hide-card-title'}`}
              style={stackStyle}
            >
              {def ? (
                <AsyncView load={def.load} props={{ pageId, element: el, editing: false }} />
              ) : (
                <UnknownCard type={el.type} />
              )}
            </section>
          );
        })}
      </div>
    );
  }

  /* ---------- wide screens: positioned grid ---------- */

  const cellW = width > 0 ? (width - GAP * (GRID_COLS - 1)) / GRID_COLS : 0;

  const contentRows = elements.reduce((m, e) => Math.max(m, e.y + e.h), 0);

  // "Fit to screen height": scale the row height so the layout fills the
  // viewport top-to-bottom on any display. This now applies while EDITING too
  // — it used to fall back to fixed 28px rows in edit mode, which collapsed a
  // wall-display page into the top corner and made it painful to edit. Now you
  // edit at the same scale you view.
  const fit = !!page.fitHeight;

  // Rows the layout is scaled around. Excludes the live drag extent so rowH
  // (hence every widget's on-screen size) stays STABLE while dragging instead
  // of rescaling under the cursor. The +3 edit headroom is only added for
  // non-fit pages (which scroll anyway); a fit page fills the viewport exactly
  // and rescales to keep everything in view as content is added.
  const baseRows = Math.max(contentRows, editing && !fit ? contentRows + 3 : 0, 3);
  const rowH =
    fit && availH > 0 ? Math.max((availH - GAP * (baseRows - 1)) / baseRows, 10) : ROW;

  const snapOf = (d: DragState): GridRect => {
    const type = elements.find((e) => e.id === d.id)?.type ?? '';
    const min = elementDefs[type]?.minSize ?? { w: 1, h: 1 };
    const dc = cellW > 0 ? Math.round(d.dx / (cellW + GAP)) : 0;
    // divide by the ACTUAL row pitch so a drag tracks the pointer at whatever
    // scale fit has chosen (rowH === ROW when fit is off, so non-fit pages are
    // unchanged)
    const dr = Math.round(d.dy / (rowH + GAP));
    if (d.mode === 'move') {
      return {
        w: d.start.w,
        h: d.start.h,
        x: clamp(d.start.x + dc, 0, GRID_COLS - d.start.w),
        y: Math.max(0, d.start.y + dr),
      };
    }
    return {
      x: d.start.x,
      y: d.start.y,
      w: clamp(d.start.w + dc, min.w, GRID_COLS - d.start.x),
      h: Math.max(min.h, d.start.h + dr),
    };
  };

  const dragSnap = drag ? snapOf(drag) : null;
  const dragValid = drag !== null && dragSnap !== null && !collides(dragSnap, elements, drag.id);

  // container may still grow past the fitted area if a widget is dragged below
  // it (the page scrolls while editing); rowH above stays fixed regardless
  const rows = Math.max(baseRows, dragSnap ? dragSnap.y + dragSnap.h : 0);

  const pxRect = (r: GridRect) => ({
    left: `${r.x * (cellW + GAP)}px`,
    top: `${r.y * (rowH + GAP)}px`,
    width: `${r.w * cellW + (r.w - 1) * GAP}px`,
    height: `${r.h * rowH + (r.h - 1) * GAP}px`,
  });

  const finishDrag = () => {
    if (drag) {
      // a press that barely moved is a tap → open the element's options.
      // 14px slop so finger taps on a touchscreen still count (a mouse click
      // is ~0px; a finger tap jitters several px).
      const isTap = drag.mode === 'move' && Math.abs(drag.dx) < 14 && Math.abs(drag.dy) < 14;
      if (isTap) {
        const el = elements.find((e) => e.id === drag.id);
        if (el && elementDefs[el.type]?.optionsLoader) setOptionsFor(el.id);
      } else if (dragSnap && dragValid) {
        const { start } = drag;
        const moved =
          dragSnap.x !== start.x ||
          dragSnap.y !== start.y ||
          dragSnap.w !== start.w ||
          dragSnap.h !== start.h;
        if (moved) moveResizeElement(pageId, drag.id, dragSnap);
      }
    }
    setDrag(null); // invalid drops just clear; CSS transition animates the revert
  };

  return (
    <div class={styles.pageWrap}>
      {editing && (
        // floats over the header like on a Tiles page (not on a phone)
        <div class={narrow ? undefined : styles.toolbarFloat}>
        <div class={styles.toolbar}>
          <button class={styles.addBtn} onClick={() => setAdding(true)}>
            ＋ Add
          </button>
          <button class={styles.addBtn} onClick={() => setBgOpen(true)}>
            Page…
          </button>
          <button
            class={`${styles.addBtn}${page.fitHeight ? ` ${styles.addBtnOn}` : ''}`}
            onClick={() => setPageFitHeight(pageId, !page.fitHeight)}
            title="Scale this page to fill the screen height on any display"
          >
            Fit height {page.fitHeight ? '✓' : ''}
          </button>
          {layoutBtn}
          <input
            class={styles.toolbarTitle}
            type="text"
            value={page.title}
            aria-label="Page name"
            onInput={(e) => renamePage(pageId, (e.target as HTMLInputElement).value)}
          />
          <UnlockedChip class={styles.unlockChip} />
          <button
            class={styles.doneBtn}
            onClick={() => {
              setEditing(false);
              setDrag(null);
            }}
          >
            Done
          </button>
        </div>
        </div>
      )}

      <div
        ref={wrapRef}
        class={`${styles.container}${editing ? ` ${styles.containerEditing}` : ''}`}
        style={{
          height: `${rows * (rowH + GAP) - GAP}px`,
          '--cell-w': `${cellW + GAP}px`,
        }}
      >
        {editing && drag && dragSnap && (
          <div
            class={`${styles.ghost}${dragValid ? '' : ` ${styles.ghostInvalid}`}`}
            style={pxRect(dragSnap)}
          />
        )}

        {elements.map((el) => {
          const def = elementDefs[el.type];
          const isDragged = drag !== null && drag.id === el.id;
          let style: Record<string, string> = pxRect(el);
          // per-element card opacity overrides the global setting
          const elAlpha = el.options?.opacity;
          const effAlpha =
            typeof elAlpha === 'number' && Number.isFinite(elAlpha)
              ? Math.min(Math.max(elAlpha, 0), 100)
              : settings.value.cardOpacity;
          if (typeof elAlpha === 'number' && Number.isFinite(elAlpha)) {
            style = { ...style, '--card-alpha': `${effAlpha}%` };
          }
          // fully transparent cards drop their shadow + frost (border fades via CSS)
          if (effAlpha === 0) style = { ...style, '--shadow-card': 'none', '--card-blur': 'none' };
          const showTitle =
            typeof el.options?.showTitle === 'boolean'
              ? el.options.showTitle
              : typeof page.showTitles === 'boolean'
                ? page.showTitles
                : settings.value.showTitles;
          const titleColor = el.options?.titleColor;
          if (typeof titleColor === 'string' && titleColor) {
            style = { ...style, '--title-color': titleColor };
          }
          if (isDragged && drag) {
            if (drag.mode === 'move') {
              style = {
                ...style,
                left: `${el.x * (cellW + GAP) + drag.dx}px`,
                top: `${el.y * (rowH + GAP) + drag.dy}px`,
              };
            } else {
              style = {
                ...style,
                width: `${Math.max(el.w * cellW + (el.w - 1) * GAP + drag.dx, cellW)}px`,
                height: `${Math.max(el.h * rowH + (el.h - 1) * GAP + drag.dy, rowH)}px`,
              };
            }
          }
          return (
            <GridItem
              key={el.id}
              style={style}
              editing={editing}
              hideTitle={!showTitle}
              dragged={isDragged}
              onStart={(mode, cx, cy) =>
                setDrag({
                  id: el.id,
                  mode,
                  originX: cx,
                  originY: cy,
                  dx: 0,
                  dy: 0,
                  start: { x: el.x, y: el.y, w: el.w, h: el.h },
                })
              }
              onMove={(cx, cy) =>
                setDrag((d) => (d ? { ...d, dx: cx - d.originX, dy: cy - d.originY } : d))
              }
              onEnd={finishDrag}
              onDelete={() => removeElement(pageId, el.id)}
              onOptions={def?.optionsLoader ? () => setOptionsFor(el.id) : undefined}
              onRelocate={
                settings.value.pages.length > 1 ? () => setMoveFor(el.id) : undefined
              }
              onEditInside={(() => {
                // a collection's cards live on the collection's own page, so
                // the gear here can only ever edit the container
                if (el.type !== 'popup') return undefined;
                const targetId = el.options?.targetPageId;
                if (typeof targetId !== 'string' || targetId === pageId) return undefined;
                if (!settings.value.pages.some((p) => p.id === targetId)) return undefined;
                return () => openPageForEditing(targetId);
              })()}
            >
              {def ? (
                <AsyncView load={def.load} props={{ pageId, element: el, editing }} />
              ) : (
                <UnknownCard type={el.type} />
              )}
            </GridItem>
          );
        })}

        {elements.length === 0 && !editing && (
          <div class={styles.emptyHint}>
            <EmptyState message="This page is empty — tap ✎ to add elements." />
          </div>
        )}
      </div>

      {!editing && !readOnly && (
        <button
          class={styles.fab}
          onClick={() => withPin(`Editing page ${page.title} needs the PIN.`, () => setEditing(true))}
          aria-label="Edit layout"
        >
          <svg viewBox="0 0 24 24">
            <path d={PENCIL} fill="currentColor" />
          </svg>
        </button>
      )}

      {dialogs}
    </div>
  );
}

/** Size picker's "Custom" row: any width × height (for free-size widgets). */
function CustomSizeRow({
  min,
  cols,
  w: w0,
  h: h0,
  hPct,
  custom,
  onPick,
}: {
  /** the type's smallest footprint, [columns, rows] */
  min: [number, number];
  /** the page's current column count */
  cols: number;
  /** start: width share, height (rows, or a share of the screen with hPct) */
  w: number;
  h: number;
  /** Fit height page: heights are shares of the screen */
  hPct: boolean;
  custom: boolean;
  onPick: (w: number, h: number, hPct: boolean) => void;
}) {
  // the widths this screen can show: whole columns, as shares of the page
  const widths: number[] = [];
  for (let k = Math.min(min[0], cols); k <= cols; k++) {
    const p = pctOfCols(k, cols);
    if (!widths.includes(p)) widths.push(p);
  }
  const [w, setW] = useState(Math.max(widths[0], Math.min(100, w0)));
  const [h, setH] = useState(h0);
  const c = colsOfPct(w, cols);
  const r = hPct ? rowsOfPct(h) : h;
  const stepW = (d: number) => {
    // the next share that is a different number of columns
    const next = d > 0 ? widths.find((p) => colsOfPct(p, cols) > c) : [...widths].reverse().find((p) => colsOfPct(p, cols) < c);
    if (next !== undefined) setW(next);
  };
  const stepH = (d: number) =>
    setH((v) =>
      hPct
        ? Math.max(PCT_H_STEP, Math.min(100, v + d * PCT_H_STEP))
        : Math.max(min[1], Math.min(MAX_CUSTOM_ROWS, v + d)),
    );
  const hLabel = hPct ? `${h}%` : `${h}`;
  return (
    <div class={styles.customSize} data-active={custom ? '' : undefined}>
      <span class={styles.customLabel}>Custom</span>
      <span class={styles.customStep}>
        <button onClick={() => stepW(-1)} aria-label="Narrower">
          −
        </button>
        <b>{w}%</b>
        <button onClick={() => stepW(1)} aria-label="Wider">
          +
        </button>
        <small>wide</small>
      </span>
      <span class={styles.customStep}>
        <button onClick={() => stepH(-1)} aria-label="Shorter">
          −
        </button>
        <b>{hLabel}</b>
        <button onClick={() => stepH(1)} aria-label="Taller">
          +
        </button>
        <small>{hPct ? 'high' : h === 1 ? 'row' : 'rows'}</small>
      </span>
      <span class={styles.customPresets}>
        {[25, 33, 50, 67, 75, 100].map((p) => (
          <button
            key={p}
            class={w === p ? styles.customPresetOn : undefined}
            onClick={() => setW(Math.max(widths[0], p))}
          >
            {p}%
          </button>
        ))}
      </span>
      <span class={styles.sizePic} aria-hidden="true" style={{ '--pic-cols': String(c) }}>
        {Array.from({ length: c * Math.min(r, MAX_CUSTOM_ROWS) }, (_, i) => (
          <i key={i} data-on="" />
        ))}
      </span>
      <button class={styles.customUse} onClick={() => onPick(w, h, hPct)}>
        Use {w}% × {hLabel}
      </button>
      <p class={styles.customHint}>
        Width is a share of the page, the same share on every screen (here {c} of this
        page's {cols} columns).{' '}
        {hPct
          ? 'Height is a share of the screen between the header and the dock (Fit height). '
          : 'Height is in rows, so the tile keeps its shape on every screen. '}
        Or drag the tile's corner while editing.
      </p>
    </div>
  );
}
