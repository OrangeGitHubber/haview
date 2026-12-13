import { useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { useEntity } from '../lib/ha/entities';
import { useHistory, type HistoryPoint } from './useHistory';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import { friendlyName } from './EntityCard';
import { MdiIcon } from '../components/MdiIcon';
import { domainIconNames } from '../lib/entityIcons';
import { fmtDateTime } from '../lib/datetime';
import { fontScaleOf } from '../lib/fontSizePresets';
import type { ElementProps } from '../grid/elements';
import { useFitTitle } from '../lib/useFitTitle';
import styles from './elements.module.css';

export interface GraphOptions {
  entityId?: string;
  /** window in hours (3–168) */
  hours?: number;
  title?: string;
  /** 'graph' = full history chart; 'tile' = compact stat tile + sparkline */
  layout?: 'graph' | 'tile';
  /** mdi icon name for tile mode; falls back to the entity's icon */
  icon?: string;
  /** text-size multiplier (percent, 50–200; 100 = default) */
  fontScale?: number;
  /** draw the last reading on to now (for sensors that only report changes) */
  holdLast?: boolean;
}

/** the time windows a graph offers (card options and the graph popup) */
export const GRAPH_WINDOWS: { hours: number; label: string }[] = [
  { hours: 3, label: '3 h' },
  { hours: 12, label: '12 h' },
  { hours: 24, label: '24 h' },
  { hours: 48, label: '2 d' },
  { hours: 168, label: '7 d' },
];

const W = GRAPH_W;
const H = GRAPH_H;

function fmtVal(v: number): string {
  return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
}

export default function GraphCard({ element }: ElementProps) {
  const o = (element.options ?? {}) as GraphOptions;
  const entityId = typeof o.entityId === 'string' ? o.entityId : '';
  const hours = typeof o.hours === 'number' ? Math.min(Math.max(o.hours, 1), 168) : 24;
  const entity = useEntity(entityId).value;
  const { points, loading, error } = useHistory(entityId, hours, o.holdLast === true);
  const [hover, setHover] = useState<HistoryPoint | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const cardScale = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;

  const titleRef = useFitTitle<HTMLSpanElement>(
    o.title?.trim() || (entity ? friendlyName(entity) : entityId),
  );

  if (!entityId) {
    return (
      <div class={`${styles.card} ${styles.cardDead}`} style={cardScale}>
        <span class={styles.state}>No sensor selected</span>
      </div>
    );
  }

  const unit =
    typeof entity?.attributes.unit_of_measurement === 'string'
      ? entity.attributes.unit_of_measurement
      : '';
  const title = o.title?.trim() || (entity ? friendlyName(entity) : entityId);
  const curState = entity ? Number(entity.state) : NaN;
  const current = Number.isFinite(curState)
    ? curState
    : points.length > 0
      ? points[points.length - 1].v
      : null;

  const g = graphPaths(points);

  const onMove = (e: JSX.TargetedPointerEvent<SVGSVGElement>) => {
    if (points.length < 2 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const frac = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
    setHover(points[Math.round(frac * (points.length - 1))]);
  };

  const shown = hover ? hover.v : current;

  // ---- compact stat tile: mirrors the entity card exactly (title, then
  // icon + value) and just appends a sparkline, so a graph tile and an entity
  // card read as one family ----
  if (o.layout === 'tile') {
    const iconNames = [
      ...(typeof o.icon === 'string' && o.icon ? [o.icon] : []),
      ...(typeof entity?.attributes.icon === 'string' ? [entity.attributes.icon] : []),
      ...domainIconNames(entityId),
    ];
    return (
      <div class={styles.card} style={cardScale}>
        <span ref={titleRef} class={`${styles.name} card-title`}>{title}</span>
        <div class={styles.cardBottom}>
          <div class={styles.cardTop}>
            <MdiIcon names={iconNames} class={styles.glyph} />
            <span class={styles.state}>
              {current !== null ? fmtVal(current) : '—'}
              {unit ? ` ${unit}` : ''}
            </span>
          </div>
          {g && (
            <svg
              class={styles.tileSpark}
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d={g.area} class={styles.graphArea} />
              <path d={g.line} class={styles.graphLine} />
            </svg>
          )}
        </div>
      </div>
    );
  }

  return (
    <div class={`${styles.card} ${styles.graphCard}`} style={cardScale}>
      <div class={styles.graphHead}>
        <span ref={titleRef} class={`${styles.name} card-title`}>{title}</span>
        <span class={styles.graphWindow}>{hours >= 24 ? `${Math.round(hours / 24)}d` : `${hours}h`}</span>
      </div>
      <span class={styles.graphValue}>
        {shown !== null ? fmtVal(shown) : '—'}
        {unit && <span class={styles.graphUnit}> {unit}</span>}
        {hover && (
          <span class={styles.graphTime}>
            {' · '}
            {fmtDateTime(new Date(hover.t), {
              weekday: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        )}
      </span>
      <div class={styles.graphPlot}>
        {!g ? (
          <span class={styles.graphEmpty}>
            {loading ? 'Loading history…' : error ? `No history (${error})` : 'Not enough history yet.'}
          </span>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {/* recessive grid */}
            <line x1="0" y1={H / 2} x2={W} y2={H / 2} class={styles.graphGrid} />
            <line x1="0" y1="0.5" x2={W} y2="0.5" class={styles.graphGrid} />
            <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} class={styles.graphGrid} />
            <path d={g.area} class={styles.graphArea} />
            <path d={g.line} class={styles.graphLine} />
            {hover && <line x1={g.xOf(hover.t)} y1="0" x2={g.xOf(hover.t)} y2={H} class={styles.graphCross} />}
          </svg>
        )}
      </div>
      {g && (
        <span class={styles.graphSummary}>
          min {fmtVal(g.min)} · avg {fmtVal(g.avg)} · max {fmtVal(g.max)}
          {unit ? ` ${unit}` : ''}
        </span>
      )}
    </div>
  );
}
