import { useRef, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { displayName } from '../lib/names';
import styles from './entityTokenInput.module.css';

const MAX_SUGGESTIONS = 8;

/**
 * A list of entities as pills (✕ removes one) plus a text field that
 * suggests entities as you type. Enter (or a tap on a suggestion) adds the
 * highlighted one; arrow keys move the highlight, Escape clears the text.
 * The suggestion list shows while there is text, not only while the field
 * has focus, so the on-screen keyboard (which can take focus) still works.
 */
export function EntityTokenInput({
  selected,
  candidates,
  onAdd,
  onRemove,
  placeholder = 'Type to add…',
  pillLabel,
  pillTone,
}: {
  /** the chosen entities, in the order shown */
  selected: HassEntity[];
  /** what the text field can suggest (already-chosen ones are left out) */
  candidates: HassEntity[];
  onAdd: (entityId: string) => void;
  onRemove: (entityId: string) => void;
  placeholder?: string;
  /** extra text after a pill's name, e.g. its state */
  pillLabel?: (e: HassEntity) => string | undefined;
  /** marks a pill (e.g. 'alert' for a wet sensor) */
  pillTone?: (e: HassEntity) => 'alert' | 'dim' | undefined;
}) {
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const chosen = new Set(selected.map((e) => e.entity_id));
  const q = query.trim().toLowerCase();
  const matches = q
    ? candidates
        .filter((e) => !chosen.has(e.entity_id))
        .map((e) => {
          const name = displayName(e, e.entity_id).toLowerCase();
          const id = e.entity_id.toLowerCase();
          // names that start with the text first, then any match in name or id
          const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : id.includes(q) ? 2 : -1;
          return { e, rank };
        })
        .filter((m) => m.rank >= 0)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, MAX_SUGGESTIONS)
        .map((m) => m.e)
    : [];
  const active = Math.min(hi, Math.max(matches.length - 1, 0));

  const add = (id: string) => {
    onAdd(id);
    setQuery('');
    setHi(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const pick = matches[active];
      if (pick) add(pick.entity_id);
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setHi(Math.min(active + 1, matches.length - 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setHi(Math.max(active - 1, 0));
    } else if (ev.key === 'Escape' && query) {
      ev.preventDefault();
      ev.stopPropagation();
      setQuery('');
    }
  };

  return (
    <div class={styles.wrap}>
      {selected.length > 0 && (
        <div class={styles.pills}>
          {selected.map((e) => {
            const extra = pillLabel?.(e);
            const tone = pillTone?.(e);
            return (
              <span
                key={e.entity_id}
                class={`${styles.pill}${tone ? ` ${styles[tone]}` : ''}`}
                title={e.entity_id}
              >
                <span class={styles.pillName}>{displayName(e, e.entity_id)}</span>
                {extra && <span class={styles.pillExtra}>{extra}</span>}
                <button
                  class={styles.pillX}
                  onClick={() => onRemove(e.entity_id)}
                  aria-label={`Remove ${displayName(e, e.entity_id)}`}
                >
                  ✕
                </button>
              </span>
            );
          })}
        </div>
      )}
      <div class={styles.field}>
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={placeholder}
          aria-autocomplete="list"
          aria-expanded={matches.length > 0}
          onInput={(ev) => {
            setQuery((ev.target as HTMLInputElement).value);
            setHi(0);
          }}
          onKeyDown={onKeyDown}
        />
        {q && (
          <ul class={styles.list} role="listbox">
            {matches.length === 0 && <li class={styles.none}>No matching sensor</li>}
            {matches.map((e, i) => (
              <li
                key={e.entity_id}
                role="option"
                aria-selected={i === active}
                class={`${styles.option}${i === active ? ` ${styles.optionActive}` : ''}`}
                // pointerdown, not click: keeps the field from losing the text first
                onPointerDown={(ev) => {
                  ev.preventDefault();
                  add(e.entity_id);
                }}
                onPointerEnter={() => setHi(i)}
              >
                <span class={styles.optName}>{displayName(e, e.entity_id)}</span>
                <span class={styles.optId}>{e.entity_id}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
