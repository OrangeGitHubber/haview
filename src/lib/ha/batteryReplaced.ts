import { callService } from 'home-assistant-js-websocket';
import { getConnection } from './connection';
import { useEntity } from './entities';

/**
 * "Did you just replace this battery?" questions, from Home Assistant.
 *
 * HA's package packages/battery_replaced.yaml (docs/battery-replaced.md)
 * keeps sensor.battery_replaced_questions: each time Battery Notes sees a
 * device's battery jump up (battery_notes_battery_increased), the device is
 * added to its `pending` attribute. It leaves the list when its Battery Notes
 * "Battery replaced" button is pressed (here or in HA) or when it is
 * dismissed with script.battery_replaced_dismiss. haview only reads the
 * sensor and presses the button / runs the script.
 */
export const QUESTIONS_SENSOR = 'sensor.battery_replaced_questions';
export const DISMISS_SCRIPT = 'battery_replaced_dismiss';

export interface ReplacedQuestion {
  /** device id, or the source entity id for an entity-only battery note */
  key: string;
  deviceId: string;
  sourceEntityId: string;
  name: string;
  area: string;
  /** "4× AA" */
  batteryType: string;
  level: number | null;
  previous: number | null;
  /** the device's Battery Notes "Battery replaced" button ('' = none) */
  button: string;
  /** when HA saw the jump */
  at: Date | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseQuestions(pending: unknown): ReplacedQuestion[] {
  if (!Array.isArray(pending)) return [];
  return pending
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && !!str(p.key))
    .map((p) => {
      const at = str(p.at) ? new Date(str(p.at)) : null;
      return {
        key: str(p.key),
        deviceId: str(p.device_id),
        sourceEntityId: str(p.source_entity_id),
        name: str(p.name) || str(p.key),
        area: str(p.area),
        batteryType: str(p.battery_type),
        level: num(p.level),
        previous: num(p.previous),
        button: /^button\.[a-z0-9_]+$/.test(str(p.button)) ? str(p.button) : '',
        at: at && !Number.isNaN(at.getTime()) ? at : null,
      };
    });
}

/** the open questions ([] when HA has no such sensor) */
export function useReplacedQuestions(): ReplacedQuestion[] {
  const s = useEntity(QUESTIONS_SENSOR).value;
  return s ? parseQuestions(s.attributes.pending) : [];
}

/**
 * "Yes": press the device's own Battery replaced button, exactly as pressing
 * it in HA (sets today's date and fires battery_notes_battery_replaced,
 * which also clears the question). An entity-only note has no device
 * button: Battery Notes' set_battery_replaced action does the same.
 */
export async function confirmReplaced(q: ReplacedQuestion): Promise<void> {
  const conn = await getConnection();
  if (q.button) {
    await callService(conn, 'button', 'press', undefined, { entity_id: q.button });
  } else if (q.deviceId) {
    await callService(conn, 'battery_notes', 'set_battery_replaced', { device_id: q.deviceId });
  } else {
    await callService(conn, 'battery_notes', 'set_battery_replaced', {
      source_entity_id: q.sourceEntityId,
    });
  }
}

/** "No": drop the question without touching Battery Notes */
export async function dismissQuestion(q: ReplacedQuestion): Promise<void> {
  const conn = await getConnection();
  await callService(conn, 'script', DISMISS_SCRIPT, { key: q.key });
}
