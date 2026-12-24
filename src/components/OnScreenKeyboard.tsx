import { storageKey } from '../lib/base';
import { signal } from '@preact/signals';
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import styles from './osk.module.css';

/**
 * On-screen keyboard for the kiosk display (no physical keyboard).
 *
 * Every config surface (any Modal, the Settings view, the setup screen) calls
 * useKeyboardSurface(); while at least one is mounted a small ⌨ button floats
 * in the bottom-left corner. Tapping it opens a draggable keyboard that types
 * into whichever text field has focus.
 *
 * Keys act on pointerdown with preventDefault, so tapping a key never steals
 * focus from the field being typed into. Text is inserted by editing the
 * field's value and firing a real `input` event, which is what the app's
 * controlled inputs listen to — so typing here behaves like real typing.
 */

const surfaces = signal(0);
const open = signal(false);

/** last text field that had focus, so tapping the ⌨ button (which may take
    focus on touch screens) still types into the field the user picked */
let lastField: Field | null = null;
if (typeof document !== 'undefined')
  document.addEventListener('focusin', (e) => {
    if (isField(e.target as Element)) lastField = e.target as Field;
  });

/** Call from any component that is a config screen; shows the ⌨ button. */
export function useKeyboardSurface() {
  useEffect(() => {
    surfaces.value++;
    return () => {
      surfaces.value--;
      if (surfaces.value <= 0) open.value = false;
    };
  }, []);
}

const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'password', 'email', 'number', '']);
/** input types where selectionStart/setRangeText are allowed */
const SELECTABLE = new Set(['text', 'search', 'url', 'tel', 'password', '']);

type Field = HTMLInputElement | HTMLTextAreaElement;

function isField(el: Element | null): el is Field {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement)
    return TEXT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
  return false;
}

const canSelect = (el: Field) => el instanceof HTMLTextAreaElement || SELECTABLE.has(el.type);

/** text fields in the top-most config surface, in DOM order */
function fieldsInScope(): Field[] {
  const panels = document.querySelectorAll('.modal-panel');
  const scope: ParentNode =
    panels.length > 0
      ? panels[panels.length - 1]
      : (document.querySelector('.shell-main') ?? document);
  return [...scope.querySelectorAll('input, textarea')].filter(
    (el): el is Field => isField(el) && (el as HTMLElement).offsetParent !== null,
  );
}

/** fields edited from the keyboard since they last fired `change` */
const dirty = new WeakSet<Field>();

function fire(el: Field) {
  el.dispatchEvent(new Event('input', { bubbles: true }));
  dirty.add(el);
}

/** Programmatic edits never fire the native `change` a real keyboard gives on
    blur, and some settings fields save only on change — so fire it here. */
function commit(el: Field | null) {
  if (!el || !dirty.has(el)) return;
  dirty.delete(el);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
if (typeof document !== 'undefined')
  document.addEventListener('focusout', (e) => {
    if (isField(e.target as Element)) commit(e.target as Field);
  });

function insert(el: Field, text: string) {
  if (canSelect(el)) {
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    el.setRangeText(text, s, e, 'end');
  } else {
    el.value = el.value + text;
  }
  fire(el);
}

function backspace(el: Field) {
  if (canSelect(el)) {
    const s = el.selectionStart ?? el.value.length;
    const e = el.selectionEnd ?? s;
    if (s !== e) el.setRangeText('', s, e, 'end');
    else if (s > 0) el.setRangeText('', s - 1, s, 'end');
    else return;
  } else {
    if (!el.value) return;
    el.value = el.value.slice(0, -1);
  }
  fire(el);
}

function moveCaret(el: Field, by: number) {
  if (!canSelect(el)) return;
  const pos = Math.max(0, Math.min(el.value.length, (el.selectionStart ?? 0) + by));
  el.setSelectionRange(pos, pos);
}

function pressEnter(el: Field) {
  if (el instanceof HTMLTextAreaElement) return insert(el, '\n');
  const opts = {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  const go = el.dispatchEvent(new KeyboardEvent('keydown', opts));
  el.dispatchEvent(new KeyboardEvent('keyup', opts));
  commit(el);
  // a synthetic Enter doesn't submit a form the way a real one does
  if (go && el.form) el.form.requestSubmit();
}

/* ---------- layouts ---------- */

type Layer = 'abc' | 'sym';
type Shift = 'off' | 'once' | 'lock';

const DIGITS = '1234567890'.split('');
const ABC = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((r) => r.split(''));
const SYM = ['!@#$%^&*()', `-_=+/\\|:;'`, `"?<>[]{}~\``].map((r) => r.split(''));

/* ---------- position (persisted, clamped to the viewport) ---------- */

const POS_KEY = storageKey('haview.osk.pos');
type Pos = { x: number; y: number };

function loadPos(): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}

function clamp(p: Pos, el: HTMLElement | null): Pos {
  const w = el?.offsetWidth ?? 0;
  const h = el?.offsetHeight ?? 0;
  return {
    x: Math.max(0, Math.min(window.innerWidth - w, p.x)),
    y: Math.max(0, Math.min(window.innerHeight - h, p.y)),
  };
}

/* ---------- components ---------- */

/** Mounted once, in the Shell (and on the setup screen). */
export function KeyboardHost() {
  if (surfaces.value <= 0) return null;
  return createPortal(
    <>
      {!open.value && (
        <button
          class={styles.fab}
          aria-label="Show on-screen keyboard"
          title="On-screen keyboard"
          // keep focus on the field the user just tapped
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (open.value = true)}
        >
          <KbdIcon />
        </button>
      )}
      {open.value && <Keyboard />}
    </>,
    document.body,
  );
}

