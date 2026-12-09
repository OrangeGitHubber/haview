import { OptionsDialog, Section, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { AlertRulesEditor } from './AlertRulesEditor';
import { TextSizeRow } from './TextSizeRow';
import { DEFAULT_FONT_SCALE } from '../lib/fontSizePresets';
import type { EditorProps } from './domainOptionsEditor';
import { alertCardSize, type AlertRibbonOptions } from './AlertRibbon';

export default function AlertRibbonOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as AlertRibbonOptions;
  const items = Array.isArray(o.items) ? o.items : [];
  const fontScale = typeof o.fontScale === 'number' ? o.fontScale : DEFAULT_FONT_SCALE;

  const set = (patch: Partial<AlertRibbonOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  return (
    <OptionsDialog
      title="Alert ribbon settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={560}
    >
      <Section title="Rules">
        <AlertRulesEditor
          items={items}
          onChange={(next) => set({ items: next })}
          hint="Each card shows only while its condition holds; the order here is the ribbon order."
        />
      </Section>

      <Section title="Display">
        <WideField label={`Card width · ${alertCardSize(o).w}px`}>
          <input
            type="range"
            min={120}
            max={420}
            step={10}
            value={alertCardSize(o).w}
            onInput={(e) => set({ cardWidth: Number((e.target as HTMLInputElement).value) })}
          />
        </WideField>
        <WideField label={`Card height · ${alertCardSize(o).h}px`}>
          <input
            type="range"
            min={56}
            max={220}
            step={4}
            value={alertCardSize(o).h}
            onInput={(e) => set({ cardHeight: Number((e.target as HTMLInputElement).value) })}
          />
        </WideField>
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Alerts"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <TextSizeRow scale={fontScale} onChange={(pct) => set({ fontScale: pct })} />
      </Section>
    </OptionsDialog>
  );
}
