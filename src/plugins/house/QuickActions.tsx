import { useEffect, useState } from 'preact/hooks';
import { MdiIcon } from '../../components/MdiIcon';
import { useCountedLights } from '../../components/HousePills';
import { can, doingOf } from '../../elements/vacuumModel';
import { useEntitiesByDomain, useEntity } from '../../lib/ha/entities';
import { callSvc } from '../../lib/ha/service';
import { LIGHT_SERVICE_DOMAIN } from '../../lib/lightish';
import { displayName } from '../../lib/names';
import { settings } from '../../lib/settings';
import { houseOptions } from './options';
import styles from './house.module.css';

/**
 * Large buttons under the house for what you do to all of it at once: every
 * light off, the robots out or home, the locks, and scripts or scenes picked
 * in the settings. A button says how many things it will touch and rests when
 * there is nothing to do. What can surprise someone in another room (lights,
 * robots starting, scripts) needs a second tap.
 */

const SURE_MS = 4000;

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
          icon="mdi:lightbulb-group-off"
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
            icon="mdi:robot-vacuum"
            label="Clean"
            note={ready.length ? count(ready.length, 'robot') : 'None ready'}
            sure={sure === 'clean'}
            disabled={!ready.length}
            onTap={() => tap('clean', true, () => void callSvc('vacuum', 'start', undefined, { entity_id: ready }))}
          />
          <Action
            icon="mdi:home-import-outline"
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
          icon="mdi:lock"
          label="Lock"
          note={open.length ? `${open.length} unlocked` : lost ? `${lost} offline` : 'Locked'}
          disabled={!open.length}
          onTap={() => tap('lock', false, () => void callSvc('lock', 'lock', undefined, { entity_id: open }))}
        />
      )}
      {o.extra.map(({ id, name }) => (
        <Extra
          key={id}
          id={id}
          name={name.trim()}
          sure={sure === id}
          onTap={() => tap(id, true, () => void callSvc(id.split('.')[0], 'turn_on', undefined, { entity_id: id }))}
        />
      ))}
    </div>
  );
}

function Extra({ id, name, sure, onTap }: { id: string; name: string; sure: boolean; onTap: () => void }) {
  const e = useEntity(id).value;
  const off = !e || e.state === 'unavailable';
  const own = e?.attributes.icon;
  const label = name || displayName(e, id);
  return (
    <Action
      icon={typeof own === 'string' ? own : /night|bed ?time/i.test(label) ? 'mdi:weather-night' : id.startsWith('scene.') ? 'mdi:palette' : 'mdi:script-text-outline'}
      label={label}
      note={off ? 'Offline' : id.startsWith('script.') && e.state === 'on' ? 'Running' : ''}
      sure={sure}
      disabled={off}
      onTap={onTap}
    />
  );
}

function Action({
  icon,
  label,
  note,
  sure = false,
  disabled,
  onTap,
}: {
  icon: string;
  label: string;
  note: string;
  sure?: boolean;
  disabled: boolean;
  onTap: () => void;
}) {
  return (
    <button type="button" class={styles.action} data-sure={(sure && !disabled) || undefined} disabled={disabled} onClick={onTap}>
      <MdiIcon names={[icon]} />
      <span class={styles.actionName}>{label}</span>
      <span class={styles.actionNote} aria-live="polite">
        {sure && !disabled ? 'Tap again' : note || '\u00a0'}
      </span>
    </button>
  );
}
