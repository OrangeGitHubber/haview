import { useState } from 'preact/hooks';
import { CheckItem } from '../components/OptionsDialog';
import { MdiIcon } from '../components/MdiIcon';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { canStart, type StartButton } from '../lib/startButtons';
import { IconPickerModal } from '../views/settings/IconPickerModal';
import { StartIcon } from './ActionButton';
import { EntityChooser } from './EntityChooser';
import opt from '../components/options.module.css';
import styles from './actionButton.module.css';

/** the list of buttons, for the Action buttons card and the House page */
export function StartButtonsEditor({
  buttons,
  onChange,
}: {
  buttons: StartButton[];
  onChange: (next: StartButton[]) => void;
}) {
  const put = (i: number, patch: Partial<StartButton>) =>
    onChange(buttons.map((b, k) => (k === i ? { ...b, ...patch } : b)));
  return (
    <>
      {buttons.map((b, i) => (
        <One
          key={b.id}
          button={b}
          onPatch={(patch) => put(i, patch)}
          onUp={
            i > 0
              ? () => onChange([...buttons.slice(0, i - 1), b, buttons[i - 1], ...buttons.slice(i + 1)])
              : undefined
          }
          onRemove={() => onChange(buttons.filter((_, k) => k !== i))}
        />
      ))}
      <EntityChooser
        key={buttons.length}
        current=""
        emptyLabel="Add a button"
        startClosed
        filter={(en) => canStart(en.entity_id) && !buttons.some((b) => b.id === en.entity_id)}
        onPick={(id) => onChange([...buttons, { id, name: '', icon: '', once: false }])}
      />
    </>
  );
}

const KIND: Record<string, string> = {
  scene: 'Scene',
  script: 'Script',
  automation: 'Automation: runs without its trigger and conditions',
};

function One({
  button,
  onPatch,
  onUp,
  onRemove,
}: {
  button: StartButton;
  onPatch: (patch: Partial<StartButton>) => void;
  onUp?: () => void;
  onRemove: () => void;
}) {
  const [icons, setIcons] = useState(false);
  const entity = useEntity(button.id).value;
  const name = displayName(entity, button.id);
  return (
    <div class={styles.pick} role="group" aria-label={name}>
      <span class={styles.pickName}>
        {name} · {KIND[button.id.split('.')[0]]}
      </span>
      <button
        type="button"
        class={`${opt.segBtn} ${styles.pickIcon}`}
        aria-label={`Change the icon of ${name}`}
        onClick={() => setIcons(true)}
      >
        <StartIcon button={button} label={button.name.trim() || name} entity={entity} />
      </button>
      <input
        type="text"
        value={button.name}
        placeholder="Name on the button"
        aria-label={`Name on the button of ${name}`}
        maxLength={24}
        onInput={(e) => onPatch({ name: (e.target as HTMLInputElement).value })}
      />
      <span class={styles.pickMoves}>
        {onUp && (
          <button type="button" class={opt.segBtn} onClick={onUp} aria-label={`Move ${name} up`}>
            ↑
          </button>
        )}
        <button type="button" class={`${opt.segBtn} ${styles.pickIcon}`} onClick={onRemove} aria-label={`Remove ${name}`}>
          <MdiIcon names={['mdi:trash-can-outline']} />
        </button>
      </span>
      <div class={styles.pickOnce}>
        <CheckItem
          checked={button.once}
          onChange={(once) => onPatch({ once })}
          label="Start on the first tap"
        />
      </div>
      {icons && (
        <IconPickerModal
          current={button.icon}
          onPick={(icon) => onPatch({ icon })}
          onClose={() => setIcons(false)}
        />
      )}
    </div>
  );
}
