import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { startButtons } from '../lib/startButtons';
import { StartAction } from './ActionButton';
import { TitleIcon } from './TitleIcon';
import el from './elements.module.css';
import styles from './actionButton.module.css';

export interface ActionButtonsOptions {
  title?: string;
  buttons?: unknown;
}

/** Action buttons: scenes, scripts and automations to start from the wall */
export default function ActionButtons({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as ActionButtonsOptions;
  const tile = useTile();
  const buttons = startButtons(o.buttons);
  return (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={el.graphHead}>
        <span class={el.titleRow}>
          <TitleIcon name="bolt" />
          <span class={`${el.name} card-title`} data-fit-ignore>
            {o.title?.trim() || 'Actions'}
          </span>
        </span>
      </div>
      {buttons.length ? (
        <div class={styles.grid} inert={editing}>
          {buttons.map((b) => (
            <StartAction key={b.id} button={b} />
          ))}
        </div>
      ) : (
        <p class={styles.empty}>No buttons yet. Add scenes, scripts or automations in this card's settings.</p>
      )}
    </div>
  );
}
