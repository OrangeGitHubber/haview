import { GRID_COLS, type CustomTile, type GridElement, type NamedTile, type TileSize } from './types';
import { elementDefs } from './elements';
import { DEFAULT_FIT, type FitRange } from './useTextFit';

/**
 * Tiles layout: a page made of fixed-size tiles that flow in order and fill
 * each row. One tile unit (--tile-u, about 8rem, so Display scale moves it) sets
 * the cell size; every font in a tile is a fixed fraction of that unit (the
 * --fs-* tokens are re-bound per tile in grid.module.css), so text keeps the
 * same proportions at any screen size instead of each widget guessing.
 */

export const TILE_SIZES: NamedTile[] = ['s', 'm', 'l', 'w', 'line', 'bar', 'xl', 'x8', 'full'];

/** [columns, rows]; 'line', 'bar' and 'full' span every column (0 = all). 'line' takes
    one grid row, but a row that holds only thin strips is THIN_ROW of a cell tall. */
export const TILE_SPAN: Record<NamedTile, [number, number]> = {
  s: [1, 1],
  m: [2, 1],
  l: [2, 2],
  w: [4, 1],
  line: [0, 1],
  bar: [0, 1],
  xl: [4, 2],
  x8: [8, 2],
  full: [0, 3],
};

export const TILE_LABEL: Record<NamedTile, string> = {
  s: 'Small 1×1',
  m: 'Wide 2×1',
  l: 'Large 2×2',
  w: 'Strip 4×1',
  line: 'Thin strip',
  bar: 'Full-width strip',
  xl: 'Extra large 4×2',
  x8: 'Extra wide 8×2',
  full: 'Full width',
};

/** Largest custom footprint: columns are capped by the page, rows by this. */
export const MAX_CUSTOM_ROWS = 6;

/**
 * A custom footprint. Width is a share of the page ("50%": the same share on
 * every screen, resolved to whole columns per screen) or, in sizes saved
 * before shares existed, a column count ("13"). Height is in rows ("2": the
 * tile keeps its shape) or, on Fit height pages, a share of the screen height
 * between header and dock ("30%").
 *   "50%x2"  half the width, 2 rows      "50%x30%"  half the width, 30 % high
 *   "13x2"   (old) 13 columns, 2 rows
 */
export interface CustomSpec {
  w: number;
  wPct: boolean;
  h: number;
  hPct: boolean;
}

/** Height steps of a share-of-the-screen height while dragging. */
export const PCT_H_STEP = 5;

export function parseSpec(size: string | undefined): CustomSpec | null {
  const m = size ? /^(\d{1,3})(%?)x(\d{1,3})(%?)$/.exec(size) : null;
  if (!m) return null;
  const w = Number(m[1]);
  const wPct = m[2] === '%';
  const h = Number(m[3]);
  const hPct = m[4] === '%';
  if (w < 1 || h < 1) return null;
  if (wPct ? w > 100 : w > GRID_COLS) return null;
  if (hPct ? h > 100 : h > MAX_CUSTOM_ROWS) return null;
  return { w, wPct, h, hPct };
}

/** Columns a share of the width takes on a `cols`-column grid (at least one). */
export function colsOfPct(pct: number, cols: number): number {
  return Math.max(1, Math.min(cols, Math.round((pct / 100) * cols)));
}

/** The share of the width `c` of `cols` columns is, as saved (whole percent). */
export function pctOfCols(c: number, cols: number): number {
  return Math.max(1, Math.min(100, Math.round((c / Math.max(cols, 1)) * 100)));
}

/**
 * Share of the screen one grid row stands for, to turn a % height into rows
 * where heights are rows (a page without Fit height, a collection panel).
 * GridPage sets it from the page it lays out; 20 (five rows a screen) before.
 */
let pctPerRow = 20;
export function setPctPerRow(v: number): void {
  if (Number.isFinite(v) && v > 0) pctPerRow = v;
}
export function rowsOfPct(pct: number): number {
  return Math.max(1, Math.min(MAX_CUSTOM_ROWS * 2, Math.round(pct / pctPerRow)));
}

