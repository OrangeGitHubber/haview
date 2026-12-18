/** Grid geometry shared by the settings schema and the grid engine. */

export interface GridRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GridElement extends GridRect {
  /** unique within its page */
  id: string;
  /** key into elementDefs (src/grid/elements.ts) */
  type: string;
  options?: Record<string, unknown>;
  /** tile size on a page in Tiles layout (see src/grid/tiles.ts). x/y/w/h are
      kept untouched alongside it, so switching back to Free layout restores
      the hand-placed layout exactly. */
  tile?: TileSize;
}

/** Fixed tile footprints for the Tiles page layout: s 1×1, m 2×1 (wide),
    l 2×2, w 4×1 (strip), xl 4×2, full = whole row × 3. */
export type NamedTile = 's' | 'm' | 'l' | 'w' | 'line' | 'bar' | 'xl' | 'x8' | 'full';

/** Any footprint, for widgets that size their content to whatever box they
    get (ElementDef.freeSize): "50%x2" (share of the width × rows), "50%x30%"
    (× share of the screen height, Fit height pages) or the older "13x2"
    (columns × rows). See parseSpec in tiles.ts. */
export type CustomTile = `${number}x${number}` | `${number}%x${number}` | `${number}%x${number}%`;

export type TileSize = NamedTile | CustomTile;

export const GRID_COLS = 24;
