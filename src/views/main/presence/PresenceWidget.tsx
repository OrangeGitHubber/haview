import { useLayoutEffect, useRef } from 'preact/hooks';
import { useEntitiesByDomain } from '../../../lib/ha/entities';
import { settings } from '../../../lib/settings';
import { navigate } from '../../../lib/router';
import { PersonCard } from '../../people/PersonCard';
import { useElementSize } from '../../../lib/useElementSize';
import { fontScaleOf } from '../../../lib/fontSizePresets';
import type { ElementProps } from '../../../grid/elements';
import { useTile, useTileFit } from '../../../grid/tileContext';

import styles from './presence.module.css';

/** Discrete size preset for the title/count header — see weatherBucket()
    in WeatherWidget.tsx for the full rationale (same discrete-preset
    philosophy instead of a continuous cqi formula). This widget's content
    is much simpler (one header line, no stacked sections), so the risk
    here is lower, but the same width-only-ignores-height blind spot still
    applied to the old formula. */
export type PresenceBucket = 'xs' | 'sm' | 'md' | 'lg';

export function presenceBucket(width: number, height: number): PresenceBucket {
  const widthRank = width < 300 ? 0 : width < 500 ? 1 : width < 800 ? 2 : 3;
  const heightRank = height < 120 ? 0 : height < 220 ? 1 : height < 360 ? 2 : 3;
  const rank = Math.min(widthRank, heightRank);
  return (['xs', 'sm', 'md', 'lg'] as const)[rank];
}

/** verified with a live harness at each bucket's own worst-case width/height
    (down to an extreme 180x60) — user-configurable via element.options,
    same reasoning as weather's DEFAULT_WEATHER_FONT_SIZES. */
export const DEFAULT_PRESENCE_TITLE_FONT_SIZES: Record<PresenceBucket, number> = {
  xs: 15,
  sm: 19,
  md: 24,
  lg: 30,
};
export const DEFAULT_PRESENCE_COUNT_FONT_SIZES: Record<PresenceBucket, number> = {
  xs: 12,
  sm: 15,
  md: 19,
  lg: 24,
};

/**
 * Per-instance options (element.options):
 *   horizontal  pack cards in a wrapping row instead of a stacked list
 *   persons     undefined = follow Settings → People, null = all,
 *               string[] = exactly these person entity ids
 *   activity    personId → activity sensor entity id (companion app's
 *               "Activity" / "Detected activity" sensor); when that sensor
 *               reports an automotive state the card shows Driving
 */
export interface PresenceOptions {
  horizontal?: boolean;
  persons?: string[] | null;
  activity?: Record<string, string>;
  /** personId → geocoded-location sensor; state is the street address */
  geocode?: Record<string, string>;
  /** show the address line when a person is away (not in a known zone) */
  showAddress?: boolean;
  /** show when each person's device last checked in */
  showLastSeen?: boolean;
  /** text-size multiplier (percent, 50–200; 100 = default) applied to the
      auto-fitted title/count sizes */
  fontScale?: number;
}

/**
 * Columns for the full person cards in a tile: the grid whose cards come
 * closest to a comfortable card (about 240×100 px), so four people in a
 * 4×2 tile go 2×2 instead of 3 + 1 with squeezed names.
 */
export function bestCols(n: number, width: number, height: number): number {
  if (n <= 1 || width <= 0 || height <= 0) return Math.max(1, n);
  let best = 1;
  let bestScore = -1;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const score = Math.min(width / cols / 240, height / rows / 100);
    // ties go to fewer empty slots
    if (score > bestScore + 0.01) {
      best = cols;
      bestScore = score;
    }
  }
  return best;
}

