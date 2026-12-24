import { OptionsDialog, Section, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { startButtons } from '../lib/startButtons';
import type { ActionButtonsOptions } from './ActionButtons';
import type { EditorProps } from './domainOptionsEditor';
import { StartButtonsEditor } from './StartButtonsEditor';

export default function ActionButtonsOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as ActionButtonsOptions;
  const set = (patch: Partial<ActionButtonsOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  return (
    <OptionsDialog
      title="Action buttons settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section
        title="Buttons"
        info="Each button starts a scene, script or automation of Home Assistant. haview only starts it: what it does is set in Home Assistant."
      >
        <StartButtonsEditor
          buttons={startButtons(o.buttons)}
          onChange={(buttons) => set({ buttons })}
        />
      </Section>
      <Section title="Card">
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Actions"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
