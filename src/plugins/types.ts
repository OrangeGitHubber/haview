import type { ComponentChildren, FunctionComponent } from 'preact';

/** The settings screen's own building blocks, so a plugin's settings look
    like the rest of Settings without importing it. */
export interface SettingsKit {
  Row: FunctionComponent<{ label: string; hint?: string; children: ComponentChildren }>;
  Toggle: FunctionComponent<{ checked: boolean; onChange: (v: boolean) => void; label: string }>;
}

/** An optional plugin: a page of its own plus its settings. See docs/plugins.md. */
export interface PluginDef {
  /** lower case, a-z 0-9 and dashes; also its server path /plugins/<id>/ */
  id: string;
  name: string;
  /** one line under the name in Settings → Plugins */
  hint: string;
  /** default page icon, a name from src/lib/icons.ts */
  icon: string;
  /** its page ({ pageId }) and its settings (SettingsKit); loaded only when shown */
  page: () => Promise<{ default: FunctionComponent<{ pageId: string }> }>;
  settings: () => Promise<{ default: FunctionComponent<SettingsKit> }>;
}
