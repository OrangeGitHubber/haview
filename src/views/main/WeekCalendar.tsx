import { Glyph } from '../../components/Glyph';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useCalendarEvents, calendarColor } from './useCalendarEvents';
import { settings } from '../../lib/settings';
import { addDays, fmtDate, fmtTime as fmtTimeInZone, startOfDay } from '../../lib/datetime';
import { pageIcons } from '../../lib/icons';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { useElementSize } from '../../lib/useElementSize';
import { fitOf } from '../../grid/useTextFit';
import { parseSpec } from '../../grid/tiles';
import { useTile, useTileFit } from '../../grid/tileContext';
import { fontScaleOf } from '../../lib/fontSizePresets';
import { ClampedList } from '../../components/ClampedList';
import type { CalendarEvent } from '../../lib/types';
import type { ElementProps } from '../../grid/elements';
import styles from './main.module.css';

/** Discrete size preset for day columns and agenda entries — see
    weatherBucket() in WeatherWidget.tsx for the full rationale. Unlike
    weather, day/agenda text was always sized off width alone (the old
    cqi-only formulas never had a cqb term — ClampedList already handles the
    height-fitting problem by clipping/paging, so font-size never needed to
    react to height here), so this only takes one dimension. That also means
    the same bucket function works for both the horizontal week-grid (each
    column ~158px+) and the stacked/vertical layout (each day spans the full
    widget width) — it's just measuring real pixels now instead of a cqi
    ratio, so a wide stacked day naturally lands in a bigger bucket without
    needing a separate "gentler" ratio the way the old formula did. */
export type DayBucket = 'xs' | 'sm' | 'md' | 'lg';

export function dayBucket(width: number): DayBucket {
  if (width < 180) return 'xs';
  if (width < 260) return 'sm';
  if (width < 360) return 'md';
  return 'lg';
}

/** verified with a live harness at each bucket's own worst-case width (a
    159px day column with the longest weekday name, "Wednesday") — the user
    scales these with the Text size knob (element.options.fontScale), same
    reasoning as weather's DEFAULT_WEATHER_FONT_SIZES. */
export const DEFAULT_DAY_FONT_SIZES: Record<DayBucket, number> = {
  xs: 15,
  sm: 19,
  md: 24,
  lg: 30,
};
/** smaller than DEFAULT_DAY_FONT_SIZES at the same bucket name — an agenda
    entry is a single wide row, not a narrow stacked column, so it can
    afford more text per em without wrapping as aggressively. */
export const DEFAULT_AGENDA_FONT_SIZES: Record<DayBucket, number> = {
  xs: 14,
  sm: 17,
  md: 19,
  lg: 23,
};

/**
 * Calendar element. Each placed instance has its own options
 * (element.options), edited via the gear badge in page edit mode:
 *   title      header text (default depends on mode)
 *   mode       'week' (day board) | 'agenda' (next N entries)
 *   days       week mode: number of day columns (default 7)
 *   vertical   week mode: stack days vertically instead of columns
 *   count      agenda mode: how many upcoming entries (default 5)
 *   calendars  undefined = follow the global Settings selection,
 *              null = all calendars, string[] = exactly these
 */
export interface CalendarOptions {
  title?: string;
  /** icon name from src/lib/icons.ts, shown before the title */
  icon?: string;
  mode?: 'week' | 'agenda';
  days?: number;
  vertical?: boolean;
  count?: number;
  calendars?: string[] | null;
  /** show the "updated Xm ago" hint (default true) */
  showUpdated?: boolean;
  /** legacy: false hid the color dot (superseded by marker) */
  showDots?: boolean;
  /** per-entry calendar-color marker: hidden, a dot, or a left bar */
  marker?: 'hide' | 'dot' | 'bar';
  /** agenda mode: draw a surrounding card surface (uses card opacity).
      Off by default so the entries use the full space. */
  agendaCard?: boolean;
  /** agenda mode: stretch entries to fill the card height with even gaps
      between them. Off by default (entries cluster together with a
      consistent gap) — "fill" looks stretched/gappy on a tall widget with
      few entries, but some may still prefer it for short lists. */
  agendaFill?: boolean;
  /** text-size multiplier (percent, 50–200; 100 = default) applied to the
      auto-fitted day-column / agenda-entry sizes */
  fontScale?: number;
  /** Tiles page, full-width tile: only as tall as the busiest day needs,
      up to the tile's own size (the rows below get the rest) */
  fitEntries?: boolean;
}

