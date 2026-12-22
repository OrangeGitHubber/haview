import { OptionsDialog, Section, Field, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import type { EditorProps } from './domainOptionsEditor';
import { EnergyTree } from './EnergyTree';
import { GRAPH_WINDOWS } from './GraphCard';
import { useMeters, type EnergyUseOptions } from './energyMeters';
import opt from '../components/options.module.css';
import styles from './energyUse.module.css';

/**
 * Energy use settings: the metered devices as a tree (what gets its power
 * through what, so nothing is counted twice) and which of them show at all.
 * Device names come from Home Assistant; rename them there.
 */
export default function EnergyUseOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as EnergyUseOptions;
  const { meters, error } = useMeters();
  const hidden = new Set(o.hidden ?? []);
  const set = (patch: Partial<EnergyUseOptions>) => updateElementOptions(pageId, element.id, patch);

  const setShown = (key: string, on: boolean) => {
    const next = new Set(hidden);
    if (on) next.delete(key);
    else next.add(key);
    set({ hidden: [...next] });
  };

  const seg = (on: boolean) => `${opt.segBtn}${on ? ` ${opt.segActive}` : ''}`;

  return (
    <OptionsDialog
      title="Energy use settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={640}
    >
      <Section title="What to show">
        <Field label="Show">
          <div class={opt.seg}>
            <button class={seg(o.view === 'now')} onClick={() => set({ view: 'now' })}>
              Now (W)
            </button>
            <button class={seg(o.view !== 'now')} onClick={() => set({ view: 'today' })}>
              Last 24 h (kWh)
            </button>
          </div>
        </Field>
        <Field label="Unmetered rest of a parent">
          <div class={opt.seg}>
            <button class={seg(o.showOther !== false)} onClick={() => set({ showOther: true })}>
              Show as "Other"
            </button>
            <button class={seg(o.showOther === false)} onClick={() => set({ showOther: false })}>
              Hide
            </button>
          </div>
        </Field>
        <Field label="Devices using nothing">
          <div class={opt.seg}>
            <button class={seg(!o.hideIdle)} onClick={() => set({ hideIdle: false })}>
              Show
            </button>
            <button class={seg(!!o.hideIdle)} onClick={() => set({ hideIdle: true })}>
              Hide
            </button>
          </div>
        </Field>
        <Field label="Tile shows">
          <div class={opt.seg}>
            <button class={seg((o.body ?? 'flow') === 'flow')} onClick={() => set({ body: 'flow' })}>
              Flow
            </button>
            <button class={seg(o.body === 'table')} onClick={() => set({ body: 'table' })}>
              Table
            </button>
            <button class={seg(o.body === 'graph')} onClick={() => set({ body: 'graph' })}>
              Graph
            </button>
          </div>
        </Field>
        <Field label="Graph opens on">
          <div class={opt.seg}>
            {GRAPH_WINDOWS.map((w) => (
              <button
                key={w.hours}
                class={seg((o.graphHours ?? 24) === w.hours)}
                onClick={() => set({ graphHours: w.hours })}
              >
                {w.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Flow look">
          <div class={opt.seg}>
            {(['strings', 'sankey'] as const).map((v) => (
              <button
                key={v}
                class={seg((o.flowStyle ?? 'strings') === v)}
                onClick={() => set({ flowStyle: v })}
              >
                {v === 'strings' ? 'Strings' : 'Sankey'}
              </button>
            ))}
          </div>
        </Field>
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Energy use"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>

      <Section title="Devices and what they're plugged into">
        <p class={styles.editHint}>
          Drag a device by its dots onto the one it gets its power through: a lamp onto its circuit, the
          server onto the UPS. It then shows underneath and is only counted once. Tap the dots to pick
          from a list instead. Untick a device to leave it off the tile.
        </p>
        {error && !meters && <p class={styles.editHint}>Can't read Home Assistant: {error}</p>}
        {!meters && !error && <p class={styles.editHint}>Loading devices…</p>}
        {meters && (
          <EnergyTree
            meters={meters}
            parents={o.parents ?? {}}
            hidden={hidden}
            onParents={(parents) => set({ parents })}
            onShown={setShown}
          />
        )}
      </Section>
    </OptionsDialog>
  );
}
