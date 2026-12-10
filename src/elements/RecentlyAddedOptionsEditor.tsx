import { OptionsDialog, Section, Field, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import type { EditorProps } from './domainOptionsEditor';
import { hoursOf, type RecentlyAddedOptions } from './RecentlyAdded';
import opt from '../components/options.module.css';

const WINDOWS = [6, 12, 24, 48, 72, 168];
const SHOW: { id: NonNullable<RecentlyAddedOptions['show']>; label: string }[] = [
  { id: 'all', label: 'Movies & episodes' },
  { id: 'movies', label: 'Movies' },
  { id: 'episodes', label: 'Episodes' },
];

function windowLabel(h: number): string {
  return h % 24 === 0 ? (h === 24 ? '24 hours' : `${h / 24} days`) : `${h} hours`;
}

export default function RecentlyAddedOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as RecentlyAddedOptions;
  const hours = hoursOf(o);
  const show = o.show ?? 'all';
  const set = (patch: Partial<RecentlyAddedOptions>) =>
    updateElementOptions(pageId, element.id, patch);

  return (
    <OptionsDialog
      title="Recently added settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section title="What to show">
        <Field label="Show for">
          <div class={opt.seg}>
            {WINDOWS.map((h) => (
              <button
                key={h}
                class={`${opt.segBtn}${hours === h ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ hours: h })}
              >
                {windowLabel(h)}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Include">
          <div class={opt.seg}>
            {SHOW.map((s) => (
              <button
                key={s.id}
                class={`${opt.segBtn}${show === s.id ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ show: s.id })}
              >
                {s.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="When nothing is new">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${!o.showWhenEmpty ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showWhenEmpty: false })}
            >
              Hide the widget
            </button>
            <button
              class={`${opt.segBtn}${o.showWhenEmpty ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showWhenEmpty: true })}
            >
              Say "Nothing new"
            </button>
          </div>
        </Field>
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Recently added"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