export type EntryMarker = 'hide' | 'dot' | 'bar';

// fontScale is read separately in WeekCalendar (applied as a multiplier to
// the bucket defaults), not resolved to a single value here like the rest
export function calendarOptionsOf(
  element: ElementProps['element'],
): Required<Omit<CalendarOptions, 'fontScale'>> {
  const o = (element.options ?? {}) as CalendarOptions;
  const mode = o.mode === 'agenda' ? 'agenda' : 'week';
  return {
    mode,
    icon: typeof o.icon === 'string' ? o.icon : '',
    title:
      typeof o.title === 'string' && o.title.trim()
        ? o.title
        : mode === 'agenda'
          ? 'Upcoming'
          : 'This week',
    days: typeof o.days === 'number' ? Math.min(Math.max(Math.round(o.days), 1), 14) : 7,
    vertical: o.vertical === true,
    count: typeof o.count === 'number' ? Math.min(Math.max(Math.round(o.count), 1), 20) : 5,
    calendars: o.calendars !== undefined ? o.calendars : settings.value.calendars.selected,
    showUpdated: o.showUpdated !== false,
    showDots: o.showDots !== false,
    // marker wins; else derive from the legacy showDots flag
    marker: (o.marker ?? (o.showDots === false ? 'hide' : 'dot')) as EntryMarker,
    // a card like every other tile, unless turned off for this calendar
    agendaCard: o.agendaCard !== false,
    agendaFill: o.agendaFill === true,
    fitEntries: o.fitEntries === true,
  };
}

/** Fetch window for agenda mode — far enough out for sparse calendars
    (public holidays), still one cheap REST query per calendar. */
const AGENDA_WINDOW_DAYS = 365;

interface Day {
  start: Date;
  end: Date;
  isToday: boolean;
  weekday: string;
  dateLabel: string;
  events: CalendarEvent[];
}

function buildDays(events: CalendarEvent[], count: number): Day[] {
  const days: Day[] = [];
  const today = startOfDay();
  for (let i = 0; i < count; i++) {
    const start = addDays(today, i);
    const end = addDays(today, i + 1);
    const dayEvents = events
      .filter((ev) => ev.start < end && ev.end > start)
      .sort((a, b) =>
        a.allDay !== b.allDay ? (a.allDay ? -1 : 1) : a.start.getTime() - b.start.getTime(),
      );
    days.push({
      start,
      end,
      isToday: i === 0,
      weekday:
        i === 0
          ? 'Today'
          : i === 1
            ? 'Tomorrow'
            : fmtDate(start, { weekday: 'long' }),
      dateLabel: fmtDate(start, { day: 'numeric', month: 'short' }),
      events: dayEvents,
    });
  }
  return days;
}

function fmtTime(d: Date): string {
  return fmtTimeInZone(d, { hour: '2-digit', minute: '2-digit' });
}

function timeLabel(ev: CalendarEvent, day: Day): string {
  if (ev.allDay) return 'All day';
  const from = ev.start < day.start ? '…' : fmtTime(ev.start); // continues from a previous day
  const to = ev.end > day.end ? '…' : fmtTime(ev.end); // continues into the next day
  return `${from} – ${to}`;
}

