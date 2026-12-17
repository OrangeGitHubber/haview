import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';

/**
 * Renders `items` inside a height-clamped box instead of letting whatever
 * doesn't fit visually spill past it. Every item stays mounted at all times
 * (nothing is removed from the DOM) — only a trailing "+N more" pill is
 * added or removed — so re-measuring on resize (grow or shrink) is always
 * accurate against the full set, not just whatever happened to be rendered
 * last time.
 *
 * Tapping the pill reveals everything with an internal scroll (the box
 * itself never grows past its own allotted space) and swaps to a "show
 * fewer" pill to collapse back.
 */
export function ClampedList({
  items,
  moreLabel,
  fewerLabel,
  class: className,
  pillClass,
  bucket,
  onResize,
  style,
}: {
  /** one element per item, in render order (each needs its own `key`) */
  items: JSX.Element[];
  /** label for the "show more" pill, given how many items are hidden */
  moreLabel: (hiddenCount: number) => string;
  fewerLabel: string;
  class: string;
  pillClass: string;
  /** discrete size-preset bucket (see dayBucket() in WeekCalendar.tsx),
      rendered as a `data-bucket` attribute for CSS to key off — this
      component owns the only ref on its root, so a caller that needs its
      rendered width for bucketing has no other way to measure it */
  bucket?: string;
  /** fires whenever the root element's size changes; independent of the
      item-fit ResizeObserver below since that one skips measuring while
      expanded, but width (what bucketing needs) doesn't change with it */
  onResize?: (width: number, height: number) => void;
  /** merged with the component's own position/overflow styles — this
      component owns the only ref on its root, so a caller that needs to
      style it directly (e.g. a user-configurable font-size) has no other
      way to reach it */
  style?: JSX.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(items.length);
  const [expanded, setExpanded] = useState(false);
  const count = items.length;

  // a changed item list (new day, refreshed events) starts collapsed again
  useLayoutEffect(() => {
    setExpanded(false);
  }, [count]);

  // overflow:hidden clips from the current scroll offset, not from the top —
  // without this, collapsing after having scrolled down would show whatever
  // was last scrolled to instead of the first items
  useLayoutEffect(() => {
    if (!expanded && ref.current) ref.current.scrollTop = 0;
  }, [expanded]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (expanded) {
      // expanded scrolls through everything: draw every entry again
      for (const node of Array.from(el.children) as HTMLElement[]) node.style.visibility = '';
      return;
    }

    const measure = () => {
      const nodes = Array.from(el.children).slice(0, count) as HTMLElement[];
      if (nodes.length === 0) {
        setVisibleCount(0);
        return;
      }
      const available = el.clientHeight;
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0;

      // where each entry really ends (the layout's own rounding; adding up
      // rounded heights came out a pixel over and hid an entry that fit)
      const fitting = (budget: number) => {
        let n = 0;
        for (const node of nodes) {
          const bottom = node.offsetTop + node.offsetHeight - el.scrollTop;
          if (n > 0 && bottom > budget + 1) break;
          n++;
        }
        return n;
      };

      let n = fitting(available);
      if (n < nodes.length) {
        // won't all fit — reserve room for the pill and recount, so it
        // never overlaps the last fully-visible item. The pill's text scales
        // with the tile, so use its real height when it's on screen
        const pill = el.querySelector(':scope > button') as HTMLElement | null;
        const fs = parseFloat(getComputedStyle(el).fontSize) || 16;
        // from the pill's top edge to the list's bottom (its inset included)
        const pillH = pill
          ? el.clientHeight + el.scrollTop - pill.offsetTop
          : Math.max(PILL_HEIGHT_PX, fs * 2.4);
        n = Math.max(fitting(available - gap - pillH), 1);
      }
      // entries past the cut stay laid out (the text fit sees them as clipped)
      // but are not drawn, so none shows half behind the pill
      nodes.forEach((node, i) => {
        node.style.visibility = i < n ? '' : 'hidden';
      });
      setVisibleCount(n);
    };

    measure();
    const ro = new ResizeObserver(measure);
    // watch the container (it resizing is the common case — e.g. the widget
    // being resized in the page editor) AND every item (covers the case
    // where the container's own size doesn't change but an item's rendered
    // height does, e.g. the Display Scale slider changing font size without
    // changing the fixed grid-cell box around it)
    ro.observe(el);
    for (const node of Array.from(el.children).slice(0, count)) ro.observe(node);
    return () => ro.disconnect();
  }, [items, count, expanded]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !onResize) return;
    const report = () => onResize(el.clientWidth, el.clientHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onResize]);

  const hidden = count - visibleCount;

  return (
    <div
      ref={ref}
      class={className}
      data-bucket={bucket}
      style={{ ...style, position: 'relative', overflowY: expanded ? 'auto' : 'hidden' }}
      data-fit-skip={expanded ? '' : undefined}
    >
      {items}
      {!expanded && hidden > 0 && (
        <button type="button" class={pillClass} onClick={() => setExpanded(true)}>
          {moreLabel(hidden)}
        </button>
      )}
      {expanded && hidden > 0 && (
        <button type="button" class={pillClass} onClick={() => setExpanded(false)}>
          {fewerLabel}
        </button>
      )}
    </div>
  );
}

/** the pill's smallest height (its CSS padding + line-height at normal text) */
const PILL_HEIGHT_PX = 28;
