import { OptionsDialog, Section, Field, CheckItem, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import type { EditorProps } from './domainOptionsEditor';
import type { VacuumsOptions } from './Vacuums';
import opt from '../components/options.module.css';

export default function VacuumsOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as VacuumsOptions;
  const set = (patch: Partial<VacuumsOptions>) => updateElementOptions(pageId, element.id, patch);
  const all = useEntitiesByDomain('vacuum').value;
  const chosen = Array.isArray(o.entityIds) ? o.entityIds : [];

  const toggle = (id: string) =>
    set({ entityIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });

  return (
    <OptionsDialog
      title="Robot vacuum settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section title="Vacuums">
        <Field
          label="Show"
          info="Pick All to show every robot vacuum in Home Assistant, including ones added later. Pick some to show only those, in the order you pick them. Names come from Home Assistant."
        >
          {all.length === 0 ? (
            <span class={opt.dim}>No robot vacuums in Home Assistant yet.</span>
          ) : (
            <div class={opt.seg}>
              <button
                type="button"
                class={`${opt.segBtn}${chosen.length === 0 ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ entityIds: [] })}
              >
                All
              </button>
              {all.map((e) => (
                <button
                  key={e.entity_id}
                  type="button"
                  class={`${opt.segBtn}${chosen.includes(e.entity_id) ? ` ${opt.segActive}` : ''}`}
                  onClick={() => toggle(e.entity_id)}
                >
                  {displayName(e, e.entity_id)}
                </button>
              ))}
            </div>
          )}
        </Field>
      </Section>
      <Section title="Show on the card">
        <CheckItem
          checked={o.showButtons !== false}
          onChange={(v) => set({ showButtons: v })}
          label="Buttons"
          info="Start, Pause and Send home right on the card. Off: a tap on the card opens the popup, which always has them, plus Find it, suction and rooms."
        />
        <CheckItem
          checked={o.showWeek !== false}
          onChange={(v) => set({ showWeek: v })}
          label="Last 7 days"
          info="A bar per day for how long it cleaned, today on the right. Comes from Home Assistant’s history. Small cards leave it out."
        />
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder={chosen.length === 1 ? 'The vacuum’s name' : 'Robot vacuums'}
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
