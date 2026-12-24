import { OptionsDialog, Section, CheckItem, WideField } from '../components/OptionsDialog';
import { settings, updateElementOptions, type HeaderAlert } from '../lib/settings';
import { useEntity } from '../lib/ha/entities';
import { labelName } from '../lib/ha/labels';
import { displayName } from '../lib/names';
import { groupKey, headsUpShows, PILLS, ruleKey, type HeadsUpOptions } from '../lib/pills';
import { headerAlerts } from '../lib/sharedPills';
import type { EditorProps } from './domainOptionsEditor';

export default function HeadsUpOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as HeadsUpOptions;
  const set = (patch: Partial<HeadsUpOptions>) => updateElementOptions(pageId, element.id, patch);
  const off = Array.isArray(o.off) ? o.off : [];
  const pick = (key: string) => ({
    checked: headsUpShows(o, key),
    onChange: (v: boolean) => set({ off: v ? off.filter((x) => x !== key) : [...off, key] }),
  });
  const groups = settings.value.header.lightGroups.filter((g) => g.label);
  const rules = headerAlerts.value;

  return (
    <OptionsDialog
      title="Heads-up settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={520}
    >
      <Section
        title="Pills on this card"
        info="A pill only shows while it has something to say, just like in the header. What counts as a light and the pill rules themselves are set in Settings → Header."
      >
        <CheckItem {...pick('water')} label="Water leak" info="Also stays in the header, always." />
        {PILLS.map(([key, label]) => (
          <CheckItem key={key} {...pick(key)} label={label} />
        ))}
        {groups.map((g) => (
          <CheckItem
            key={g.id}
            {...pick(groupKey(g.id))}
            label={`${g.name.trim() || labelName(g.label)} on`}
          />
        ))}
      </Section>
      {rules.length > 0 && (
        <Section title="Your alert pills">
          {rules.map((r) => (
            <Rule key={r.id} rule={r} {...pick(ruleKey(r.id))} />
          ))}
        </Section>
      )}
      <Section title="Card">
        <CheckItem
          checked={o.both === true}
          onChange={(v) => set({ both: v })}
          label="Show them in the header too"
          info="Off: on this page the header leaves these pills to the card. Other pages keep them in the header."
        />
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Heads-up"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}

function Rule({
  rule,
  ...item
}: {
  rule: HeaderAlert;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return <CheckItem {...item} label={displayName(useEntity(rule.entityId).value, rule.entityId)} />;
}
