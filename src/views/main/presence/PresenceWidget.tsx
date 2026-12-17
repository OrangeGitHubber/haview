import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useEntitiesByDomain } from '../../../lib/ha/entities';
import { settings } from '../../../lib/settings';
import { navigate } from '../../../lib/router';
import { useElementSize } from '../../../lib/useElementSize';
import { fontScaleOf } from '../../../lib/fontSizePresets';
import type { ElementProps } from '../../../grid/elements';
import { useTileFit } from '../../../grid/tileContext';
import { FamilyPerson, type Look } from './FamilyPerson';

import styles from './presence.module.css';
import fam from './family.module.css';

/**
 * Per-instance options (element.options):
 *   persons     undefined = follow Settings → People, null = all,
 *               string[] = exactly these person entity ids
 *   look        'auto' (default) picks the look that fits; or force one
 *   activity    personId → activity sensor entity id (companion app's
 *               "Activity" / "Detected activity" sensor); when that sensor
 *               reports an automotive state the card shows Driving
 */
export interface PresenceOptions {
  /** @deprecated old Stacked/Horizontal switch; the fit engine decides now */
  horizontal?: boolean;
  look?: 'auto' | Look;
  persons?: string[] | null;
  activity?: Record<string, string>;
  /** personId → geocoded-location sensor; state is the street address */
  geocode?: Record<string, string>;
  /** show the address line when a person is away (not in a known zone) */
  showAddress?: boolean;
  /** show when each person's device last checked in */
  showLastSeen?: boolean;
  /** text-size multiplier (percent, 50–200; 100 = default) */
  fontScale?: number;
}

const LOOKS: Look[] = ['card', 'line', 'compact', 'face', 'dot'];

/** How much each look is worth per px of text: richer looks win unless
    their text comes out clearly smaller than a plainer look's. */
const WORTH: Record<Look, number> = { card: 1, line: 1, compact: 0.7, face: 0.6, dot: 0.3 };

/** Text past the comfortable size counts for this share only: once a look
    reads well, more detail beats bigger letters. */
const PAST_COMFY = 0.15;

/** Natural size of one person in each look at a 16 px font. */
export type Natural = Partial<Record<Look, { w: number; h: number }>>;

export interface FamilyFit {
  look: Look;
  cols: number;
  rows: number;
  /** font size in px for the people grid */
  font: number;
}

const REF = 16;
const gapOf = (look: Look) => (look === 'face' || look === 'dot' ? 6 : 8);

/**
 * Pick the look, the columns and ONE font size for `n` people in a `w`×`h`
 * px box: for every look and every column count, the largest font at which
 * the natural size of every person fits its cell. Then the best by
 * font × worth, where text past `comfy` counts for little and the font is
 * capped at `max` (a big box gets the richer look, not giant letters). `h` = Infinity sizes by width
 * only (the full-width strip that asks the page for its height).
 */
export function fitFamily(
  nat: Natural,
  n: number,
  w: number,
  h: number,
  max: number,
  min: number,
  looks: Look[] = LOOKS,
  comfy = max,
): FamilyFit | null {
  if (n <= 0 || w <= 0 || h <= 0) return null;
  let best: (FamilyFit & { score: number; fill: number }) | null = null;
  for (const look of looks) {
    const size = nat[look];
    if (!size || size.w <= 0 || size.h <= 0) continue;
    const gap = gapOf(look);
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      // a column more that leaves the same rows only adds empty cells
      if (cols > 1 && Math.ceil(n / (cols - 1)) === rows) continue;
      const fw = (REF * (w - gap * (cols - 1))) / (cols * size.w);
      const fh = Number.isFinite(h) ? (REF * (h - gap * (rows - 1))) / (rows * size.h) : Infinity;
      const font = Math.min(fw, fh, max);
      if (font < min && look !== 'dot') continue;
      // sized by width only (the strip): every extra row costs, one row is best
      const rowCost = Number.isFinite(h) ? 1 : Math.sqrt(rows);
      const score =
        (WORTH[look] * (Math.min(font, comfy) + PAST_COMFY * Math.max(0, font - comfy))) /
        rowCost;
      // equal scores (both at the cap): the split that fills the box best
      const usedW = (cols * size.w * font) / REF / w;
      const usedH = Number.isFinite(h) ? (rows * size.h * font) / REF / h : 1;
      const fill = usedW * usedH;
      if (!best || score > best.score * 1.01 || (score > best.score * 0.99 && fill > best.fill)) {
        best = { look, cols, rows, font, score, fill };
      }
    }
  }
  if (best) return { look: best.look, cols: best.cols, rows: best.rows, font: best.font };
  // nothing readable: photos only, as big as they go
  const d = nat.dot;
  if (!d) return null;
  const hh = Number.isFinite(h) ? h : d.h * 2;
  const cols = Math.min(n, Math.max(1, Math.round(Math.sqrt((n * w * d.h) / (hh * d.w)))));
  const rows = Math.ceil(n / cols);
  const font = Math.max(4, Math.min((REF * w) / (cols * d.w), (REF * hh) / (rows * d.h), max));
  return { look: 'dot', cols, rows, font };
}