/** A custom size, resolved to [columns, rows] on a `cols`-column grid; null for a named size. */
export function parseCustom(size: string, cols = GRID_COLS): [number, number] | null {
  const sp = parseSpec(size);
  if (!sp) return null;
  const c = sp.wPct ? colsOfPct(sp.w, cols) : Math.min(sp.w, cols);
  const r = sp.hPct ? rowsOfPct(sp.h) : sp.h;
  return [c, r];
}

/** A custom size from a width share and a height in rows or (`hPct`) a share of the screen. */
export function customTile(wPct: number, h: number, hPct = false): CustomTile {
  const w = Math.max(1, Math.min(100, Math.round(wPct)));
  const hh = hPct
    ? Math.max(PCT_H_STEP, Math.min(100, Math.round(h)))
    : Math.max(1, Math.min(MAX_CUSTOM_ROWS, Math.round(h)));
  return `${w}%x${hh}${hPct ? '%' : ''}` as CustomTile;
}

/** Text-fit range for a type on a Tiles page (null: the widget sizes its own text). */
export function fitRangeOf(type: string): FitRange | null {
  const f = elementDefs[type]?.fit;
  if (f === false) return null;
  return f ?? DEFAULT_FIT;
}

/** Smallest custom footprint for a type: its smallest named size's columns
    and rows (a calendar made for 2×2 and up never gets a 1×1). */
export function minSpanOf(type: string): [number, number] {
  let c = Infinity;
  let r = Infinity;
  for (const t of tileSizesOf(type)) {
    const [tc, tr] = TILE_SPAN[t as NamedTile] ?? [0, 0];
    if (tc > 0) c = Math.min(c, tc);
    if (tc > 0) r = Math.min(r, tr);
  }
  return [Number.isFinite(c) ? c : 1, Number.isFinite(r) ? r : 1];
}

/** Can this element type take any W×H footprint? */
export function freeSizeOf(type: string): boolean {
  return elementDefs[type]?.freeSize === true;
}

/** Short label for a size: "2×1", "strip", "50%×2", "50%×30%". */
export function tileShort(size: TileSize, cols = GRID_COLS): string {
  const sp = parseSpec(size);
  if (sp) {
    // an old column count is shown as the share it is on this screen
    const w = sp.wPct ? sp.w : pctOfCols(Math.min(sp.w, cols), cols);
    return `${w}%×${sp.h}${sp.hPct ? '%' : ''}`;
  }
  const [c, r] = TILE_SPAN[size as NamedTile] ?? [1, 1];
  if (size === 'bar' || size === 'line') return 'strip';
  if (size === 'full') return 'full';
  return `${c}×${r}`;
}

/** A thin strip's row (one line of text, like the News ticker), as a share of a cell. */
export const THIN_ROW = 0.36;

/** a thin row's height in px for a `cell` px cell */
export function thinRowPx(cell: number): number {
  return Math.max(34, Math.round(cell * THIN_ROW));
}

/** Tile gap in px (matches --grid-gap). */
export const TILE_GAP = 12;

/** Sizes an element type supports, smallest first. */
export function tileSizesOf(type: string): TileSize[] {
  return elementDefs[type]?.tiles ?? ['s', 'm', 'l'];
}

/** The element's tile size: its own if still allowed, else the type default. */
export function tileOf(el: GridElement): TileSize {
  const allowed = tileSizesOf(el.type);
  if (el.tile && allowed.includes(el.tile)) return el.tile;
  const sp = el.tile && freeSizeOf(el.type) ? parseSpec(el.tile) : null;
  if (sp) {
    // a share is checked against the type's minimum where it is laid out
    const [mc, mr] = minSpanOf(el.type);
    if ((sp.wPct || sp.w >= mc) && (sp.hPct || sp.h >= mr)) return el.tile as TileSize;
  }
  return elementDefs[el.type]?.defaultTile ?? allowed[0];
}