function agendaDateLabel(ev: CalendarEvent): string {
  // all-day events are pinned to midnight in the dashboard zone (see
  // parseDateOnly), so formatting them in that same zone gives back the
  // calendar date they were written on
  const label = fmtDate(ev.start, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  // an all-day event has no clock time — appending one renders "00:00 – 00:00"
  if (ev.allDay) return label;
  return `${label} · ${fmtTime(ev.start)} – ${fmtTime(ev.end)}`;
}

/**
 * A phone's day board (days stacked, one open at a time): tell the page how
 * tall the tile must be to show every day's header and all of the open
 * day's entries. Headers are measured, not the days, which a short list
 * stretches. Returns the clean-up.
 */
function fitDayList(sec: HTMLElement, fit: (px: number | null) => void): () => void {
  const tileEl = (sec.closest('[data-tile-id]') as HTMLElement | null) ?? sec;
  const ro = new ResizeObserver(() => measure());
  const measure = () => {
    const grid = sec.querySelector(`.${styles.weekGridV}`) as HTMLElement | null;
    const stack = grid?.parentElement;
    if (!grid || !stack) return;
    const f = fitOf(sec);
    const days = Array.from(grid.children) as HTMLElement[];
    let need = (parseFloat(getComputedStyle(grid).rowGap) || 0) * Math.max(0, days.length - 1);
    for (const d of days) {
      const head = d.firstElementChild as HTMLElement | null;
      need += (head?.offsetHeight ?? 0) + (d.offsetHeight - d.clientHeight);
      if (head) ro.observe(head);
      const list = d.querySelector(`.${styles.dayEvents}`) as HTMLElement | null;
      if (!list) continue;
      const items = (Array.from(list.children) as HTMLElement[]).filter((n) => n.tagName !== 'BUTTON');
      const cs = getComputedStyle(list);
      const gap = parseFloat(cs.rowGap) || 0;
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      for (const n of items) ro.observe(n);
      // entries at the tile's normal text size (the text fit may have shrunk them)
      need += (items.reduce((t, n) => t + n.offsetHeight, 0) + gap * Math.max(0, items.length - 1)) / f + pad;
    }
    fit(tileEl.offsetHeight - stack.clientHeight + need);
  };
  ro.observe(tileEl);
  // a day opened or closed, entries loaded: measure again
  const mo = new MutationObserver(measure);
  mo.observe(sec, { childList: true, subtree: true });
  measure();
  return () => {
    ro.disconnect();
    mo.disconnect();
  };
}

function agoLabel(lastFetched: number): string {
  const m = Math.floor((Date.now() - lastFetched) / 60_000);
  return m <= 0 ? 'just now' : `${m} min ago`;
}

export function WeekCalendar({ element }: ElementProps) {
  const opt = calendarOptionsOf(element);
  const scale = fontScaleOf((element.options as CalendarOptions | undefined)?.fontScale);
  // phones: stack the day board vertically and collapse all but today
  const narrow = useMediaQuery('(max-width: 699px)');
  // Tiles layout: a 2x2 tile (and a 4x2 on a phone) is too small for a day
  // board, so it lists what's next; a 4x2 shows 3 days; full width the week.
  // Text is a fraction of the tile unit instead of a size step.
  const tile = useTile();
  // a phone keeps a Day board as its collapsed day list (tap a day to open
  // it), with the tile as tall as the list: the page scrolls there anyway
  const phoneBoard = narrow && opt.mode === 'week';
  const mode = !phoneBoard && (tile === 'l' || (tile === 'xl' && narrow)) ? 'agenda' : opt.mode;
  // the 3-day cap is for a real 4x2. A custom size wider than that (e.g. a
  // full-width tile made shorter by hand, which also draws the 4x2 layout)
  // gets about 3 days per 4 columns, so its configured days still show.
  // (a width share counts as that share of a big screen's ~16 columns)
  const custom = parseSpec(element.tile);
  const customCols = custom ? (custom.wPct ? (custom.w / 100) * 16 : custom.w) : 0;
  const xlCap = custom ? Math.max(3, Math.floor(customCols * 0.75)) : 3;
  const days = tile === 'xl' ? Math.min(opt.days, xlCap) : opt.days;
  const tileFont = tile
    ? `calc(var(--tu) * ${(mode === 'agenda' ? 0.105 : tile === 'xl' ? 0.095 : 0.12) * scale})`
    : undefined;
  const windowDays = mode === 'agenda' ? AGENDA_WINDOW_DAYS : days;
  const { events, loading, error, lastFetched, refresh } = useCalendarEvents(
    windowDays,
    opt.calendars,
  );

  // Fit to entries: tell the page how tall this tile needs to be
  const fit = useTileFit();
  const fitOn = !!fit && opt.fitEntries && !(mode === 'week' && (opt.vertical || narrow));
  // a phone's day board: the tile is as tall as its day list (Tiles page)
  const stackFit = !!fit && phoneBoard && !!tile;
  const secRef = useRef<HTMLElement>(null);
  const ready = !loading || events.length > 0;
  useLayoutEffect(() => {
    if (!fit) return;
    const sec = secRef.current;
    if (stackFit && sec) return fitDayList(sec, fit);
    if (!fitOn || !sec) {
      fit(null);
      return;
    }
    if (!ready) return;
    const tileEl = (sec.closest('[data-tile-id]') as HTMLElement | null) ?? sec;
    const lists = () =>
      Array.from(sec.querySelectorAll(`.${styles.dayEvents}, .${styles.agenda}`)) as HTMLElement[];
    const measure = () => {
      const f = fitOf(sec);
      // how much more (or less) room the fullest list needs than it has now
      let extra = -Infinity;
      for (const l of lists()) {
        const items = (Array.from(l.children) as HTMLElement[]).filter(
          (n) => n.tagName !== 'BUTTON',
        );
        const gap = parseFloat(getComputedStyle(l).rowGap) || 0;
        const need = items.reduce((s, n) => s + n.offsetHeight, 0) + gap * Math.max(0, items.length - 1);
        const cs = getComputedStyle(l);
        const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        // heights at the tile's normal text size: the text fit may have shrunk
        // it, and the tile should grow first (up to its max), text second
        extra = Math.max(extra, need / f + pad - l.clientHeight);
      }
      if (extra === -Infinity) extra = 0;
      fit(tileEl.offsetHeight + extra);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(tileEl);
    for (const l of lists()) {
      ro.observe(l);
      for (const n of Array.from(l.children)) ro.observe(n);
    }
    return () => ro.disconnect();
  }, [fit, fitOn, stackFit, ready, events, days, mode]);
  // back to the normal height when this calendar goes away
  useLayoutEffect(() => () => fit?.(null), [fit]);

  return (
    <section
      ref={secRef}
      class={`${styles.week}${
        mode === 'agenda' && opt.agendaCard ? ` ${styles.weekAgendaCard}` : ''
      }${fitOn ? ` ${styles.weekFit}` : ''}`}
    >
      <header class={styles.weekHeader}>
        <h2 class={`${styles.weekTitle} card-title`} data-fit-ignore>
          {opt.icon && pageIcons[opt.icon] && (
            <svg class={styles.weekIcon} viewBox="0 0 24 24" aria-hidden="true">
              <Glyph name={opt.icon} />
            </svg>
          )}
          {/* a tile that switched to the list says so, unless titled by hand */}
          {mode !== opt.mode && !(element.options as CalendarOptions | undefined)?.title?.trim()
            ? 'Upcoming'
            : opt.title}
        </h2>
        <div class={styles.weekTools}>
          {error && lastFetched !== null && <span class={styles.offline}>offline</span>}
          {opt.showUpdated && lastFetched !== null && (
            <span class={styles.updated}>updated {agoLabel(lastFetched)}</span>
          )}
        </div>
      </header>

      {error && events.length === 0 && !loading ? (
        <div class={styles.weekError}>
          {error.isLikelyCors
            ? `Could not reach Home Assistant through the dashboard server. Check Settings → System → Home Assistant connection and that HA is reachable from the container.`
            : `Could not load calendars (${error.message}).`}{' '}
          <button onClick={refresh}>Retry</button>
        </div>
      ) : mode === 'agenda' ? (
        <AgendaList
          events={events}
          count={opt.count}
          loading={loading}
          marker={opt.marker}
          fill={opt.agendaFill}
          scale={scale}
          tileFont={tileFont}
        />
      ) : (
        <WeekBoard
          events={events}
          days={days}
          vertical={opt.vertical}
          loading={loading}
          marker={opt.marker}
          narrow={narrow}
          scale={scale}
          tileFont={tileFont}
        />
      )}
    </section>
  );
}

function eventProps(marker: EntryMarker, id: string) {
  if (marker === 'bar') {
    return {
      class: `${styles.event} ${styles.eventBarred}`,
      style: { borderLeftColor: calendarColor(id) },
    };
  }
  return { class: styles.event, style: undefined };
}

function WeekBoard({
  events,
  days,
  vertical,
  loading,
  marker,
  narrow,
  scale,
  tileFont,
}: {
  events: CalendarEvent[];
  days: number;
  vertical: boolean;
  loading: boolean;
  marker: EntryMarker;
  narrow: boolean;
  scale: number;
  /** Tiles layout: font size from the tile unit (replaces the size steps) */
  tileFont?: string;
}) {
  const board = buildDays(events, days);
  const stacked = vertical || narrow;
  const collapsible = narrow; // on phones, every day (incl. today) collapses
  const [expandedDay, setExpandedDay] = useState<number | null>(null);
  const toggle = (t: number) => setExpandedDay((prev) => (prev === t ? null : t));

  // one measurement for the whole grid — every day column shares the same
  // width (equal 1fr columns in grid mode, full width in stacked mode), so
  // there's no need to measure each day separately
  const { ref: gridRef, size: gridSize } = useElementSize<HTMLDivElement>();
  const GRID_GAP = 8;
  const perDayWidth = stacked
    ? gridSize.width
    : days > 0
      ? (gridSize.width - GRID_GAP * (days - 1)) / days
      : gridSize.width;
  const bucket = dayBucket(perDayWidth);
  const fontPx = Math.round(DEFAULT_DAY_FONT_SIZES[bucket] * scale);
  const dayStyle = { fontSize: tileFont ?? `calc(${fontPx}px * var(--ui-scale, 1))` };

  const dayEventItems = (day: Day) =>
    day.events.map((ev, i) => (
      <div key={i} title={ev.calendarName} {...eventProps(marker, ev.calendarId)}>
        {marker === 'dot' && (
          <span class={styles.eventDot} style={{ background: calendarColor(ev.calendarId) }} />
        )}
        <div class={styles.eventText}>
          <span class={styles.eventTime}>{timeLabel(ev, day)}</span>
          <span class={styles.eventSummary}>{ev.summary}</span>
        </div>
      </div>
    ));

  // stacked + collapsible (phones): row height must follow each day's own
  // content instead of the CSS default (grid-auto-rows: 1fr, all rows
  // equal) — an accordion needs UNEQUAL rows by definition, otherwise a
  // collapsed day still stretches to match the open one's row height and
  // renders as an empty box instead of a compact header. Collapsed days get
  // 'auto' (shrink to just their header); the one open day gets '1fr' (fill
  // whatever's left), which also gives its ClampedList a real bounded
  // height to clamp/paginate against instead of growing unbounded.
  const gridStyle = stacked
    ? collapsible
      ? {
          gridTemplateRows: board
            .map((day) => (day.start.getTime() === expandedDay ? '1fr' : 'auto'))
            .join(' '),
        }
      : undefined
    : // a tile's width is fixed, so its days share it instead of scrolling
      { gridTemplateColumns: `repeat(${days}, minmax(${tileFont ? '0' : '158px'}, 1fr))` };

  return (
    <div class={stacked ? styles.weekStack : styles.weekScroll} data-fit-ignore>
      <div
        ref={gridRef}
        class={stacked ? styles.weekGridV : styles.weekGrid}
        style={gridStyle}
      >
        {board.map((day) => {
          const t = day.start.getTime();
          const collapse = collapsible;
          const open = !collapse || expandedDay === t;
          const showSkeleton = loading && events.length === 0;
          return (
            <div
              key={t}
              class={`${styles.day}${day.isToday ? ` ${styles.today}` : ''}`}
              data-bucket={bucket}
              style={dayStyle}
            >
              <header
                class={`${styles.dayHeader}${collapse ? ` ${styles.dayHeaderTap}` : ''}`}
                onClick={collapse ? () => toggle(t) : undefined}
              >
                <span class={styles.dayName}>{day.weekday}</span>
                <span class={styles.dayDate}>
                  {collapse && !open && day.events.length > 0 ? `${day.events.length} · ` : ''}
                  {day.dateLabel}
                  {collapse ? (open ? ' ▾' : ' ▸') : ''}
                </span>
              </header>
              {open &&
                (showSkeleton ? (
                  <div class={styles.dayEvents}>
                    <div class={styles.eventSkeleton} />
                    <div class={styles.eventSkeleton} />
                  </div>
                ) : (
                  <ClampedList
                    class={styles.dayEvents}
                    pillClass={styles.morePill}
                    items={dayEventItems(day)}
                    moreLabel={(n) => `+${n} more`}
                    fewerLabel="Show fewer ▲"
                  />
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AgendaList({
  events,
  count,
  loading,
  marker,
  fill,
  scale,
  tileFont,
}: {
  events: CalendarEvent[];
  count: number;
  loading: boolean;
  marker: EntryMarker;
  fill: boolean;
  scale: number;
  tileFont?: string;
}) {
  const now = new Date();
  const upcoming = events.filter((ev) => ev.end > now).slice(0, count);
  const agendaClass = `${styles.agenda}${fill ? ` ${styles.agendaFill}` : ''}`;
  const [width, setWidth] = useState(0);
  const bucket = dayBucket(width);
  const fontPx = Math.round(DEFAULT_AGENDA_FONT_SIZES[bucket] * scale);
  const agendaStyle = { fontSize: tileFont ?? `calc(${fontPx}px * var(--ui-scale, 1))` };

  if (loading && events.length === 0) {
    return (
      <div class={agendaClass} data-bucket={bucket} style={agendaStyle}>
        <div class={styles.eventSkeleton} />
        <div class={styles.eventSkeleton} />
        <div class={styles.eventSkeleton} />
      </div>
    );
  }
  if (upcoming.length === 0) {
    return (
      <div class={agendaClass} data-bucket={bucket} style={agendaStyle}>
        <p class={styles.agendaEmpty}>No upcoming entries.</p>
      </div>
    );
  }

  return (
    <ClampedList
      class={agendaClass}
      pillClass={styles.morePill}
      bucket={bucket}
      style={agendaStyle}
      onResize={(w) => setWidth(w)}
      items={upcoming.map((ev, i) => (
        <div key={i} title={ev.calendarName} {...eventProps(marker, ev.calendarId)}>
          {marker === 'dot' && (
            <span class={styles.eventDot} style={{ background: calendarColor(ev.calendarId) }} />
          )}
          <div class={styles.eventText}>
            <span class={styles.eventTime}>{agendaDateLabel(ev)}</span>
            <span class={styles.eventSummary}>{ev.summary}</span>
          </div>
        </div>
      ))}
      moreLabel={(n) => `+${n} more`}
      fewerLabel="Show fewer ▲"
    />
  );
}
