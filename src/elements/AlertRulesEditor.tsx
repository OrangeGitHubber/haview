import { useState } from 'preact/hooks';
import { newId } from '../lib/settings';
import { EntityPicker } from '../grid/EntityPicker';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import type { AlertItem, AlertOp } from './AlertRibbon';
import opt from '../components/options.module.css';

const OPS: { op: AlertOp; label: string }[] = [
  { op: 'on', label: 'is on' },
  { op: 'off', label: 'is off' },
  { op: 'gt', label: '>' },
  { op: 'lt', label: '<' },
  { op: 'eq', label: '=' },
  { op: 'ne', label: '≠' },
];

function needsValue(op: AlertOp): boolean {
  return op === 'gt' || op === 'lt' || op === 'eq' || op === 'ne';
}

/**
 * The "show while…" rule list shared by the alert ribbon and the page
 * header's alert pills: entity, condition, value, order, remove, add.
 */
export function AlertRulesEditor({
  items,
  onChange,
  hint,
  startClosed = false,
}: {
  items: AlertItem[];
  onChange: (next: AlertItem[]) => void;
  /** a line above the list; leave out when the section's ⓘ explains it */
  hint?: string;
  /** don't open the add-rule picker just because the list is empty */
  startClosed?: boolean;
}) {
  const [adding, setAdding] = useState(items.length === 0 && !startClosed);
  const setItems = onChange;
  const patchItem = (id: string, patch: Partial<AlertItem>) =>
    setItems(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const moveItem = (id: string, dir: -1 | 1) => {
    const arr = [...items];
    const i = arr.findIndex((it) => it.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setItems(arr);
  };
  return (
    <>
      {hint && <p class={opt.dim}>{hint}</p>}
      {items.length > 0 && (
        <ul class={opt.checklist}>
          {items.map((it, i) => (
            <li
              key={it.id}
              class={`${opt.checkItem} ${opt.ruleItem}`}
              style={{ cursor: 'default' }}
            >
              <span class={opt.checkName} title={it.entityId}>
                {displayName(useEntity(it.entityId).value, it.entityId)}
              </span>
              <span class={opt.ruleCtl}>
                <select
                  value={it.op}
                  aria-label={`Condition for ${it.entityId}`}
                  onChange={(e) =>
                    patchItem(it.id, { op: (e.target as HTMLSelectElement).value as AlertOp })
                  }
                >
                  {OPS.map((op) => (
                    <option key={op.op} value={op.op}>
                      {op.label}
                    </option>
                  ))}
                </select>
                {needsValue(it.op) && (
                  <input
                    type="text"
                    style={{ width: '72px' }}
                    value={it.value ?? ''}
                    placeholder="value"
                    aria-label={`Value for ${it.entityId}`}
                    onInput={(e) =>
                      patchItem(it.id, { value: (e.target as HTMLInputElement).value })
                    }
                  />
                )}
                <button
                  class={opt.close}
                  onClick={() => moveItem(it.id, -1)}
                  disabled={i === 0}
                  aria-label={`Move ${it.entityId} left`}
                >
                  ◀
                </button>
                <button
                  class={opt.close}
                  onClick={() => moveItem(it.id, 1)}
                  disabled={i === items.length - 1}
                  aria-label={`Move ${it.entityId} right`}
                >
                  ▶
                </button>
                <button
                  class={opt.close}
                  onClick={() => setItems(items.filter((x) => x.id !== it.id))}
                  aria-label={`Remove rule for ${it.entityId}`}
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div class={opt.summary}>
        <span class={opt.summaryText}>
          <span class={opt.summaryName}>
            {items.length} rule{items.length === 1 ? '' : 's'}
          </span>
        </span>
        <button class={opt.segBtn} aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {adding ? 'Done' : 'Add a device…'}
        </button>
      </div>
      {adding && (
        <EntityPicker
          onPick={(entityId) => setItems([...items, { id: newId('a'), entityId, op: 'on' }])}
        />
      )}
    </>
  );
}
