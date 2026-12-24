import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { MdiIcon } from '../components/MdiIcon';
import { deg, stepOf } from './thermostatModel';
import {
  addDaysTo,
  clockText,
  dayText,
  deleteVacation,
  houseNow,
  sameName,
  saveVacation,
  shownName,
  type Planned,
  type Vacation,
} from './vacationModel';
import el from './elements.module.css';
import styles from './vacation.module.css';

/** The vacation parts of the thermostat popup: the list, and the form behind it. */

export function VacationList({
  planned,
  onOpen,
}: {
  planned: Planned;
  onOpen: (v: Vacation | 'new') => void;
}) {
  return (
    <div>
      <div class={el.popStripHead}>
        <span>Vacation</span>
      </div>
      {!planned.reachable ? (
        <p class={styles.empty}>ecobee is not answering, so vacations can’t be shown or changed now.</p>
      ) : (
        <div class={styles.list}>
          {planned.vacations.map((v) => (
            <button
              key={v.name}
              type="button"
              class={styles.row}
              data-running={v.running ? '' : undefined}
              onClick={() => onOpen(v)}
              aria-label={`Change vacation ${shownName(v.name)}`}
            >
              <MdiIcon names={['mdi:palm-tree', 'mdi:beach']} class={styles.icon} />
              <span class={styles.what}>
                <strong>{shownName(v.name)}</strong>
                <span>
                  {v.running ? 'Now' : `${dayText(v.start)}, ${clockText(v.start)}`} –{' '}
                  {dayText(v.end)}, {clockText(v.end)}
                </span>
              </span>
              <span class={styles.temps}>
                {deg(v.heat).replace('°', '')}–{deg(v.cool)}
              </span>
              <MdiIcon names={['mdi:chevron-right']} class={styles.more} />
            </button>
          ))}
          <button type="button" class={styles.add} onClick={() => onOpen('new')}>
            + Add vacation
          </button>
        </div>
      )}
    </div>
  );
}

/** a name ecobee doesn't have yet on any thermostat: "Vacation", "Vacation 2", … */
function freeName(planned: Planned): string {
  const taken = planned.all.flatMap((t) => t.vacations.map((v) => shownName(v.name)));
  for (let i = 1; ; i++) {
    const name = i === 1 ? 'Vacation' : `Vacation ${i}`;
    if (!taken.some((x) => sameName(x, name))) return name;
  }
}

