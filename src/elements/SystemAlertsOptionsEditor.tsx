import { at } from '../lib/base';
import { useEffect, useState } from 'preact/hooks';
import { OptionsDialog, Section, Field, WideField, CheckItem } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { openSettings } from '../views/settings/openSettings';
import type { EditorProps } from './domainOptionsEditor';
import { limitOf, MAX_LIMIT, type SystemAlertsOptions } from './SystemAlerts';
import opt from '../components/options.module.css';

interface Source {
  key: string;
  kind: string;
  kindName: string;
  name: string;
}

const COUNTS = [5, 10, 20, 50, 100];

export default function SystemAlertsOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as SystemAlertsOptions;
  const set = (patch: Partial<SystemAlertsOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  const limit = limitOf(o);
  const chosen = Array.isArray(o.sources) ? o.sources : [];

  const [sources, setSources] = useState<Source[] | null>(null);
  useEffect(() => {
    fetch(at('/alerts/sources'), { cache: 'no-store' })
      .then((r) => r.json())
      .then((b) => setSources(Array.isArray(b.sources) ? b.sources : []))
      .catch(() => setSources([]));
  }, []);

  const toggle = (key: string) => {
    const next = chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key];
    set({ sources: next });
  };
  // sources that were removed in Connections still count until they're unticked here
  const gone = chosen.filter((k) => sources && !sources.some((s) => s.key === k));

  return (
    <OptionsDialog
      title="System alerts settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={560}
    >
      <Section title="Where alerts come from">
        <Field
          label="Sources"
          info="Each Slack channel, Discord channel and incoming webhook in Settings → Connections is one source. Pick none to show them all, including ones added later."
        >
          {sources === null ? (
            <span class={opt.dim}>Loading…</span>
          ) : sources.length === 0 ? (
            <span class={opt.dim}>
              None yet.{' '}
              <button type="button" class={opt.linkBtn} onClick={() => openSettings('connections')}>
                Settings → Connections
              </button>
            </span>
          ) : (
            <div class={opt.seg}>
              <button
                type="button"
                class={`${opt.segBtn}${chosen.length === 0 ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ sources: [] })}
              >
                All
              </button>
              {sources.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  title={s.kindName}
                  class={`${opt.segBtn}${chosen.includes(s.key) ? ` ${opt.segActive}` : ''}`}
                  onClick={() => toggle(s.key)}
                >
                  {s.name}
                  {s.name === s.kindName ? '' : ` (${s.kindName})`}
                </button>
              ))}
              {gone.map((k) => (
                <button
                  key={k}
                  type="button"
                  class={`${opt.segBtn} ${opt.segActive}`}
                  title="This source was removed in Connections"
                  onClick={() => toggle(k)}
                >
                  Removed source ✕
                </button>
              ))}
            </div>
          )}
        </Field>
      </Section>
      <Section title="What to show">
        <Field
          label="Newest"
          info={`How many alerts the card lists, newest first (1–${MAX_LIMIT}). haview keeps the last 200 of each source, so raising this shows older ones straight away.`}
        >
          <div class={opt.seg}>
            {COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                class={`${opt.segBtn}${limit === n ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ limit: n })}
              >
                {n}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={MAX_LIMIT}
              value={limit}
              aria-label="Number of alerts"
              class={opt.num}
              onChange={(e) => {
                const n = Math.round(Number((e.target as HTMLInputElement).value));
                if (n >= 1) set({ limit: Math.min(n, MAX_LIMIT) });
              }}
            />
          </div>
        </Field>
        <CheckItem
          checked={!!o.compact}
          onChange={(v) => set({ compact: v })}
          label="One line per alert"
          info="Off: up to three lines each. Tap an alert for all of it."
        />
        <CheckItem
          checked={o.showSource !== false}
          onChange={(v) => set({ showSource: v })}
          label="Show where each alert came from"
        />
        <WideField label="Card title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="System alerts"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>
    </OptionsDialog>
  );
}
