import { settings, setPluginOn } from '../../lib/settings';
import { AsyncView } from '../../components/AsyncView';
import { plugins } from '../../plugins/registry';
import type { SettingsKit } from '../../plugins/types';

/** Settings → Plugins: a switch per plugin, with its own settings while on. */
export function PluginSettings({ Row, Toggle }: SettingsKit) {
  const state = settings.value.plugins;
  return (
    <>
      {plugins.map((p) => {
        const on = state[p.id]?.on ?? false;
        return (
          <div key={p.id}>
            <Row label={p.name} hint={p.hint}>
              <Toggle
                label={p.name}
                checked={on}
                onChange={(v) => setPluginOn(p.id, v, p.name, p.icon)}
              />
            </Row>
            {on && <AsyncView load={p.settings} props={{ Row, Toggle }} />}
          </div>
        );
      })}
    </>
  );
}
