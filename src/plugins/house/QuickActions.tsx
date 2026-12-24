import { useEffect, useState } from 'preact/hooks';
import { MdiIcon } from '../../components/MdiIcon';
import { useCountedLights } from '../../components/HousePills';
import { Action, StartAction, SURE_MS } from '../../elements/ActionButton';
import { can, doingOf } from '../../elements/vacuumModel';
import { useEntitiesByDomain } from '../../lib/ha/entities';
import { callSvc } from '../../lib/ha/service';
import { LIGHT_SERVICE_DOMAIN } from '../../lib/lightish';
import { settings } from '../../lib/settings';
import { houseOptions } from './options';
import styles from './house.module.css';

/**
 * Large buttons under the house for what you do to all of it at once: every
 * light off, the robots out or home, the locks, and scenes, scripts or
 * automations picked in the settings. A button says how many things it will touch and rests when
 * there is nothing to do. What can surprise someone in another room (lights,
 * robots starting, scripts) needs a second tap.
 */

const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function QuickActions() {
  const o = houseOptions();
  const lights = useCountedLights(settings.value.header);
  const vacuums = useEntitiesByDomain('vacuum').value;
  const locks = useEntitiesByDomain('lock').value;
  const [sure, setSure] = useState<string | null>(null);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(null), SURE_MS);
    return () => clearTimeout(t);
  }, [sure]);

  const on = lights.filter((l) => l.state === 'on').map((l) => l.entity_id);
  // one that needs help, is offline or already out is left alone
  const ready = vacuums
    .filter((v) => can(v, 'start') && ['docked', 'charging', 'idle', 'paused'].includes(doingOf(v)))
    .map((v) => v.entity_id);
  const out = vacuums
    .filter((v) => can(v, 'home') && ['cleaning', 'paused', 'idle'].includes(doingOf(v)))
    .map((v) => v.entity_id);
  const open = locks.filter((l) => l.state === 'unlocked').map((l) => l.entity_id);
  const lost = locks.filter((l) => l.state === 'unavailable' || l.state === 'unknown').length;

  const tap = (id: string, ask: boolean, run: () => void) => {
    if (ask && sure !== id) return setSure(id);
    setSure(null);
    run();
  };

  return (
    <div class={styles.quick} role="group" aria-label="Whole house">
      {lights.length > 0 && (
        <Action
          icon={<MdiIcon names={['mdi:lightbulb-group-off']} />}
          label="Lights off"
          note={on.length ? `${on.length} on` : 'All off'}
          sure={sure === 'lights'}
          disabled={!on.length}
          onTap={() =>
            tap('lights', true, () => void callSvc(LIGHT_SERVICE_DOMAIN, 'turn_off', undefined, { entity_id: on }))
          }
        />
      )}
      {vacuums.length > 0 && (
        <>
          <Action
            icon={<MdiIcon names={['mdi:robot-vacuum']} />}
            label="Clean"
            note={ready.length ? count(ready.length, 'robot') : 'None ready'}
            sure={sure === 'clean'}
            disabled={!ready.length}
            onTap={() => tap('clean', true, () => void callSvc('vacuum', 'start', undefined, { entity_id: ready }))}
          />
          <Action
            icon={<MdiIcon names={['mdi:home-import-outline']} />}
            label="Dock"
            note={out.length ? `${count(out.length, 'robot')} out` : 'None out'}
            disabled={!out.length}
            onTap={() =>
              tap('dock', false, () => void callSvc('vacuum', 'return_to_base', undefined, { entity_id: out }))
            }
          />
        </>
      )}
      {locks.length > 0 && (
        <Action
          icon={<MdiIcon names={['mdi:lock']} />}
          label="Lock"
          note={open.length ? `${open.length} unlocked` : lost ? `${lost} offline` : 'Locked'}
          disabled={!open.length}
          onTap={() => tap('lock', false, () => void callSvc('lock', 'lock', undefined, { entity_id: open }))}
        />
      )}
      {o.extra.map((b) => (
        <StartAction key={b.id} button={b} />
      ))}
    </div>
  );
}
