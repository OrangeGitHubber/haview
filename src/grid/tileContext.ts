import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { TileSize } from './types';

/**
 * The tile size a widget is drawn at on a Tiles page, or null on a Free layout
 * page (and everywhere else: popups, floor tabs). Widgets with a layout per
 * tile size read it with useTile(); null means "keep the old behaviour".
 */
export const TileContext = createContext<TileSize | null>(null);

export function useTile(): TileSize | null {
  return useContext(TileContext);
}

/**
 * Tiles page: a tile that is alone in its rows (a full-width tile) may ask
 * for a smaller height than its size, e.g. a week calendar that only needs
 * as much room as its busiest day. The page clamps it between one row and
 * the tile's normal height; with Fit height the other rows take the rest.
 * null = this tile can't (not on a Tiles page, or other tiles share its rows).
 * Report null again to go back to the normal height. `floor` 'thin' lets it
 * go below one row, down to a thin strip's height (one line of content).
 */
export type TileFit = (px: number | null, floor?: 'row' | 'thin') => void;
export const TileFitContext = createContext<TileFit | null>(null);

export function useTileFit(): TileFit | null {
  return useContext(TileFitContext);
}
