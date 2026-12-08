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
