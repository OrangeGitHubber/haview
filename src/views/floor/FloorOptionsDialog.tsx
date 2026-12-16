import {
  settings,
  updateFloorOptions,
  updateSettings,
  type FloorOptions,
} from '../../lib/settings';
import type { AreaInfo } from '../../lib/ha/floors';
import { Modal } from '../../components/Modal';
import {
  CARD_DOMAINS,
  DEFAULT_MAX_CARDS,
  DEFAULT_MOTION_HOLD,
  MOTION_HOLD_CHOICES,
  DOMAIN_LABELS,
  hiddenAreas,
  orderedAreas,
} from './floorModel';
import opt from '../../components/options.module.css';
import styles from './floor.module.css';

const MAX_CHOICES = [4, 6, 8, 12, 0];

export function FloorOptionsDialog({
  floorId,
  title,
  areas,
  onClose,
}: {
  floorId: string;
  title: string;
  areas: AreaInfo[];
  onClose: () => void;
}) {
  const o: FloorOptions = settings.value.floorOptions[floorId] ?? {};
  const set = (patch: Partial<FloorOptions>) => updateFloorOptions(floorId, patch);
  const hidden = hiddenAreas(o, areas);
  const ordered = orderedAreas(o, areas);
  const domains = o.domains ?? CARD_DOMAINS;
  const max = o.maxCards ?? DEFAULT_MAX_CARDS;
  const style = o.style ?? 'rooms';
  const hold = o.motionHold ?? DEFAULT_MOTION_HOLD;
  const custom = (o.pinnedEntities?.length ?? 0) + (o.hiddenEntities?.length ?? 0);

  const move = (i: number, dir: -1 | 1) => {
    const ids = ordered.map((a) => a.area_id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    set({ areaOrder: ids });
  };
  const toggleArea = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set({ hiddenAreas: [...next] });
  };
  const toggleDomain = (d: string) => {
    const next = domains.includes(d) ? domains.filter((x) => x !== d) : [...domains, d];
    set({ domains: next });
  };

  return (
    <Modal onClose={onClose} maxWidth={480} label={`${title} options`}>
      <header class={opt.header}>
        <span>{title} options</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <section class={opt.sec}>
          <h3 class={opt.secTitle}>Layout</h3>
          <div class={opt.field}>
            <span class={opt.fieldLabel}>Areas show as</span>
            <span class={opt.seg}>
              {(
                [
                  ['rooms', 'Room cards'],
                  ['panels', 'Panels'],
                  ['groups', 'Groups (EnvView)'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  class={`${opt.segBtn}${style === v ? ` ${opt.segActive}` : ''}`}
                  onClick={() => set({ style: v })}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
          <p class={opt.dim}>
            Room cards: one card per area (add a photo from the room's page); tap to open the room.
            Panels: each area's controls right on the floor tab. Groups: EnvView's look, each area
            a group with what is going on at the right ("2 lights on · 1 open") and its cards as
            tiles.
          </p>
        </section>

        <section class={opt.sec}>
          <h3 class={opt.secTitle}>Areas</h3>
          <p class={opt.dim}>
            Untick to hide an area's card (it stays reachable from the line at the bottom of the
            page). Areas and floors themselves come from Home Assistant.
          </p>
          <ul class={styles.optList}>
            {ordered.map((a, i) => (
              <li key={a.area_id} class={styles.optRow}>
                <label class={styles.optLabel}>
                  <input
                    type="checkbox"
                    checked={!hidden.has(a.area_id)}
                    onChange={() => toggleArea(a.area_id)}
                  />
                  {a.name}
                </label>
                <span class={styles.arrows}>
                  <button
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`Move ${a.name} up`}
                  >
                    ▲
                  </button>
                  <button
                    onClick={() => move(i, 1)}
                    disabled={i === ordered.length - 1}
                    aria-label={`Move ${a.name} down`}
                  >
                    ▼
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section class={opt.sec}>
          <h3 class={opt.secTitle}>Controls in each room</h3>
          <div class={styles.domainGrid}>
            {Object.entries(DOMAIN_LABELS).map(([d, label]) => (
              <label key={d} class={styles.optLabel}>
                <input
                  type="checkbox"
                  checked={domains.includes(d)}
                  onChange={() => toggleDomain(d)}
                />
                {label}
              </label>
            ))}
          </div>
          {style !== 'rooms' && (
            <div class={opt.field}>
              <span class={opt.fieldLabel}>Cards per panel</span>
              <span class={opt.seg}>
                {MAX_CHOICES.map((n) => (
                  <button
                    key={n}
                    class={`${opt.segBtn}${max === n ? ` ${opt.segActive}` : ''}`}
                    onClick={() => set({ maxCards: n })}
                  >
                    {n === 0 ? 'All' : n}
                  </button>
                ))}
              </span>
            </div>
          )}
          <label class={styles.optLabel}>
            <input
              type="checkbox"
              checked={o.chips !== false}
              onChange={(e) => set({ chips: (e.target as HTMLInputElement).checked })}
            />
            Summary chips (lights on, temperature, motion, open doors, locks)
          </label>
          <div class={opt.field}>
            <span class={opt.fieldLabel}>Motion stays on</span>
            <span class={opt.seg}>
              {MOTION_HOLD_CHOICES.map((n) => (
                <button
                  key={n}
                  class={`${opt.segBtn}${hold === n ? ` ${opt.segActive}` : ''}`}
                  onClick={() => set({ motionHold: n })}
                >
                  {n === 0 ? 'Live' : n < 60 ? `${n} s` : `${n / 60} min`}
                </button>
              ))}
            </span>
          </div>
          <p class={opt.dim}>
            Motion sensors and cameras (motion, person, vehicle, animal) make a room glow while
            they see movement. Cameras report each movement for about 10–25 seconds; the room
            keeps a softer glow for the time chosen here after that.
          </p>
          <p class={opt.dim}>
            To pick individual devices, open a room and use <strong>Choose cards</strong>.
            {custom > 0 && ` ${custom} device choice${custom > 1 ? 's' : ''} made so far.`}
          </p>
        </section>

        <section class={opt.sec}>
          <button
            class={opt.linkBtn}
            onClick={() => {
              if (!confirm(`Reset all ${title} options, including chosen cards?`)) return;
              const all = { ...settings.peek().floorOptions };
              delete all[floorId];
              updateSettings({ floorOptions: all });
            }}
          >
            Reset this floor to defaults
          </button>
        </section>
      </div>
    </Modal>
  );
}
