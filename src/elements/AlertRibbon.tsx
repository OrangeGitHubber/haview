import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { useState } from 'preact/hooks';
import { entityIcon, stateText, stateTone } from './EntityCard';
import { EntityDetailsModal } from './EntityDetailsModal';
import { MdiIcon } from '../components/MdiIcon';
import { displayName } from '../lib/names';
import { fontScaleOf } from '../lib/fontSizePresets';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import styles from './elements.module.css';

export type AlertOp = 'on' | 'off' | 'gt' | 'lt' | 'eq' | 'ne';

export interface AlertItem {
  id: string;
  entityId: string;
  op: AlertOp;
  /** comparison value for gt/lt/eq/ne */
  value?: string;
}

export interface AlertRibbonOptions {
  title?: string;
  items?: AlertItem[];
  /** card size in px (user-controlled) */
  cardWidth?: number;
  cardHeight?: number;
  /** legacy S/M/L preset, mapped to px for older configs */
  cardSize?: 's' | 'm' | 'l';
  /** text-size multiplier (percent, 50–200; 100 = default), passed to the
      entity cards shown in the ribbon */
  fontScale?: number;
}

const LEGACY_SIZES: Record<string, { w: number; h: number }> = {
  s: { w: 150, h: 64 },
  m: { w: 200, h: 90 },
  l: { w: 260, h: 120 },
};

export const DEFAULT_ALERT_CARD = { w: 200, h: 90 };

export function alertCardSize(o: AlertRibbonOptions): { w: number; h: number } {
  const legacy = o.cardSize ? LEGACY_SIZES[o.cardSize] : undefined;
  return {
    w: typeof o.cardWidth === 'number' ? o.cardWidth : (legacy?.w ?? DEFAULT_ALERT_CARD.w),
    h: typeof o.cardHeight === 'number' ? o.cardHeight : (legacy?.h ?? DEFAULT_ALERT_CARD.h),
  };
}

