import { useState } from 'preact/hooks';
import type { ElementProps } from '../grid/elements';
import { useTile } from '../grid/tileContext';
import { useEntity } from '../lib/ha/entities';
import { minuteTick } from '../lib/clock';
import { addDays, fmtDate, fmtTime, startOfDay } from '../lib/datetime';
import { MdiIcon } from '../components/MdiIcon';
import { TitleIcon } from './TitleIcon';
import { PopupFor } from './PopupFor';
import { useTimeline } from './useTimeline';
import { EVENT_KINDS, short, type EventKind, type TimelineEvent } from './timelineModel';
import el from './elements.module.css';
import styles from './timeline.module.css';

/**
 * House timeline: what happened at home, newest first, in plain words (doors,
 * locks, people, robot vacuums, heating and cooling, leaks). What is going on
 * right now stays at the top. Everything comes from Home Assistant's history.
 */
export interface TimelineOptions {
  title?: string;
  /** kinds that are switched off */
  off?: EventKind[];
  /** entities left out */
  hidden?: string[];
  hours?: number;
}

export const HOUR_CHOICES = [12, 24, 48, 72];
export const hoursOf = (o: TimelineOptions): number =>
  HOUR_CHOICES.includes(Number(o.hours)) ? Number(o.hours) : 24;
export const kindsOf = (o: TimelineOptions): EventKind[] => {
  const off = Array.isArray(o.off) ? o.off : [];
  return EVENT_KINDS.map((k) => k.key).filter((k) => !off.includes(k));
};

export default function Timeline({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as TimelineOptions;
  const tile = useTile();
  const kinds = kindsOf(o);
  const { events, error } = useTimeline(
    kinds,
    Array.isArray(o.hidden) ? o.hidden : [],
    hoursOf(o),
  );
  const now = minuteTick.value;
  const [open, setOpen] = useState<string | null>(null);

  let day = '';
  return (
    <div class={`${el.card} ${styles.card}`} data-tile={tile ?? undefined}>
      <div class={el.graphHead}>
        <span class={el.titleRow}>
          <TitleIcon name="history" />
          <span class={`${el.name} card-title`} data-fit-ignore>
            {o.title?.trim() || 'House timeline'}
          </span>
        </span>
      </div>
      {!kinds.length ? (
        <p class={styles.note}>Nothing is ticked in this card's settings.</p>
      ) : !events ? (
        <p class={styles.note}>{error ? "Can't read Home Assistant's history." : 'Loading…'}</p>
      ) : !events.length ? (
        <p class={styles.note}>Nothing happened in the last {hoursOf(o)} hours.</p>
      ) : (
        <ul class={styles.list}>
          {events.map((e) => {
            const d = e.active ? 'Now' : dayName(e.at, now);
            const head = d !== day;
            day = d;
            return (
              <li key={e.key}>
                {head && <div class={styles.day}>{d}</div>}
                <button
                  type="button"
                  class={styles.item}
                  data-tone={e.tone}
                  data-active={e.active ? '' : undefined}
                  disabled={editing}
                  onClick={() => setOpen(e.entityId)}
                >
                  <MdiIcon names={[e.icon]} class={styles.icon} />
                  <span class={styles.text}>
                    <strong>{e.name}</strong> {e.text}
                  </span>
                  <span class={styles.time}>{timeText(e, now)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && <Popup id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Popup({ id, onClose }: { id: string; onClose: () => void }) {
  const entity = useEntity(id).value;
  return entity ? <PopupFor entityId={id} onClose={onClose} /> : null;
}

/** what is going on: for how long; what is over: the clock time */
function timeText(e: TimelineEvent, now: number): string {
  if (e.active) return short(Math.max(60_000, now - e.start));
  return fmtTime(new Date(e.at), { hour: 'numeric', minute: '2-digit' });
}

function dayName(at: number, now: number): string {
  const today = startOfDay(new Date(now));
  if (at >= today.getTime()) return 'Today';
  if (at >= addDays(today, -1).getTime()) return 'Yesterday';
  return fmtDate(new Date(at), { weekday: 'long' });
}