const HALF_HOURS = Array.from(
  { length: 48 },
  (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}:00`,
);

const clamp = (v: number, lo: number | null, hi: number | null) =>
  Math.min(hi ?? v, Math.max(lo ?? v, v));

export function VacationForm({
  entity,
  planned,
  vacation,
  onDone,
  onClose,
}: {
  entity: HassEntity;
  planned: Planned;
  /** null = a new one */
  vacation: Vacation | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const celsius = String(entity.attributes.temperature_unit ?? '').includes('C');
  const step = stepOf(entity);
  const { limits } = planned;

  const [v, setV] = useState<Vacation>(
    () =>
      (vacation && { ...vacation, name: shownName(vacation.name) }) ?? {
        name: freeName(planned),
        start: `${houseNow(1).slice(0, 10)}T09:00:00`,
        end: `${houseNow(8).slice(0, 10)}T17:00:00`,
        heat: clamp(celsius ? 17 : 62, limits.heatMin, limits.heatMax),
        cool: clamp(celsius ? 27 : 80, limits.coolMin, limits.coolMax),
        fan: 'auto',
        running: false,
      },
  );
  const set = (part: Partial<Vacation>) => {
    setErr('');
    setV((old) => ({ ...old, ...part }));
  };

  // every thermostat by default; an existing vacation: the ones that have it
  const hasIt = (t: (typeof planned.all)[number]) =>
    !!vacation && t.vacations.some((x) => sameName(x.name, vacation.name));
  const choices = planned.all.filter((t) => t.reachable && (!vacation || hasIt(t)));
  const [on, setOn] = useState<string[]>(() => choices.map((t) => t.sensor));
  const picked = choices.filter((t) => on.includes(t.sensor));
  const names = picked.map((t) => t.name).join(' and ');

  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  const run = (label: string, job: () => Promise<void>) => {
    setErr('');
    setBusy(label);
    job()
      .then(onDone)
      .catch((e: Error) => {
        setErr(e.message);
        setBusy('');
      });
  };

  const today = houseNow().slice(0, 10);
  const wrong = !v.name.trim()
    ? 'Give it a name'
    : v.end <= v.start
      ? 'It ends before it starts'
      : v.end <= houseNow()
        ? 'It has already ended'
        : !picked.length
          ? 'Pick a thermostat'
          : '';

  const setStartDay = (day: string) => {
    if (!day) return;
    const start = `${day}T${v.start.slice(11)}`;
    // the end moves along when the start passes it
    set({ start, ...(v.end <= start ? { end: `${addDaysTo(day, 7)}T${v.end.slice(11)}` } : {}) });
  };

  /** heat and cool push each other when they get closer than the thermostat allows */
  const nudge = (which: 'heat' | 'cool', by: number) => {
    const gap = limits.gap;
    if (which === 'heat') {
      const top = Math.min(limits.heatMax ?? Infinity, (limits.coolMax ?? Infinity) - gap);
      const heat = clamp((v.heat ?? 0) + by, limits.heatMin, top);
      set({ heat, cool: Math.max(v.cool ?? heat + gap, heat + gap) });
    } else {
      const low = Math.max(limits.coolMin ?? -Infinity, (limits.heatMin ?? -Infinity) + gap);
      const cool = clamp((v.cool ?? 0) + by, low, limits.coolMax);
      set({ cool, heat: Math.min(v.heat ?? cool - gap, cool - gap) });
    }
  };

  const when = (label: string, iso: string, min: string, day: (d: string) => void, time: (t: string) => void, locked = false) => {
    const t = iso.slice(11, 19);
    return (
      <>
        <span class={el.ccLabel}>{label}</span>
        {locked ? (
          <span>Running now, since {dayText(iso)}</span>
        ) : (
          <div class={styles.when}>
            <input
              type="date"
              value={iso.slice(0, 10)}
              min={min}
              aria-label={`${label}, day`}
              // a tap anywhere on it opens the calendar, not only the small icon
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker();
                } catch {
                  /* not in this browser: typing the date still works */
                }
              }}
              onChange={(e) => day(e.currentTarget.value)}
            />
            <select value={t} aria-label={`${label}, time`} onChange={(e) => time(e.currentTarget.value)}>
              {[...new Set([...HALF_HOURS, t])].sort().map((x) => (
                <option key={x} value={x}>
                  {clockText(`2000-01-01T${x}`)}
                </option>
              ))}
            </select>
          </div>
        )}
      </>
    );
  };

  const temp = (label: string, which: 'heat' | 'cool') => (
    <>
      <span class={el.ccLabel}>{label}</span>
      <div class={el.tempRow} role="group" aria-label={label}>
        <button type="button" class={el.tempBtn} onClick={() => nudge(which, -step)} aria-label="Lower">
          −
        </button>
        <span class={el.tempTarget}>{deg(v[which])}</span>
        <button type="button" class={el.tempBtn} onClick={() => nudge(which, step)} aria-label="Higher">
          +
        </button>
      </div>
    </>
  );

  return (
    <div class={el.pop}>
      <header class={el.popHead}>
        <button type="button" class={styles.back} onClick={onDone} disabled={!!busy} aria-label="Back">
          <MdiIcon names={['mdi:arrow-left']} />
        </button>
        <div class={el.popTitle}>
          <h2>{vacation ? 'Change vacation' : 'Add vacation'}</h2>
          <span>{choices.length > 1 ? 'ecobee' : planned.name}</span>
        </div>
        <button type="button" class={el.closeBtn} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <fieldset class={`${el.popBody} ${styles.form}`} disabled={!!busy}>
        <div class={el.climate}>
          <span class={el.ccLabel}>Name</span>
          <input
            type="text"
            class={styles.text}
            value={v.name}
            maxLength={60}
            aria-label="Name"
            onInput={(e) => set({ name: e.currentTarget.value })}
          />
          {when(
            'From',
            v.start,
            today,
            setStartDay,
            (t) => set({ start: `${v.start.slice(0, 10)}T${t}` }),
            v.running,
          )}
          {when(
            'Until',
            v.end,
            v.start.slice(0, 10) > today ? v.start.slice(0, 10) : today,
            (d) => d && set({ end: `${d}T${v.end.slice(11)}` }),
            (t) => set({ end: `${v.end.slice(0, 10)}T${t}` }),
          )}
          {temp('Heat to', 'heat')}
          {temp('Cool to', 'cool')}
          <span class={el.ccLabel}>Fan</span>
          <div class={el.modeRow} role="group" aria-label="Fan">
            {['auto', 'on'].map((f) => (
              <button
                key={f}
                type="button"
                class={`${el.modeBtn}${v.fan === f ? ` ${el.modeActive}` : ''}`}
                aria-pressed={v.fan === f}
                onClick={() => set({ fan: f })}
              >
                {f}
              </button>
            ))}
          </div>
          {choices.length > 1 && (
            <>
              <span class={el.ccLabel}>For</span>
              <div class={el.modeRow} role="group" aria-label="Thermostats">
                {choices.map((t) => {
                  const is = on.includes(t.sensor);
                  return (
                    <button
                      key={t.sensor}
                      type="button"
                      class={`${el.modeBtn}${is ? ` ${el.modeActive}` : ''}`}
                      aria-pressed={is}
                      onClick={() => {
                        setErr('');
                        setSure(false);
                        setOn(is ? on.filter((x) => x !== t.sensor) : [...on, t.sensor]);
                      }}
                    >
                      {is ? '✓ ' : ''}
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
        <p class={styles.note} data-bad={err ? '' : undefined} aria-live="polite">
          {err || busy || (sure ? `${vacation?.running ? 'End' : 'Delete'} it on ${names}?` : wrong)}
        </p>
        <div class={styles.actions}>
          {vacation && (
            <button
              type="button"
              class={styles.delete}
              data-sure={sure ? '' : undefined}
              disabled={!picked.length}
              onClick={() => {
                if (!sure) return setSure(true);
                run('Deleting it on ecobee…', () =>
                  deleteVacation(
                    picked.map((t) => t.sensor),
                    vacation.name,
                  ),
                );
              }}
            >
              {sure ? 'Tap again to confirm' : vacation.running ? 'End now' : 'Delete'}
            </button>
          )}
          <button
            type="button"
            class={styles.save}
            disabled={!!wrong}
            onClick={() =>
              run('Saving it on ecobee…', () =>
                saveVacation(
                  picked.map((t) => t.sensor),
                  // the app's code stays its name in ecobee unless a real name was typed
                  vacation && v.name === shownName(vacation.name) ? { ...v, name: vacation.name } : v,
                  vacation?.name,
                ),
              )
            }
          >
            Save
          </button>
        </div>
      </fieldset>
    </div>
  );
}
