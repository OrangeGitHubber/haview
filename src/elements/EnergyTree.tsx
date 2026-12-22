import { useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { showToast } from '../components/Toast';
import { shownParent, wouldLoop, type Meter } from './energyMeters';
import styles from './energyUse.module.css';

/**
 * The meters as a tree that is arranged by dragging: drop a meter on another
 * one and it sits under it (with everything below it), drop it on "Top
 * level" and it has no parent. A meter has one parent or none, and can't go
 * under something that is itself under it. Tapping the handle instead of
 * dragging it opens a list to pick the parent from (keyboard, small screens).
 */

/** drop target of the top level */
const TOP = '';
const SLOP_PX = 6;
/** how close to the dialog's top or bottom a drag starts scrolling it */
const EDGE_PX = 110;

/* MDI "drag" */
const mdiDrag =
  'M7,19V17H9V19H7M11,19V17H13V19H11M15,19V17H17V19H15M7,15V13H9V15H7M11,15V13H13V15H11M15,15V13H17V15H15M7,11V9H9V11H7M11,11V9H13V11H11M15,11V9H17V11H15M7,7V5H9V7H7M11,7V5H13V7H11M15,7V5H17V7H15Z';

interface Drag {
  key: string;
  x: number;
  y: number;
  /** meter key, TOP, or null when nothing valid is under the pointer */
  over: string | null;
}

export function EnergyTree({
  meters,
  parents,
  hidden,
  onParents,
  onShown,
}: {
  meters: Meter[];
  parents: Record<string, string>;
  hidden: Set<string>;
  onParents: (parents: Record<string, string>) => void;
  onShown: (key: string, on: boolean) => void;
}) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const press = useRef<{ key: string; id: number; x: number; y: number } | null>(null);
  const at = useRef<Drag | null>(null);
  // a drag ends with a click on the handle; that one must not open the list
  const dragged = useRef(false);
  const raf = useRef(0);
  const live = useRef({ parents, onParents });
  live.current = { parents, onParents };

  const known = new Set(meters.map((m) => m.key));
  const byKey = new Map(meters.map((m) => [m.key, m]));
  const parentOf = (key: string) => shownParent(key, parents, known);
  const kids = new Map<string, Meter[]>();
  for (const m of meters) {
    const p = parentOf(m.key) ?? TOP;
    kids.set(p, [...(kids.get(p) ?? []), m]);
  }
  const rows: { m: Meter; depth: number }[] = [];
  const walk = (key: string, depth: number) => {
    for (const m of kids.get(key) ?? []) {
      rows.push({ m, depth });
      walk(m.key, depth + 1);
    }
  };
  walk(TOP, 1);

  const allowed = (child: string, parent: string) =>
    parent === TOP || (child !== parent && !wouldLoop(child, parent, live.current.parents));

  const place = (child: string, parent: string) => {
    const { parents: before, onParents: save } = live.current;
    if (!allowed(child, parent) || (parentOf(child) ?? TOP) === parent) return;
    const next = { ...before };
    if (parent === TOP) delete next[child];
    else next[child] = parent;
    save(next);
    showToast({
      message:
        parent === TOP
          ? `${byKey.get(child)?.name} is at the top level`
          : `${byKey.get(child)?.name} is under ${byKey.get(parent)?.name}`,
      actionLabel: 'Undo',
      onAction: () => {
        // only this meter goes back; later changes to others stay
        const now = { ...live.current.parents };
        if (before[child]) now[child] = before[child];
        else delete now[child];
        live.current.onParents(now);
      },
    });
  };

  const track = (x: number, y: number) => {
    const p = press.current;
    if (!p) return;
    // the first thing of this dialog under the pointer: on a phone the Undo
    // message of the previous move lies over the lower rows
    const panel = list.current?.closest('.modal-panel');
    const hit = document
      .elementsFromPoint(x, y)
      .find((e) => panel?.contains(e))
      ?.closest<HTMLElement>('[data-drop]');
    const target = hit && list.current?.contains(hit) ? (hit.dataset.drop as string) : null;
    const over = target !== null && allowed(p.key, target) ? target : null;
    at.current = { key: p.key, x, y, over };
    setDrag(at.current);
  };

  const scroll = () => {
    const d = at.current;
    const panel = list.current?.closest('.modal-panel');
    if (!d || !panel) return;
    const r = panel.getBoundingClientRect();
    const up = r.top + EDGE_PX - d.y;
    const down = d.y - (r.bottom - EDGE_PX);
    const step = up > 0 ? -Math.min(up, EDGE_PX) / 8 : down > 0 ? Math.min(down, EDGE_PX) / 8 : 0;
    if (step) {
      const was = panel.scrollTop;
      panel.scrollTop += step;
      if (panel.scrollTop !== was) track(d.x, d.y);
    }
    raf.current = requestAnimationFrame(scroll);
  };

  const stop = () => {
    cancelAnimationFrame(raf.current);
    press.current = null;
    at.current = null;
    setDrag(null);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const handle = (key: string) => ({
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0 || press.current) return;
      dragged.current = false;
      press.current = { key, id: e.pointerId, x: e.clientX, y: e.clientY };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent) => {
      const p = press.current;
      if (!p || p.id !== e.pointerId) return;
      if (!at.current) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLOP_PX) return;
        dragged.current = true;
        setPicking(null);
        raf.current = requestAnimationFrame(scroll);
      }
      track(e.clientX, e.clientY);
    },
    onPointerUp: (e: PointerEvent) => {
      if (press.current?.id !== e.pointerId) return;
      const d = at.current;
      stop();
      if (d && d.over !== null) place(d.key, d.over);
    },
    onPointerCancel: (e: PointerEvent) => {
      if (press.current?.id === e.pointerId) stop();
    },
    onContextMenu: (e: Event) => e.preventDefault(),
    onClick: () => {
      if (dragged.current) dragged.current = false;
      else setPicking(picking === key ? null : key);
    },
  });

  const dropCls = (key: string) =>
    !drag
      ? ''
      : drag.over === key
        ? ` ${styles.dropOn}`
        : allowed(drag.key, key)
          ? ''
          : ` ${styles.dropNo}`;
  const depthVar = (n: number) => ({ '--depth': String(n) }) as Record<string, string>;

  return (
    <div class={styles.tree} ref={list}>
      <div class={`${styles.treeTop}${dropCls(TOP)}`} data-drop={TOP}>
        Top level
        <small>{drag ? 'drop here for no parent' : 'the devices right below count toward the total'}</small>
      </div>
      {rows.map(({ m, depth }) => {
        const p = parentOf(m.key);
        return (
          <div
            key={m.key}
            class={`${styles.treeRow}${dropCls(m.key)}`}
            style={depthVar(depth)}
            data-drop={m.key}
          >
            <button
              class={styles.treeHandle}
              aria-label={`Move ${m.name}`}
              aria-expanded={picking === m.key}
              title="Drag onto another device, or tap to pick from a list"
              {...handle(m.key)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={mdiDrag} />
              </svg>
            </button>
            <label class={styles.editShow}>
              <input
                type="checkbox"
                checked={!hidden.has(m.key)}
                onChange={(e) => onShown(m.key, (e.target as HTMLInputElement).checked)}
              />
              <span class={`${styles.editName}${hidden.has(m.key) ? ` ${styles.treeHidden}` : ''}`}>
                {m.name}
                <small>
                  {[m.area, m.power ? 'live W' : null, m.today ? 'kWh counter' : null]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
            </label>
            {picking === m.key && (
              <select
                class={styles.treeSelect}
                aria-label={`${m.name} is under`}
                value={p ?? TOP}
                onChange={(e) => {
                  setPicking(null);
                  place(m.key, (e.target as HTMLSelectElement).value);
                }}
              >
                <option value={TOP}>Under: nothing (top level)</option>
                {meters
                  .filter((x) => allowed(m.key, x.key))
                  .map((x) => (
                    <option key={x.key} value={x.key}>
                      Under: {x.name}
                    </option>
                  ))}
              </select>
            )}
          </div>
        );
      })}
      {drag &&
        createPortal(
          <div class={styles.dragGhost} style={{ left: `${drag.x}px`, top: `${drag.y}px` }}>
            {byKey.get(drag.key)?.name}
            <small>
              {drag.over === null
                ? 'drop on a device'
                : drag.over === TOP
                  ? 'to the top level'
                  : `under ${byKey.get(drag.over)?.name}`}
            </small>
          </div>,
          document.body,
        )}
    </div>
  );
}
