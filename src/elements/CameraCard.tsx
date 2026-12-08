import { useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { CameraTile } from '../views/cameras/CameraTile';
import { StreamModal } from '../views/cameras/StreamModal';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useElementSize } from '../lib/useElementSize';
import styles from '../views/cameras/cameras.module.css';

export interface CamerasOptions {
  title?: string;
  /** camera entity_ids shown in this container */
  cameras?: string[];
  /** fixed column count; 0/undefined = auto-fit to width */
  columns?: number;
}

/** cameras list, with back-compat for the old single-camera element */
export function cameraIds(o: CamerasOptions): string[] {
  if (Array.isArray(o.cameras) && o.cameras.length > 0) return o.cameras;
  const legacy = (o as { entityId?: unknown }).entityId;
  return typeof legacy === 'string' && legacy ? [legacy] : [];
}

function Tile({
  id,
  stagger,
  onOpen,
}: {
  id: string;
  stagger: number;
  onOpen: (e: HassEntity) => void;
}) {
  const entity = useEntity(id).value;
  if (!entity) return <div class={styles.camUnavail}>{id}</div>;
  return <CameraTile entity={entity} staggerMs={stagger} onOpen={() => onOpen(entity)} />;
}

/**
 * Columns that show n 16:9 feeds biggest in a w x h box (rows share the
 * height). Used on Tiles pages, where the box is fixed by the tile size.
 */
export function bestCamColumns(n: number, w: number, h: number, gap = 8): number {
  if (n <= 1 || w <= 0 || h <= 0) return 1;
  let best = 1;
  let bestArea = 0;
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c);
    const cw = (w - gap * (c - 1)) / c;
    const ch = (h - gap * (rows - 1)) / rows;
    // the shown picture: 16:9 fitted into the cell
    const pw = Math.min(cw, (ch * 16) / 9);
    const area = pw * ((pw * 9) / 16);
    if (area > bestArea) {
      bestArea = area;
      best = c;
    }
  }
  return best;
}

/** A container card holding one or more live camera tiles (like presence). */
export default function CameraCard({ element }: ElementProps) {
  const o = (element.options ?? {}) as CamerasOptions;
  const ids = cameraIds(o);
  const [open, setOpen] = useState<HassEntity | null>(null);
  const tile = useTile();
  const { ref, size } = useElementSize<HTMLDivElement>();
  const fixedCols = typeof o.columns === 'number' && o.columns > 0 ? o.columns : 0;
  const cols = fixedCols || (tile ? bestCamColumns(ids.length, size.width, size.height) : 0);
  const colStyle = cols ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined;

  return (
    <div class={styles.container} data-tile={tile ?? undefined}>
      <h2 class={`${styles.containerTitle} card-title`}>{o.title?.trim() || 'Cameras'}</h2>
      {/* always rendered, so the size observer has its element from the start */}
      <div class={styles.camGrid} style={colStyle} ref={ref}>
        {ids.length === 0 ? (
          <span class={styles.camHint}>No cameras yet — tap this card in page edit mode.</span>
        ) : (
          ids.map((id, i) => (
            <Tile key={id} id={id} stagger={Math.round((i * 10_000) / ids.length)} onOpen={setOpen} />
          ))
        )}
      </div>
      {open && <StreamModal entity={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
