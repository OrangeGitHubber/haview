import { GRID_COLS, type GridElement, type TileSize } from './types';
import { elementDefs } from './elements';

/**
 * Tiles layout: a page made of fixed-size tiles that flow in order and fill
 * each row. One tile unit (--tile-u, about 8rem, so Display scale moves it) sets
 * the cell size; every font in a tile is a fixed fraction of that unit (the
 * --fs-* tokens are re-bound per tile in grid.module.css), so text keeps the
 * same proportions at any screen size instead of each widget guessing.
 */

export const TILE_SIZES: TileSize[] = ['s', 'm', 'l', 'w', 'bar', 'xl', 'full'];

/** [columns, rows]; 'bar' and 'full' span every column (0 = all). */
export const TILE_SPAN: Record<TileSize, [number, number]> = {
  s: [1, 1],
  m: [2, 1],
  l: [2, 2],
  w: [4, 1],
  bar: [0, 1],
  xl: [4, 2],
  full: [0, 3],
};

export const TILE_LABEL: Record<TileSize, string> = {
  s: 'Small 1×1',
  m: 'Wide 2×1',
  l: 'Large 2×2',
  w: 'Strip 4×1',
  bar: 'Full-width strip',
  xl: 'Extra large 4×2',
  full: 'Full width',
};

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
  return elementDefs[el.type]?.defaultTile ?? allowed[0];
}

/** Grid span of a tile size on a grid with `cols` columns. */
export function spanOf(size: TileSize, cols: number): [number, number] {
  const [c, r] = TILE_SPAN[size];
  return [c === 0 ? cols : Math.min(c, cols), r];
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
export function nearestTile(type: string, wCells: number, hCells: number, cols: number): TileSize {
  const allowed = tileSizesOf(type);
  let best = allowed[0];
  let bestD = Infinity;
  for (const t of allowed) {
    const [c, r] = spanOf(t, cols);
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
export function layoutTile(size: TileSize, cols: number): TileSize {
  const s = size === 'bar' ? 'w' : size;
  return s === 'w' && cols < 4 ? 'm' : s;
}

/** Rows used by `sizes` on a `cols`-column grid with CSS `grid-auto-flow: row dense`. */
export function packedRows(sizes: TileSize[], cols: number): number {
  const used: boolean[][] = [];
  const free = (r: number, c: number) => !used[r]?.[c];
  let rows = 0;
  for (const size of sizes) {
    const [w, h] = spanOf(size, cols);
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
      }
      rows = Math.max(rows, r + h);
      break;
    }
  }
  return rows;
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
    const rows = packedRows(sizes, cols);
    const fits = rows * cell + (rows - 1) * gap <= height + 0.5;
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
 */
export function packedGeometry(
  sizes: TileSize[],
  width: number,
  unit: number,
  height = 0,
): { cols: number; cell: number; type: number } {
  const base = tileGeometry(width, unit);
  if (base.cols < 6 || !sizes.length) return base;
  type Cand = { cols: number; cell: number; rows: number; fits: boolean };
  const cands: Cand[] = [];
  for (let cols = base.cols - 2; cols <= base.cols + 3; cols++) {
    const cell = (width - TILE_GAP * (cols - 1)) / cols;
    if (cols < 6 || cell < unit * 0.8 || cell > unit * 1.25) continue;
    const rows = packedRows(sizes, cols);
    const fits = height > 0 && rows * cell + (rows - 1) * TILE_GAP <= height + 0.5;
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