export function alertActive(entity: HassEntity, it: AlertItem): boolean {
  const s = entity.state;
  if (s === 'unavailable' || s === 'unknown') return false;
  switch (it.op) {
    case 'on':
      return s === 'on';
    case 'off':
      return s === 'off';
    case 'gt': {
      const a = Number(s);
      const b = Number(it.value);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case 'lt': {
      const a = Number(s);
      const b = Number(it.value);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    case 'eq':
      return s.toLowerCase() === String(it.value ?? '').trim().toLowerCase();
    case 'ne':
      return s.toLowerCase() !== String(it.value ?? '').trim().toLowerCase();
  }
}

export function opLabel(it: AlertItem): string {
  switch (it.op) {
    case 'on':
      return 'is on';
    case 'off':
      return 'is off';
    case 'gt':
      return `> ${it.value ?? '?'}`;
    case 'lt':
      return `< ${it.value ?? '?'}`;
    case 'eq':
      return `= ${it.value ?? '?'}`;
    case 'ne':
      return `≠ ${it.value ?? '?'}`;
  }
}

/** Why an alert is showing, in words: "Open", "63.1 °F · over 60". */
export function alertReason(entity: HassEntity, it: AlertItem): string {
  const now = stateText(entity);
  const unit = entity.attributes.unit_of_measurement;
  // repeat short units (°F, %, W) after the limit, not words ("watching")
  const shortUnit = typeof unit === 'string' && unit && unit.length <= 4 ? ` ${unit}` : '';
  const limit = `${it.value ?? ''}${shortUnit}`.trim();
  // "over 0" just means "any", which the reading already says
  if ((it.op === 'gt' || it.op === 'lt') && Number(it.value) === 0) return now;
  switch (it.op) {
    case 'gt':
      return `${now} · over ${limit}`;
    case 'lt':
      return `${now} · under ${limit}`;
    case 'ne':
      return `${now} · not ${it.value ?? ''}`.trim();
    default:
      return now;
  }
}

/**
 * One triggered alert: icon, name and the reason, laid out to fit a short
 * card (the full entity card stacks name over icon + value, which a 64 px
 * alert card cut off). Tap for the entity's details.
 */
function AlertChip({ item }: { item: AlertItem }) {
  const [details, setDetails] = useState(false);
  const entity = useEntity(item.entityId).value;
  if (!entity) return null;
  const tone = stateTone(entity);
  const icon = entityIcon(entity);
  const name = displayName(entity, item.entityId);
  const reason = alertReason(entity, item);
  return (
    <>
      <button
        type="button"
        class={`${styles.card} ${styles.alertChip}`}
        data-tone={tone && tone !== 'off' ? tone : 'alert'}
        style={{ '--tone': `var(--tone-${tone && tone !== 'off' ? tone : 'alert'})` }}
        onClick={() => setDetails(true)}
        title={`${name}: ${reason}`}
      >
        <span class={styles.alertIcon}>
          <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
        </span>
        <span class={styles.alertText}>
          <span class={styles.alertName}>{name}</span>
          <span class={styles.alertWhy}>{reason}</span>
        </span>
      </button>
      {details && <EntityDetailsModal entityId={item.entityId} onClose={() => setDetails(false)} />}
    </>
  );
}

/**
 * Shows alert chips ONLY while their "display if…" condition holds
 * (e.g. door open, temperature above a threshold). Quiet when all clear.
 */
export default function AlertRibbon({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as AlertRibbonOptions;
  const items = Array.isArray(o.items) ? o.items : [];
  const title = o.title?.trim() || 'Alerts';
  const size = alertCardSize(o);
  const cardScale = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;
  // Tiles layout: the alert cards are sized from the tile cell (CSS), not px
  const tile = useTile();

  // useEntity is a plain signal getter (not a hook), safe in a loop
  const active = items.filter((it) => {
    const entity = useEntity(it.entityId).value;
    return entity !== undefined && alertActive(entity, it);
  });

  // when nothing is triggered, the ribbon is fully invisible in normal use
  // (no card at all); the title + placeholder only appear in page edit mode
  // so it stays findable
  if (active.length === 0) {
    if (!editing) return null;
    return (
      <div
        class={`${styles.card} ${styles.alertRibbon}`}
        style={cardScale}
        data-tile={tile ?? undefined}
      >
        <div class={styles.graphHead}>
          <span class={`${styles.name} card-title`}>{title}</span>
        </div>
        <span class={styles.alertClear}>
          {items.length === 0 ? 'No alert rules — tap to configure.' : 'All clear ✓'}
        </span>
      </div>
    );
  }

  return (
    <div
        class={`${styles.card} ${styles.alertRibbon}`}
        style={cardScale}
        data-tile={tile ?? undefined}
      >
      <div class={styles.graphHead}>
        <span class={`${styles.name} card-title`}>{title}</span>
      </div>
      <div class={styles.alertRow}>
        {active.map((it) => (
          <div
            key={it.id}
            class={styles.alertItem}
            // sized in rem, not px, so the cards grow with the responsive root
            // font (clamp(16px,0.8vw,34px) * uiScale) exactly like the entity
            // text inside them. On a big/high-res TV the root font scales up
            // ~2x; fixed-px cards stayed 64px while their content doubled, so
            // it overflowed and got clipped ("severely cut off"). rem keeps the
            // card-to-content ratio constant at every display size, and is a
            // no-op on normal screens where the root font sits at its 16px min.
            // the chip may grow up to twice the set width so the name fits
            style={
              tile
                ? undefined
                : {
                    minWidth: `${size.w / 16}rem`,
                    maxWidth: `${(size.w * 2) / 16}rem`,
                    height: `${size.h / 16}rem`,
                  }
            }
          >
            <AlertChip item={it} />
          </div>
        ))}
      </div>
    </div>
  );
}