function Keyboard() {
  const box = useRef<HTMLDivElement>(null);
  const target = useRef<Field | null>(null);
  const [layer, setLayer] = useState<Layer>('abc');
  const [shift, setShift] = useState<Shift>('off');
  const [pos, setPos] = useState<Pos | null>(loadPos);
  const [hasTarget, setHasTarget] = useState(false);

  // Track the field to type into. Fields keep inputmode="none" while the
  // keyboard is up so a touch OS doesn't also pop its own keyboard.
  useEffect(() => {
    const touched = new Map<Field, string | null>();
    const adopt = (el: Field) => {
      target.current = el;
      setHasTarget(true);
      if (!touched.has(el)) {
        touched.set(el, el.getAttribute('inputmode'));
        el.setAttribute('inputmode', 'none');
      }
    };
    const onFocus = (e: FocusEvent) => {
      if (isField(e.target as Element)) adopt(e.target as Field);
    };
    document.addEventListener('focusin', onFocus);

    // opening with no field focused: start in the first field on screen
    const active = document.activeElement;
    const inScope = fieldsInScope();
    const start = isField(active)
      ? active
      : lastField && inScope.includes(lastField)
        ? lastField
        : inScope[0];
    if (start) {
      adopt(start);
      if (document.activeElement !== start) start.focus();
    }

    return () => {
      // hiding the keyboard counts as finishing the edit
      commit(target.current);
      document.removeEventListener('focusin', onFocus);
      touched.forEach((mode, el) =>
        mode === null ? el.removeAttribute('inputmode') : el.setAttribute('inputmode', mode),
      );
    };
  }, []);

  // first open: bottom-centre; always keep it on screen
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () =>
      setPos((p) =>
        clamp(
          p ?? {
            x: (window.innerWidth - el.offsetWidth) / 2,
            y: window.innerHeight - el.offsetHeight - 16,
          },
          el,
        ),
      );
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);

  /** the field still exists and is on screen, refocused if needed */
  const field = (): Field | null => {
    const el = target.current;
    if (!el || !el.isConnected) {
      target.current = null;
      setHasTarget(false);
      return null;
    }
    if (document.activeElement !== el) el.focus();
    return el;
  };

  const type = (ch: string) => {
    const el = field();
    if (!el) return;
    insert(el, shift !== 'off' ? ch.toUpperCase() : ch);
    if (shift === 'once') setShift('off');
  };

  const next = () => {
    const all = fieldsInScope();
    if (all.length === 0) return;
    const i = target.current ? all.indexOf(target.current) : -1;
    all[(i + 1) % all.length].focus();
  };

  /* drag by the title bar */
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const onDragStart = (e: PointerEvent) => {
    e.preventDefault();
    const r = box.current!.getBoundingClientRect();
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDragMove = (e: PointerEvent) => {
    if (!drag.current) return;
    setPos(clamp({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }, box.current));
  };
  const onDragEnd = () => {
    if (!drag.current) return;
    drag.current = null;
    setPos((p) => {
      if (p) localStorage.setItem(POS_KEY, JSON.stringify(p));
      return p;
    });
  };

  const rows = layer === 'abc' ? ABC : SYM;
  const upper = layer === 'abc' && shift !== 'off';

  return (
    <div
      ref={box}
      class={styles.kbd}
      role="group"
      aria-label="On-screen keyboard"
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px` } : { visibility: 'hidden' }}
      // nothing inside the keyboard may take focus away from the field
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div
        class={styles.bar}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <span class={styles.grip} aria-hidden="true">
          ⠿
        </span>
        <span class={styles.barTitle}>{hasTarget ? 'Keyboard' : 'Keyboard: tap a text field'}</span>
        <Key class={styles.barBtn} label="Hide keyboard" onPress={() => (open.value = false)}>
          ✕
        </Key>
      </div>

      <div class={styles.row}>
        {DIGITS.map((d) => (
          <Key key={d} onPress={() => type(d)}>
            {d}
          </Key>
        ))}
        <Key
          class={styles.wide}
          label="Backspace"
          repeat
          onPress={() => {
            const el = field();
            if (el) backspace(el);
          }}
        >
          ⌫
        </Key>
      </div>

      {rows.map((r, i) => (
        <div class={styles.row} key={`${layer}${i}`}>
          {i === 2 && layer === 'abc' && (
            <Key
              class={`${styles.wide}${shift !== 'off' ? ` ${styles.on}` : ''}${shift === 'lock' ? ` ${styles.lock}` : ''}`}
              label={shift === 'lock' ? 'Caps lock on' : 'Shift'}
              onPress={() => setShift(shift === 'off' ? 'once' : shift === 'once' ? 'lock' : 'off')}
            >
              {shift === 'lock' ? '⇪' : '⇧'}
            </Key>
          )}
          {r.map((c) => (
            <Key key={c} onPress={() => type(c)}>
              {upper ? c.toUpperCase() : c}
            </Key>
          ))}
          {i === 1 && (
            <Key
              class={styles.wide}
              label="Enter"
              onPress={() => {
                const el = field();
                if (el) pressEnter(el);
              }}
            >
              ↵
            </Key>
          )}
          {i === 2 && (
            <>
              {layer === 'abc' &&
                ['-', '.', '@'].map((c) => (
                  <Key key={c} onPress={() => type(c)}>
                    {c}
                  </Key>
                ))}
              <Key class={styles.wide} label="Next field" onPress={next}>
                Next
              </Key>
            </>
          )}
        </div>
      ))}

      <div class={styles.row}>
        <Key class={styles.wide} onPress={() => setLayer(layer === 'abc' ? 'sym' : 'abc')}>
          {layer === 'abc' ? '#+=' : 'abc'}
        </Key>
        <Key onPress={() => type(',')}>,</Key>
        <Key class={styles.space} label="Space" onPress={() => type(' ')}>
          space
        </Key>
        <Key onPress={() => type(':')}>:</Key>
        <Key
          label="Cursor left"
          repeat
          onPress={() => {
            const el = field();
            if (el) moveCaret(el, -1);
          }}
        >
          ←
        </Key>
        <Key
          label="Cursor right"
          repeat
          onPress={() => {
            const el = field();
            if (el) moveCaret(el, 1);
          }}
        >
          →
        </Key>
      </div>
    </div>
  );
}

/** One key: fires on pointerdown (instant on touch), optional hold-to-repeat. */
function Key({
  onPress,
  label,
  repeat,
  class: cls,
  children,
}: {
  onPress: () => void;
  label?: string;
  repeat?: boolean;
  class?: string;
  children: preact.ComponentChildren;
}) {
  const timer = useRef<number | undefined>();
  const stop = () => {
    clearTimeout(timer.current);
    clearInterval(timer.current);
    timer.current = undefined;
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      tabIndex={-1}
      class={`${styles.key}${cls ? ` ${cls}` : ''}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onPress();
        if (repeat) {
          stop();
          timer.current = window.setTimeout(() => {
            timer.current = window.setInterval(onPress, 70);
          }, 420);
        }
      }}
      onMouseDown={(e) => e.preventDefault()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      {children}
    </button>
  );
}

function KbdIcon() {
  // mdiKeyboardOutline, inlined (importing @mdi/js pulls the whole set)
  return (
    <svg viewBox="0 0 24 24" class={styles.icon} aria-hidden="true">
      <path
        fill="currentColor"
        d="M4,5A2,2 0 0,0 2,7V17A2,2 0 0,0 4,19H20A2,2 0 0,0 22,17V7A2,2 0 0,0 20,5H4M4,7H20V17H4V7M5,8V10H7V8H5M8,8V10H10V8H8M11,8V10H13V8H11M14,8V10H16V8H14M17,8V10H19V8H17M5,11V13H7V11H5M8,11V13H10V11H8M11,11V13H13V11H11M14,11V13H16V11H14M17,11V13H19V11H17M8,14V16H16V14H8Z"
      />
    </svg>
  );
}
