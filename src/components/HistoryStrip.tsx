import { useEntity } from '../lib/ha/entities';
import { stripBlocks, stripKindOf, useStripHistory } from '../lib/ha/stripHistory';

/**
 * EnvView's 24-hour strip: one block per hour (or half hour when big), lit
 * where the entity was on, open, unlocked, moving… Nothing for entities
 * without an on/off-like state (plain readings).
 */
export function HistoryStrip({
  entityId,
  big = false,
  class: cls,
}: {
  entityId: string;
  big?: boolean;
  class?: string;
}) {
  const entity = useEntity(entityId).value;
  const has = !!entity && stripKindOf(entity) !== null;
  const changes = useStripHistory(has ? entityId : null);
  if (!has) return null;
  const blocks = stripBlocks(changes, entity, big ? 48 : 24);
  return (
    <span class={`hv-strip${big ? ' hv-strip-big' : ''}${cls ? ` ${cls}` : ''}`} aria-hidden="true">
      {blocks.map((k, i) => (
        <span key={i} data-k={k ?? undefined} />
      ))}
    </span>
  );
}
