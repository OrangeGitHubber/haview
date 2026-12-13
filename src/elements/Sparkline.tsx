import { useHistory } from './useHistory';
import { GRAPH_H, GRAPH_W, graphPaths } from './graphPath';
import styles from './elements.module.css';

/** the small line under a sensor's value (its last `hours` hours) */
export function Sparkline({ entityId, hours = 24 }: { entityId: string; hours?: number }) {
  const { points } = useHistory(entityId, hours, true);
  const g = graphPaths(points);
  // keep the line's height while it loads, so the value doesn't jump
  return (
    <svg
      class={styles.tileSpark}
      viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {g && <path d={g.area} class={styles.graphArea} />}
      {g && <path d={g.line} class={styles.graphLine} />}
    </svg>
  );
}
