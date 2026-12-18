import { OptionsDialog, Section, Field, CheckItem, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import type { EditorProps } from './domainOptionsEditor';
import type { ThermostatOptions } from './Thermostat';
import opt from '../components/options.module.css';

export default function ThermostatOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as ThermostatOptions;
  const set = (patch: Partial<ThermostatOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  const all = useEntitiesByDomain('climate').value;
  const chosen = Array.isArray(o.entityIds) ? o.entityIds : [];

  const toggle = (id: string) =>
    set({ entityIds: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });

  return (
    <OptionsDialog
      title="Thermostat settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section title="Thermostats">
        <Field
          label="Show"
          info="Pick All to show every thermostat in Home Assistant, including ones added later. Pick some to show only those, in the order you pick them. Names come from Home Assistant."
        >
          {all.length === 0 ? (
            <span class={opt.dim}>No thermostats in Home Assistant yet.</span>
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
          checked={o.showHistory !== false}
          onChange={(v) => set({ showHistory: v })}
          label="Last 24 hours"
          info="A bar with the times it was heating (orange), cooling (blue) or running only the fan (teal), and how long each."
        />
        <CheckItem
          checked={o.showSensors !== false}
          onChange={(v) => set({ showSensors: v })}
          label="Room sensors"
          info="For thermostats with remote sensors (ecobee): each sensor's temperature, and a green dot when someone is in that room. Thermostats without remote sensors don't show this list."
        />
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder={chosen.length === 1 ? 'The thermostat’s name' : 'Thermostats'}
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
