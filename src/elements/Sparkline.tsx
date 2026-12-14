import { useId } from 'preact/hooks';
import { useHistory } from './useHistory';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import face from './roomFace.module.css';

/** the shaded line along the bottom of a room card (its last 24 hours) */
export function Sparkline({ entityId, minSpan }: { entityId: string; minSpan: number }) {
  const { points } = useHistory(entityId, 24, true);
  const fill = useId();
  const g = graphPaths(points, { smooth: true, minSpan });
  if (!g) return null;
  return (
    <svg
      class={face.spark}
      viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" class={face.fillTop} />
        <stop offset="1" class={face.fillEnd} />
      </linearGradient>
      <path d={g.area} fill={`url(#${fill})`} />
      <path d={g.line} class={face.line} />
    </svg>
  );
}
