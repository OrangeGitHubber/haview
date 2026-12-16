import { Fragment } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { useEntity } from '../lib/ha/entities';
import { callSvc } from '../lib/ha/service';
import { displayName } from '../lib/names';
import { alertActive, alertReason, type AlertItem } from '../elements/alertRules';
import { stateTone } from '../elements/EntityCard';
import { DevicePopup } from '../elements/DevicePopup';
import styles from './attentionBar.module.css';

interface Act {
  label: string;
  run: () => void;
  /** closing a garage or gate asks for a second tap */
  confirm?: string;
}

/** what one tap can put right: lock it, close it, turn it off */
function fixFor(e: HassEntity, name: string): Act | null {
  const id = e.entity_id;
  const domain = id.split('.')[0];
  if (domain === 'lock' && e.state !== 'locked' && e.state !== 'locking')
    return {
      label: `Lock ${name}`,
      run: () => callSvc('lock', 'lock', undefined, { entity_id: id }),
    };
  if (domain === 'cover' && (e.state === 'open' || e.state === 'opening'))
    return {
      label: `Close ${name}`,
      confirm: `Tap again to close`,
      run: () => callSvc('cover', 'close_cover', undefined, { entity_id: id }),
    };
  if (['light', 'switch', 'input_boolean', 'fan'].includes(domain) && e.state === 'on')
    return {
      label: `Turn off ${name}`,
      run: () => callSvc('homeassistant', 'turn_off', undefined, { entity_id: id }),
    };
  return null;
}

function FixButton({ act }: { act: Act }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      class={`${styles.fix}${armed ? ` ${styles.armed}` : ''}`}
      onClick={() => {
        if (act.confirm && !armed) return setArmed(true);
        setArmed(false);
        act.run();
      }}
    >
      {armed && act.confirm ? act.confirm : act.label}
    </button>
  );
}

/**
 * EnvView's attention bar (Settings → Header → Alerts as → Attention bar):
 * every alert rule that holds right now in one line, "2 need a look ·
 * Garage door Open · Back door Unlocked", with buttons that put it right
 * (Lock, Close, Turn off). Tap a name for the device. Red while any of them
 * is an alert colour, else the accent.
 */
export function AttentionBar({ items, class: cls }: { items: AlertItem[]; class?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const active: { it: AlertItem; e: HassEntity }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    // useEntity is a plain signal getter (not a hook), safe in a loop
    const e = useEntity(it.entityId).value;
    if (!e || !alertActive(e, it) || seen.has(it.entityId)) continue;
    seen.add(it.entityId);
    active.push({ it, e });
  }
  if (!active.length)
    return open ? <DevicePopup entityId={open} onClose={() => setOpen(null)} /> : null;
  const red = active.some(({ e }) => {
    const t = stateTone(e);
    return t === 'alert' || t === null || t === 'off';
  });
  const fixes = active
    .map(({ e }) => fixFor(e, displayName(e, e.entity_id)))
    .filter((a): a is Act => a !== null);
  return (
    <div
      class={`${styles.bar}${cls ? ` ${cls}` : ''}`}
      data-tone={red ? 'alert' : 'info'}
      role="status"
    >
      <strong class={styles.count}>
        {active.length} need{active.length === 1 ? 's' : ''} a look
      </strong>
      <span class={styles.list}>
        {active.map(({ it, e }, i) => (
          <Fragment key={it.id}>
            {i > 0 && <span class={styles.sep}>·</span>}
            <button type="button" class={styles.item} onClick={() => setOpen(it.entityId)}>
              {displayName(e, it.entityId)} <span class={styles.why}>{alertReason(e, it)}</span>
            </button>
          </Fragment>
        ))}
      </span>
      {fixes.length > 0 && (
        <span class={styles.fixes}>
          {fixes.map((a) => (
            <FixButton key={a.label} act={a} />
          ))}
        </span>
      )}
      {open && <DevicePopup entityId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
