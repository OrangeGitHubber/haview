import { OptionsDialog, Section, Field, CheckItem, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { EntityChooser } from './EntityChooser';
import type { EditorProps } from './domainOptionsEditor';
import { HOUR_CHOICES, hoursOf, kindsOf, type TimelineOptions } from './Timeline';
import { EVENT_KINDS } from './timelineModel';
import opt from '../components/options.module.css';

const DOMAINS = ['binary_sensor', 'cover', 'lock', 'person', 'vacuum', 'climate'];

function Hidden({ id, onShow }: { id: string; onShow: () => void }) {
  return (
    <button type="button" class={`${opt.segBtn} ${opt.segActive}`} onClick={onShow}>
      {displayName(useEntity(id).value, id)} ✕
    </button>
  );
}

export default function TimelineOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as TimelineOptions;
  const set = (patch: Partial<TimelineOptions>) => updateElementOptions(pageId, element.id, patch);
  const on = kindsOf(o);
  const off = EVENT_KINDS.map((k) => k.key).filter((k) => !on.includes(k));
  const hidden = Array.isArray(o.hidden) ? o.hidden : [];

  return (
    <OptionsDialog
      title="House timeline settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section title="What to show">
        {EVENT_KINDS.map((k) => (
          <CheckItem
            key={k.key}
            checked={on.includes(k.key)}
            onChange={(v) => set({ off: v ? off.filter((x) => x !== k.key) : [...off, k.key] })}
            label={k.label}
          />
        ))}
        <Field label="Look back">
          <div class={opt.seg}>
            {HOUR_CHOICES.map((h) => (
              <button
                key={h}
                type="button"
                class={`${opt.segBtn}${hoursOf(o) === h ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ hours: h })}
              >
                {h < 48 ? `${h} hours` : `${h / 24} days`}
              </button>
            ))}
          </div>
        </Field>
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="House timeline"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
      <Section
        title="Leave out"
        info="A busy door or a thermostat you don't want in the list. Pick it here; tap it again to bring it back."
      >
        {hidden.length > 0 && (
          <div class={opt.seg}>
            {hidden.map((id) => (
              <Hidden key={id} id={id} onShow={() => set({ hidden: hidden.filter((x) => x !== id) })} />
            ))}
          </div>
        )}
        <EntityChooser
          current=""
          filter={(en) =>
            DOMAINS.includes(en.entity_id.split('.')[0]) && !hidden.includes(en.entity_id)
          }
          onPick={(id) => id && set({ hidden: [...hidden, id] })}
          emptyLabel="Choose something to leave out"
          startClosed
        />
      </Section>
    </OptionsDialog>
  );
}