export default function PresenceWidget({ element }: ElementProps) {
  const o = (element.options ?? {}) as PresenceOptions;
  const people = useEntitiesByDomain('person').value;
  const ids = o.persons !== undefined ? o.persons : settings.value.presence.personIds;
  const shown = ids === null ? people : people.filter((p) => ids.includes(p.entity_id));
  const home = shown.filter((p) => p.state === 'home').length;
  const scale = fontScaleOf(o.fontScale);
  const card = useElementSize<HTMLDivElement>();
  const body = useElementSize<HTMLDivElement>();
  const bodyNode = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLElement>(null);
  const [nat, setNat] = useState<Natural>({});
  const [base, setBase] = useState(16);

  // the full-width strip asks the page for just its own height
  const strip = element.tile === 'bar';
  const fit = useTileFit();
  const forced = o.look && o.look !== 'auto' ? [o.look] : null;
  const looks: Look[] = forced ?? (strip ? ['line', 'compact', 'face', 'dot'] : LOOKS);

  // natural sizes: every look of every person rendered off-screen at 16 px
  const personKey = shown.map((p) => p.entity_id).join(',');
  useLayoutEffect(() => {
    const box = measureRef.current;
    if (!box) return;
    const read = () => {
      const next: Natural = {};
      for (const g of Array.from(box.children) as HTMLElement[]) {
        const look = g.dataset.look as Look | undefined;
        if (!look) continue;
        let w = 0;
        let h = 0;
        for (const c of Array.from(g.children) as HTMLElement[]) {
          const r = c.getBoundingClientRect();
          w = Math.max(w, r.width);
          h = Math.max(h, r.height);
        }
        next[look] = { w: Math.ceil(w), h: Math.ceil(h) };
      }
      setNat((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      const probe = probeRef.current;
      if (probe) {
        const px = parseFloat(getComputedStyle(probe).fontSize) || 16;
        setBase((b) => (Math.abs(b - px) < 0.25 ? b : px));
      }
    };
    read();
    const ro = new ResizeObserver(read);
    for (const g of Array.from(box.children)) for (const c of Array.from(g.children)) ro.observe(c);
    if (probeRef.current) ro.observe(probeRef.current);
    document.fonts?.ready.then(read).catch(() => {});
    return () => ro.disconnect();
  }, [personKey, o.showAddress, o.showLastSeen]);

  // the header goes when the tile is too short to spare it a line
  const showHeader = card.size.height === 0 || card.size.height >= base * 4.2;
  // text never shrinks below 12 px or about 3/4 of the page's base size, and never
  // grows past 1.7× (a big box gets the richer look rather than huge letters)
  const max = base * (strip ? 1.15 : 1.7) * scale;
  const min = Math.max(12, base * 0.72) * Math.min(1, scale);
  const comfy = base * 1.1 * scale;
  // the strip sizes by width and asks for its height, unless even that would
  // be taller than a normal row (a phone): then it fits the row like any tile
  const [stripRoom, setStripRoom] = useState(Infinity);
  const wide = strip
    ? fitFamily(nat, shown.length, body.size.width, Infinity, max, min, looks, comfy)
    : null;
  const needOf = (l: FamilyFit | null) =>
    l
      ? Math.ceil(
          (l.rows * (nat[l.look]?.h ?? 0) * l.font) / REF + (l.rows - 1) * gapOf(l.look),
        )
      : 0;
  const stripFits = !!fit && !!wide && needOf(wide) <= stripRoom;
  const layout = stripFits
    ? wide
    : fitFamily(nat, shown.length, body.size.width, body.size.height, max, min, looks, comfy);

  // strip: tell the page how tall its rows are at the chosen size
  const needH = stripFits ? needOf(layout) : 0;
  useLayoutEffect(() => {
    if (!fit) return;
    const bodyEl = bodyNode.current;
    const tileEl = bodyEl?.closest('[data-tile-id]') as HTMLElement | null | undefined;
    if (strip && bodyEl && tileEl) {
      // room for the people at the tile's normal (unfitted) height
      const cell = parseFloat(getComputedStyle(tileEl).getPropertyValue('--tile-cell')) || 0;
      const room = cell > 0 ? cell - (tileEl.offsetHeight - bodyEl.clientHeight) : Infinity;
      setStripRoom((r) => (Math.abs(r - room) < 1 ? r : room));
    }
    if (!stripFits || !bodyEl || !tileEl) {
      fit(null);
      return;
    }
    fit(tileEl.offsetHeight - bodyEl.clientHeight + needH, 'thin');
  }, [fit, strip, stripFits, needH, body.size.height, showHeader]);
  useLayoutEffect(() => () => fit?.(null), [fit]);

  const personProps = (p: (typeof shown)[number]) => ({
    entity: p,
    activityEntityId: o.activity?.[p.entity_id],
    geocodedEntityId: o.geocode?.[p.entity_id],
    showAddress: o.showAddress === true,
    showLastSeen: o.showLastSeen === true,
  });

  return (
    <div class={styles.card} ref={card.ref} data-look={layout?.look}>
      <i ref={probeRef} class={styles.probe} aria-hidden="true" />
      {showHeader && (
        <h2
          class={`${styles.title} card-title`}
          style={{ fontSize: `calc(var(--fs-title, 1rem) * ${scale})` }}
        >
          Family
          {shown.length > 0 && (
            <span
              class={styles.count}
              style={{ fontSize: `calc(var(--fs-sm, 0.9rem) * ${scale})` }}
            >
              {home}/{shown.length} home
            </span>
          )}
        </h2>
      )}
      {shown.length === 0 ? (
        <div class={styles.hint}>
          <p>
            {people.length === 0
              ? 'No person entities found in Home Assistant.'
              : 'No people selected for this display.'}
          </p>
          {people.length > 0 && <button onClick={() => navigate('settings')}>Open Settings</button>}
        </div>
      ) : (
        <div
          class={styles.people}
          ref={(n) => {
            bodyNode.current = n;
            (body.ref as (n: HTMLDivElement | null) => void)(n);
          }}
          style={
            layout
              ? {
                  fontSize: `${layout.font.toFixed(2)}px`,
                  gap: `${gapOf(layout.look)}px`,
                  gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
                  gridTemplateRows: stripFits
                    ? `repeat(${layout.rows}, auto)`
                    : `repeat(${layout.rows}, minmax(0, 1fr))`,
                  alignContent: stripFits ? 'start' : undefined,
                }
              : { visibility: 'hidden' }
          }
        >
          {shown.map((p) => (
            <FamilyPerson key={p.entity_id} look={layout?.look ?? 'card'} {...personProps(p)} />
          ))}
        </div>
      )}
      {/* natural sizes of every look, measured off-screen at 16 px */}
      <div ref={measureRef} class={`${styles.measure} ${fam.measure}`} aria-hidden="true">
        {LOOKS.map((look) => (
          <div key={look} data-look={look}>
            {shown.map((p) => (
              <FamilyPerson key={p.entity_id} look={look} {...personProps(p)} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