export default function PresenceWidget({ element }: ElementProps) {
  const o = (element.options ?? {}) as PresenceOptions;
  const people = useEntitiesByDomain('person').value;
  const ids = o.persons !== undefined ? o.persons : settings.value.presence.personIds;
  const shown = ids === null ? people : people.filter((p) => ids.includes(p.entity_id));
  const home = shown.filter((p) => p.state === 'home').length;
  const { ref, size } = useElementSize<HTMLDivElement>();
  const list = useElementSize<HTMLDivElement>();
  const bucket = presenceBucket(size.width, size.height);
  const scale = fontScaleOf(o.fontScale);
  const titlePx = Math.round(DEFAULT_PRESENCE_TITLE_FONT_SIZES[bucket] * scale);
  const countPx = Math.round(DEFAULT_PRESENCE_COUNT_FONT_SIZES[bucket] * scale);

  // Tiles layout: faces on m (2x1), l (2x2) and w (4x1); full cards on xl,
  // 8x2 and the full-width strip (one card per person, side by side)
  const tile = useTile();
  const strip = element.tile === 'bar' && tile === 'w';
  const faces = !strip && (tile === 'm' || tile === 'l' || tile === 'w');

  // the strip is one line per person: ask the page for just that height
  const fit = useTileFit();
  const lineRef = useRef<HTMLDivElement>(null);
  const fitOn = !!fit && strip && shown.length > 0;
  useLayoutEffect(() => {
    if (!fit) return;
    const row = lineRef.current;
    if (!fitOn || !row) {
      fit(null);
      return;
    }
    const tileEl = (row.closest('[data-tile-id]') as HTMLElement | null) ?? row;
    const measure = () => {
      const first = row.firstElementChild as HTMLElement | null;
      if (!first) return;
      fit(tileEl.offsetHeight - row.clientHeight + first.offsetHeight, 'thin');
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(tileEl);
    ro.observe(row);
    for (const c of Array.from(row.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [fit, fitOn, shown.length]);
  useLayoutEffect(() => () => fit?.(null), [fit]);
  const faceRows = tile === 'l' && shown.length > 2 ? 2 : 1;
  const faceCols = Math.max(1, Math.ceil(shown.length / faceRows));
  // photo size as a share of one tile cell, so it fits the tile's height
  const faceShare = tile === 'l' ? (faceRows === 2 ? 0.5 : 0.85) : tile === 'w' ? 0.5 : 0.42;
  const titleSize = tile
    ? `calc(var(--fs-title) * ${scale})`
    : `calc(${titlePx}px * var(--ui-scale, 1))`;
  const countSize = tile ? `calc(var(--fs-sm) * ${scale})` : `calc(${countPx}px * var(--ui-scale, 1))`;

  return (
    <div
      class={styles.card}
      ref={ref}
      data-bucket={bucket}
      style={{ '--card-scale': String(scale) } as Record<string, string>}
    >
      <h2
        class={`${styles.title} card-title`}
        style={{ fontSize: titleSize }}
      >
        Family
        {shown.length > 0 && (
          <span
            class={styles.count}
            style={{ fontSize: countSize }}
          >
            {home}/{shown.length} home
          </span>
        )}
      </h2>
      {shown.length === 0 ? (
        <div class={styles.hint}>
          <p>
            {people.length === 0
              ? 'No person entities found in Home Assistant.'
              : 'No people selected for this display.'}
          </p>
          {people.length > 0 && <button onClick={() => navigate('settings')}>Open Settings</button>}
        </div>
      ) : strip ? (
        <div
          ref={lineRef}
          class={styles.lines}
          style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
        >
          {shown.map((p) => (
            <PersonCard
              key={p.entity_id}
              entity={p}
              activityEntityId={o.activity?.[p.entity_id]}
              geocodedEntityId={o.geocode?.[p.entity_id]}
              showAddress={o.showAddress === true}
              showLastSeen={o.showLastSeen === true}
              variant="line"
            />
          ))}
        </div>
      ) : faces ? (
        <div
          class={`${styles.faces}${tile === 'w' ? ` ${styles.facesRow}` : ''}`}
          style={{
            gridTemplateColumns: `repeat(${faceCols}, minmax(0, 1fr))`,
            '--face': `calc(var(--tile-cell) * ${faceShare})`,
          }}
        >
          {shown.map((p) => (
            <PersonCard
              key={p.entity_id}
              entity={p}
              activityEntityId={o.activity?.[p.entity_id]}
              variant="face"
            />
          ))}
        </div>
      ) : (
        <div
          ref={list.ref}
          class={o.horizontal || tile ? styles.listH : styles.list}
          style={
            tile
              ? {
                  gridTemplateColumns: `repeat(${bestCols(
                    shown.length,
                    list.size.width,
                    list.size.height,
                  )}, minmax(0, 1fr))`,
                }
              : undefined
          }
        >
          {shown.map((p) => (
            <PersonCard
              key={p.entity_id}
              entity={p}
              activityEntityId={o.activity?.[p.entity_id]}
              geocodedEntityId={o.geocode?.[p.entity_id]}
              showAddress={o.showAddress === true}
              showLastSeen={o.showLastSeen === true}
            />
          ))}
        </div>
      )}
    </div>
  );
}
