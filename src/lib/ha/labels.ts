import { signal } from '@preact/signals';
import { getConnection } from './connection';

export interface HaLabel {
  label_id: string;
  name: string;
  icon?: string | null;
  color?: string | null;
}

/** Home Assistant's labels (Settings → Areas, labels & zones → Labels) */
export const haLabels = signal<HaLabel[] | null>(null);
let asked = false;

export function ensureLabels(): void {
  if (asked) return;
  asked = true;
  getConnection()
    .then((conn) => conn.sendMessagePromise<HaLabel[]>({ type: 'config/label_registry/list' }))
    .then((l) => {
      haLabels.value = [...l].sort((a, b) => a.name.localeCompare(b.name));
    })
    .catch(() => {
      asked = false;
    });
}

/** a label's name, or its id while the list is loading / when it no longer exists */
export function labelName(id: string): string {
  return haLabels.value?.find((l) => l.label_id === id)?.name ?? id;
}
