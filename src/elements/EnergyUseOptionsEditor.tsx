import { OptionsDialog, Section, Field, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import type { EditorProps } from './domainOptionsEditor';
import { useMeters, wouldLoop, type EnergyUseOptions } from './energyMeters';
import opt from '../components/options.module.css';
import styles from './energyUse.module.css';

/**
 * Energy use settings: per metered device, what it is plugged into (so the
 * tile nests it and doesn't count it twice) and whether it shows at all.
 * Device names come from Home Assistant; rename them there.
 */
export default function EnergyUseOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as EnergyUseOptions;
  const { meters, error } = useMeters();
  const parents = o.parents ?? {};
  const hidden = new Set(o.hidden ?? []);
  const set = (patch: Partial<EnergyUseOptions>) => updateElementOptions(pageId, element.id, patch);

  const setParent = (key: string, parent: string) => {
    const next = { ...parents };
    if (parent) next[key] = parent;
    else delete next[key];
    set({ parents: next });
  };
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
            <button class={seg(o.view !== 'today')} onClick={() => set({ view: 'now' })}>
              Now (W)
            </button>
            <button class={seg(o.view === 'today')} onClick={() => set({ view: 'today' })}>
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
            <button class={seg(o.body !== 'table')} onClick={() => set({ body: 'flow' })}>
              Flow
            </button>
            <button class={seg(o.body === 'table')} onClick={() => set({ body: 'table' })}>
              Table
            </button>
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
          If a device gets its power through another metered device (a lamp on a smart power strip,
          the server behind the UPS), pick that one under "Plugged into". The tile then shows it
          underneath and only counts it once.
        </p>
        {error && !meters && <p class={styles.editHint}>Can't read Home Assistant: {error}</p>}
        {!meters && !error && <p class={styles.editHint}>Loading devices…</p>}
        {meters?.map((m) => (
          <div key={m.key} class={styles.editRow}>
            <label class={styles.editShow}>
              <input
                type="checkbox"
                checked={!hidden.has(m.key)}
                onChange={(e) => setShown(m.key, (e.target as HTMLInputElement).checked)}
              />
              <span class={styles.editName}>
                {m.name}
                <small>
                  {[m.area, m.power ? 'live W' : null, m.today ? 'kWh counter' : null]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
            </label>
            <select
              class={styles.editSelect}
              aria-label={`${m.name} is plugged into`}
              value={parents[m.key] ?? ''}
              onChange={(e) => setParent(m.key, (e.target as HTMLSelectElement).value)}
            >
              <option value="">Plugged into: nothing metered</option>
              {meters
                .filter((p) => p.key !== m.key && !wouldLoop(m.key, p.key, parents))
                .map((p) => (
                  <option key={p.key} value={p.key}>
                    Plugged into: {p.name}
                  </option>
                ))}
            </select>
          </div>
        ))}
      </Section>
    </OptionsDialog>
  );
}
