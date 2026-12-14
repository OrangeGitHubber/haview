import { OptionsDialog, Section, Field, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import type { EditorProps } from './domainOptionsEditor';
import { VIEWS, daysOf, recentDaysOf, type AssignmentsOptions } from './Assignments';
import opt from '../components/options.module.css';

const DAYS = [1, 2, 3, 5, 7, 14];
const RECENT = [1, 3, 7, 14, 21];

export default function AssignmentsOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as AssignmentsOptions;
  const days = daysOf(o);
  const set = (patch: Partial<AssignmentsOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  const yesNo = (value: boolean, on: () => void, off: () => void, yes: string, no: string) => (
    <div class={opt.seg}>
      <button class={`${opt.segBtn}${value ? ` ${opt.segActive}` : ''}`} onClick={on}>
        {yes}
      </button>
      <button class={`${opt.segBtn}${!value ? ` ${opt.segActive}` : ''}`} onClick={off}>
        {no}
      </button>
    </div>
  );

  return (
    <OptionsDialog
      title="Assignments settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section title="What to show">
        <Field label="Open on">
          <div class={opt.seg}>
            {VIEWS.map((v) => (
              <button
                key={v.id}
                class={`${opt.segBtn}${(o.view ?? 'due') === v.id ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ view: v.id })}
              >
                {v.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Days ahead (Due)">
          <div class={opt.seg}>
            {DAYS.map((d) => (
              <button
                key={d}
                class={`${opt.segBtn}${days === d ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ days: d })}
              >
                {d === 1 ? 'Today' : d === 7 ? 'A week' : d === 14 ? '2 weeks' : `${d} days`}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Days back (Recent)">
          <div class={opt.seg}>
            {RECENT.map((d) => (
              <button
                key={d}
                class={`${opt.segBtn}${recentDaysOf(o) === d ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ recentDays: d })}
              >
                {d === 1 ? 'Today' : d === 7 ? 'A week' : d === 14 ? '2 weeks' : d === 21 ? '3 weeks' : `${d} days`}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Missing work">
          {yesNo(
            o.showMissing !== false,
            () => set({ showMissing: true }),
            () => set({ showMissing: false }),
            'Show',
            'Hide',
          )}
        </Field>
        <Field label="Already graded">
          {yesNo(
            !!o.showGraded,
            () => set({ showGraded: true }),
            () => set({ showGraded: false }),
            'Keep',
            'Drop off',
          )}
        </Field>
        <WideField label="Students (first names, comma separated; empty = all)">
          <input
            type="text"
            value={o.students ?? ''}
            placeholder="Emma, Noah"
            onInput={(e) => set({ students: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Assignments"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
