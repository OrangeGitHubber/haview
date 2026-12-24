import { callSvc } from './ha/service';

/** a button that starts something Home Assistant already knows how to do */
export interface StartButton {
  /** a scene, script or automation */
  id: string;
  /** what the button says; '' = the name it has everywhere */
  name: string;
  /** one of the page icons (lib/icons); '' = Home Assistant's, or one that fits */
  icon: string;
  /** starts on the first tap instead of asking for a second one */
  once: boolean;
}

const STARTS = /^(scene|script|automation)\./;
export const canStart = (id: string): boolean => STARTS.test(id);

/** a stored list of buttons; a bare id is a button with nothing of its own */
export function startButtons(raw: unknown): StartButton[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((x): StartButton[] => {
    const b = typeof x === 'string' ? { id: x } : ((x ?? {}) as Partial<StartButton>);
    if (typeof b.id !== 'string' || !canStart(b.id) || seen.has(b.id)) return [];
    seen.add(b.id);
    return [
      {
        id: b.id,
        name: typeof b.name === 'string' ? b.name : '',
        icon: typeof b.icon === 'string' ? b.icon : '',
        once: b.once === true,
      },
    ];
  });
}

/** An automation runs what it does without its trigger and its conditions,
    the same as Home Assistant's own "Run actions". */
export const start = (id: string): Promise<void> =>
  callSvc(id.split('.')[0], id.startsWith('automation.') ? 'trigger' : 'turn_on', undefined, {
    entity_id: id,
  });