/** Grid span of a tile size on a grid with `cols` columns. */
export function spanOf(size: TileSize, cols: number): [number, number] {
  const [c, r] = parseCustom(size, cols) ?? TILE_SPAN[size as NamedTile] ?? [1, 1];
  return [c === 0 ? cols : Math.min(c, cols), r];
}

/** Does this size have a share-of-the-screen height? */
export function hasPctHeight(size: TileSize): boolean {
  return !!parseSpec(size)?.hPct;
}

/**
 * Columns and cell size for a container `width` px wide with a target tile
 * unit `unit` px. Columns stretch to fill the row, so the real cell stays
 * within about ±20% of the unit (rounding, not flooring, the column count).
 */
export function tileGeometry(
  width: number,
  unit: number,
): { cols: number; cell: number; type: number } {
  if (width <= 0 || unit <= 0) return { cols: 1, cell: unit, type: unit };
  let cols = Math.max(2, Math.round((width + TILE_GAP) / (unit + TILE_GAP)));
  // a phone rounds to 3 columns, where every wide tile leaves a one-cell hole;
  // two columns pair small tiles and let wide ones fill the row
  if (cols === 3) cols = 2;
  const cell = (width - TILE_GAP * (cols - 1)) / cols;
  // text follows the cell, but never grows much past the unit (big phone
  // cells would otherwise blow the type up)
  return { cols, cell, type: Math.min(cell, unit * 1.15) };
}

/**
 * Nearest allowed tile size for a hand-placed element, given how big it is
 * on screen in tile cells (used by Convert to tiles and the resize handle).
 */
