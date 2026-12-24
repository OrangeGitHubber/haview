import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { MdiIcon } from '../components/MdiIcon';
import { minuteTick } from '../lib/clock';
import { fmtTime, startOfDay } from '../lib/datetime';
import { useEntity } from '../lib/ha/entities';
import { iconPath } from '../lib/icons';
import { displayName } from '../lib/names';
import { start, type StartButton } from '../lib/startButtons';
import styles from './actionButton.module.css';

export const SURE_MS = 4000;

/** a large button: icon, what it does, and a line about how things are */
export function Action({
  icon,
  label,
  note,
  sure = false,
  disabled,
  onTap,
}: {
  icon: ComponentChildren;
  label: string;
  note: string;
  /** waiting for the second tap */
  sure?: boolean;
  disabled: boolean;
  onTap: () => void;
}) {
  return (
    <button
      type="button"
      class={styles.action}
      data-sure={(sure && !disabled) || undefined}
      disabled={disabled}
      onClick={onTap}
      title={label}
    >
      {icon}
      <span class={styles.actionName}>{label}</span>
      <span class={styles.actionNote} aria-live="polite">
        {sure && !disabled ? 'Tap again' : note || '\u00a0'}
      </span>
    </button>
  );
}

function fitting(id: string, label: string): string {
  if (/night|bed ?time/i.test(label)) return 'mdi:weather-night';
  if (/cinema|movie|film/i.test(label)) return 'mdi:movie-open';
  if (/morning|wake/i.test(label)) return 'mdi:weather-sunset-up';
  if (/lock/i.test(label)) return 'mdi:lock';
  return id.startsWith('scene.')
    ? 'mdi:palette'
    : id.startsWith('automation.')
      ? 'mdi:robot'
      : 'mdi:script-text-outline';
}

export function StartIcon({ button, label, entity }: { button: StartButton; label: string; entity?: HassEntity }) {
  if (button.icon)
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={iconPath(button.icon)} fill="currentColor" />
      </svg>
    );
  const own = entity?.attributes.icon;
  return <MdiIcon names={[typeof own === 'string' ? own : '', fitting(button.id, label)].filter(Boolean)} />;
}

const running = (e: HassEntity) =>
  e.entity_id.startsWith('scene.')
    ? false
    : Number(e.attributes.current) > 0 || (e.entity_id.startsWith('script.') && e.state === 'on');

/** when it last ran, whoever started it: a scene keeps that in its state */
function lastRun(e: HassEntity): string {
  const at = new Date(String(e.entity_id.startsWith('scene.') ? e.state : e.attributes.last_triggered));
  return at.getTime() >= startOfDay().getTime() ? `Ran ${fmtTime(at, { hour: 'numeric', minute: '2-digit' })}` : '';
}

/** the button of one scene, script or automation */
export function StartAction({ button }: { button: StartButton }) {
  const e = useEntity(button.id).value;
  void minuteTick.value; // "Ran 9:12 PM" goes away after midnight
  const [stage, setStage] = useState<'' | 'sure' | 'started'>('');
  useEffect(() => {
    if (!stage) return;
    const t = setTimeout(() => setStage(''), SURE_MS);
    return () => clearTimeout(t);
  }, [stage]);
  const label = button.name.trim() || displayName(e, button.id);
  const off = !e || e.state === 'unavailable';
  return (
    <Action
      icon={<StartIcon button={button} label={label} entity={e} />}
      label={label}
      note={off ? 'Offline' : running(e) ? 'Running' : stage === 'started' ? 'Started' : lastRun(e)}
      sure={stage === 'sure'}
      // no second start while the first tap is still being answered
      disabled={off || stage === 'started'}
      onTap={() => {
        if (!button.once && stage !== 'sure') return setStage('sure');
        setStage('started');
        void start(button.id);
      }}
    />
  );
}
