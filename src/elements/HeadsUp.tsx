import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { HousePills, useWetItems } from '../components/HousePills';
import { MdiIcon } from '../components/MdiIcon';
import { headsUpShows, pickPills, ruleKey, type HeadsUpOptions } from '../lib/pills';
import { settings } from '../lib/settings';
import { headerAlerts } from '../lib/sharedPills';
import { TitleIcon } from './TitleIcon';
import el from './elements.module.css';
import styles from './headsUp.module.css';

/**
 * Heads-up: the header's pills in a card of their own, the ones picked in its
 * settings. The same pills with the same popups, only for what needs a look
 * now; when nothing does, it says so.
 */
export default function HeadsUp({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as HeadsUpOptions;
  const tile = useTile();
  const want = (key: string) => headsUpShows(o, key);
  const rules = headerAlerts.value.filter((a) => want(ruleKey(a.id)));
  const wet = useWetItems(rules);
  return (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={el.graphHead}>
        <span class={el.titleRow}>
          <TitleIcon name="bell" />
          <span class={`${el.name} card-title`} data-fit-ignore>
            {o.title?.trim() || 'Heads-up'}
          </span>
        </span>
      </div>
      {/* stays truly empty while there is nothing to show: the CSS then
          shows the line below it */}
      <div class={styles.pills} inert={editing}>
        <HousePills
          h={pickPills(settings.value.header, want, true)}
          rules={rules}
          wet={want('water') ? wet : []}
          quiet={false}
        />
      </div>
      <div class={styles.calm}>
        <MdiIcon names={['mdi:check-circle-outline']} />
        All quiet
      </div>
    </div>
  );
}
