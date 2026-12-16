import { signal } from '@preact/signals';
import { navigate } from '../../lib/router';

/** the Settings section to show next, when something else asks for one */
export const wantedSettingsCat = signal<string | null>(null);

/** Open Settings at one section ('connections', 'plugins', …). */
export function openSettings(cat: string): void {
  wantedSettingsCat.value = cat;
  navigate('settings');
}