export function nearestTile(
  type: string,
  wCells: number,
  hCells: number,
  cols: number,
  /** Fit height page: the height as a share of the screen (snapped to PCT_H_STEP) */
  hPct?: number,
): TileSize {
  // free-size widgets take exactly what was dragged out: whole columns, saved
  // as a share of the width
  if (freeSizeOf(type)) {
    const [mc, mr] = minSpanOf(type);
    const c = Math.max(Math.min(mc, cols), Math.min(cols, Math.round(wCells)));
    if (hPct !== undefined) {
      const h = Math.max(PCT_H_STEP, Math.min(100, Math.round(hPct / PCT_H_STEP) * PCT_H_STEP));
      return customTile(pctOfCols(c, cols), h, true);
    }
    const r = Math.max(mr, Math.min(MAX_CUSTOM_ROWS, Math.round(hCells)));
    return namedFor(c, r, cols) ?? customTile(pctOfCols(c, cols), r);
  }
  const allowed = tileSizesOf(type);
  let best = allowed[0];
  let bestD = Infinity;
  for (const t of allowed) {
    const [c, r0] = spanOf(t, cols);
    const r = t === 'line' ? THIN_ROW : r0;
    const d = Math.abs(c - wCells) + Math.abs(r - hCells);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/**
 * The layout a widget should draw for a tile: on a phone (2 columns) a 4x1
 * strip is only 2 cells wide, so it gets the 2x1 layout. A full-width strip
 * draws the 4x1 strip layout, just wider.
 */
export function layoutTile(size: TileSize, cols: number): NamedTile {
  // a custom footprint draws the named layout of the same shape
  const cr = parseCustom(size, cols);
  if (cr) {
    const c = cr[0];
    const r = cr[1];
    if (r >= 2) return c >= 4 ? 'xl' : c >= 2 ? 'l' : 's';
    return c >= 4 ? (cols < 4 ? 'm' : 'w') : c >= 2 ? 'm' : 's';
  }
  // an 8×2 draws the 4×2 layout, wider (a phone narrows it to the columns)
  if (size === 'x8') return 'xl';
  const s: NamedTile = size === 'bar' || size === 'line' ? 'w' : (size as NamedTile);
  return s === 'w' && cols < 4 ? 'm' : s;
}

/** The named size with exactly this footprint, so "2x2" is stored as 'l'. */
function namedFor(c: number, r: number, cols: number): NamedTile | null {
  for (const t of ['s', 'm', 'l', 'w', 'xl', 'x8'] as const) {
    const [tc, tr] = TILE_SPAN[t];
    if (tc === c && tr === r && c <= cols) return t;
  }
  if (c === cols && r === 1) return 'bar';
  return null;
}

/** Rows used by `sizes` on a `cols`-column grid with CSS `grid-auto-flow: row dense`. */
export function packedRows(sizes: TileSize[], cols: number): number {
  return packedLayout(sizes, cols).thin.length;
}

/** Height in px of a packed layout: thin rows (only thin strips in them) are short. */
export function packedHeight(thin: boolean[], cell: number, gap: number): number {
  if (!thin.length) return 0;
  const n = thin.filter(Boolean).length;
  return (thin.length - n) * cell + n * thinRowPx(cell) + (thin.length - 1) * gap;
}

/**
 * How `sizes` pack on a `cols`-column grid with CSS `grid-auto-flow: row
 * dense`: one entry per row, true when only thin strips ('line') are in it.
 */
export function packedLayout(
  sizes: TileSize[],
  cols: number,
  /** rows a size takes, when not its span's (a Fit height page in 1 % rows) */
  rowsOf?: (size: TileSize, index: number) => number,
): {
  thin: boolean[];
  /** per tile: first row, rows spanned, and whether no other tile shares those rows */
  place: { row: number; rows: number; alone: boolean }[];
} {
  const used: boolean[][] = [];
  const thick: boolean[] = [];
  const at: { row: number; rows: number }[] = [];
  const count: number[] = [];
  const free = (r: number, c: number) => !used[r]?.[c];
  let rows = 0;
  for (const [index, size] of sizes.entries()) {
    const [w, h0] = spanOf(size, cols);
    const h = rowsOf ? Math.max(1, rowsOf(size, index)) : h0;
    for (let r = 0; ; r++) {
      let col = -1;
      for (let c = 0; c + w <= cols && col < 0; c++) {
        let ok = true;
        for (let y = r; y < r + h && ok; y++) for (let x = c; x < c + w && ok; x++) ok = free(y, x);
        if (ok) col = c;
      }
      if (col < 0) continue;
      for (let y = r; y < r + h; y++) {
        used[y] ??= [];
        for (let x = col; x < col + w; x++) used[y][x] = true;
        if (size !== 'line') thick[y] = true;
        count[y] = (count[y] ?? 0) + 1;
      }
      at.push({ row: r, rows: h });
      rows = Math.max(rows, r + h);
      break;
    }
  }
  return {
    thin: Array.from({ length: rows }, (_, y) => !thick[y]),
    place: at.map(({ row, rows: h }) => ({
      row,
      rows: h,
      alone: Array.from({ length: h }, (_, i) => count[row + i] === 1).every(Boolean),
    })),
  };
}

/**
 * Tile geometry that fits `sizes` inside a `width` x `height` box (a collection
 * shown as a panel): the biggest cell, up to the normal tile unit, at which
 * every tile fits without scrolling. Text follows the cell like on a Tiles
 * page, so names wrap the same way they do on the collection's own page.
 * Below `minCell` it stops shrinking and the caller scrolls instead.
 */
export function fitTiles(
  sizes: TileSize[],
  width: number,
  height: number,
  unit: number,
  minCell: number,
): { cols: number; cell: number; gap: number; fits: boolean } {
  const gapFor = (cell: number) => Math.max(6, Math.round((TILE_GAP * cell) / unit));
  const maxCell = unit * 1.15;
  let best: { cols: number; cell: number; gap: number; fits: boolean } | null = null;
  const maxCols = Math.max(1, sizes.length * 4);
  for (let cols = 1; cols <= maxCols; cols++) {
    // cell from the width, the gap scaled with it (two passes settle it)
    let gap = TILE_GAP;
    let cell = (width - gap * (cols - 1)) / cols;
    gap = gapFor(cell);
    cell = Math.min(maxCell, (width - gap * (cols - 1)) / cols);
    if (cell < minCell) break;
    const fits = packedHeight(packedLayout(sizes, cols).thin, cell, gap) <= height + 0.5;
    const cand = { cols, cell, gap, fits };
    if (fits) {
      // the first fit has the biggest cell; while cells stay at the cap, more
      // columns fill the width the way a Tiles page does
      if (best?.fits && cell < best.cell) break;
      best = cand;
      if (cell < maxCell) break;
      continue;
    }
    if (best?.fits) break;
    best = cand;
  }
  if (best) return best;
  const gap = gapFor(minCell);
  const cols = Math.max(1, Math.floor((width + gap) / (minCell + gap)));
  return { cols, cell: (width - gap * (cols - 1)) / cols, gap, fits: false };
}

/**
 * Columns and cell size for a Tiles page, chosen by how the tiles actually
 * pack instead of by width alone: rounding the width to a column count can
 * leave a row one column short, so one tile drops to a row of its own. Near
 * the width-based count (cells 80–125 % of the unit) it takes the count that
 * packs into the fewest rows; with `height` (Fit height) the biggest cells
 * that still fit the screen top to bottom. Phones keep the plain geometry.
 * With `fineRowsOf` (a Fit height page with share-of-the-screen heights) rows
 * are 1 % of the screen each and "fits" means at most 100 of them; it also
 * picks the count where the width shares pack (two 50 % tiles: an even count).
 */
export function packedGeometry(
  sizes: TileSize[],
  width: number,
  unit: number,
  height = 0,
  fineRowsOf?: (size: TileSize, cols: number, cell: number, index: number) => number,
): { cols: number; cell: number; type: number } {
  const base = tileGeometry(width, unit);
  if (base.cols < 6 || !sizes.length) return base;
  type Cand = { cols: number; cell: number; rows: number; fits: boolean };
  const cands: Cand[] = [];
  for (let cols = base.cols - 2; cols <= base.cols + 3; cols++) {
    const cell = (width - TILE_GAP * (cols - 1)) / cols;
    if (cols < 6 || cell < unit * 0.8 || cell > unit * 1.25) continue;
    if (fineRowsOf) {
      const rows = packedLayout(sizes, cols, (sz, i) => fineRowsOf(sz, cols, cell, i)).thin.length;
      cands.push({ cols, cell, rows, fits: rows <= 100 });
      continue;
    }
    const { thin } = packedLayout(sizes, cols);
    const rows = thin.length;
    const fits = height > 0 && packedHeight(thin, cell, TILE_GAP) <= height + 0.5;
    cands.push({ cols, cell, rows, fits });
  }
  if (!cands.length) return base;
  const fitting = cands.filter((c) => c.fits);
  const pick = fitting.length
    ? // everything on screen: the biggest cells that manage it
      fitting.reduce((a, b) => (b.cell > a.cell ? b : a))
    : // fewest rows; then the cell nearest the normal size
      cands.reduce((a, b) =>
        b.rows < a.rows ||
        (b.rows === a.rows && Math.abs(b.cell - unit) < Math.abs(a.cell - unit))
          ? b
          : a,
      );
  return { cols: pick.cols, cell: pick.cell, type: Math.min(pick.cell, unit * 1.15) };
}

/** Free layout row height and gap in px (GridPage's ROW and GAP). */
export const FREE_ROW = 28;
export const FREE_GAP = 12;

/**
 * The tile size nearest to a hand-placed (Free layout) element's on-screen
 * size, on a Tiles grid of `cols` columns with cells `cell` px.
 */
export function tileFromFree(el: GridElement, cols: number, cell: number): TileSize {
  const wCells = (el.w / GRID_COLS) * cols;
  const hCells = (el.h * (FREE_ROW + FREE_GAP) - FREE_GAP + TILE_GAP) / (cell + TILE_GAP);
  return nearestTile(el.type, wCells, hCells, cols);
}
