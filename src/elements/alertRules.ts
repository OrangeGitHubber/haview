import type { HassEntity } from '../lib/types';
import { stateText } from './EntityCard';

export type AlertOp = 'on' | 'off' | 'gt' | 'lt' | 'eq' | 'ne';

export interface AlertItem {
  id: string;
  entityId: string;
  op: AlertOp;
  /** comparison value for gt/lt/eq/ne */
  value?: string;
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
      return (
        s.toLowerCase() ===
        String(it.value ?? '')
          .trim()
          .toLowerCase()
      );
    case 'ne':
      return (
        s.toLowerCase() !==
        String(it.value ?? '')
          .trim()
          .toLowerCase()
      );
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
