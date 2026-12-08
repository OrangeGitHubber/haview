import type { GridElement, TileSize } from './types';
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
