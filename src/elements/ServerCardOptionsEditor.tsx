import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { OptionsDialog, Section, Field, CheckItem, WideField } from '../components/OptionsDialog';
import { showToast } from '../components/Toast';
import { MdiIcon } from '../components/MdiIcon';
import { updateElementOptions } from '../lib/settings';
import { useEntity } from '../lib/ha/entities';
import {
  devices,
  deviceName,
  ensureRegistries,
  entityEntries,
  registriesLoaded,
  type DeviceEntry,
  type EntityEntry,
} from '../lib/ha/registries';
import { displayName } from '../lib/names';
import { DEFAULT_FONT_SCALE } from '../lib/fontSizePresets';
import { EntityPicker } from '../grid/EntityPicker';
import { TextSizeRow } from './TextSizeRow';
import { likeOf, ServerPopup, useDetailMetrics } from './ServerPopup';
import type { EditorProps } from './domainOptionsEditor';
import {
  autoSubtitle,
  cleanMetrics,
  defaults,
  findDisks,
  findDotGroups,
  guessIcon,
  isSkippedDisk,
  metricIcon,
  newMetricId,
  SERVER_ICONS,
  SHOW_LABEL,
  shortLabel,
  showIn,
  SINGLE_KINDS,
  suggest,
  ZONE_OF,
  ZONES,
  isMirror,
  type DiskDef,
  type ServerMetric,
  type ServerOptions,
  type ShowAs,
  type Zone,
} from './serverModel';
import opt from '../components/options.module.css';
import s from './serverCardOptions.module.css';

type Opts = ServerOptions & { fontScale?: number };

const stateOf = (id: string) => useEntity(id).peek();

/** devices that look like a computer: CPU, memory, disk or uptime sensors */
const MACHINE_RE = /(cpu|processor|memory|_ram_|ram_usage|disk_usage|_load_|uptime|up_since)/;

const TAPS: { id: ServerOptions['tap']; name: string }[] = [
  { id: undefined, name: 'Automatic' },
  { id: 'detail', name: 'The big view' },
  { id: 'reading', name: 'The reading' },
];

export default function ServerCardOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as Opts;
  const set = (patch: Partial<Opts>) => updateElementOptions(pageId, element.id, patch);
  // the card and its big view each have a list of metrics; the same rows edit
  // both. The big view follows the card until something is changed in it.
  const [part, setPart] = useState<'card' | 'big'>('card');
  const big = part === 'big';
  const detail = useDetailMetrics(o);
  const metrics = big ? detail.metrics : cleanMetrics(o.metrics);
  const setMetrics = (next: ServerMetric[]) =>
    set(big ? { detail: { ...o.detail, metrics: next } } : { metrics: next });
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<Zone | null>(null);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    ensureRegistries();
  }, []);
  const loaded = registriesLoaded.value;
  const device = o.deviceId ? devices.value.find((d) => d.id === o.deviceId) : undefined;
  const deviceEntities = useMemo(
    () =>
      o.deviceId
        ? entityEntries.value.filter((en) => en.device_id === o.deviceId && en.disabled_by === null)
        : [],
    [o.deviceId, entityEntries.value],
  );
  const devIds = deviceEntities.map((en) => en.entity_id);

  const pickDevice = (d: DeviceEntry) => {
    const like = likeOf(d);
    const patch: Partial<Opts> = {
      deviceId: d.id,
      deviceName: like.name,
      deviceSub: autoSubtitle(like),
    };
    const sug = suggest(like, entityEntries.peek(), stateOf);
    if (!o.icon) patch.icon = sug.icon;
    if (cleanMetrics(o.metrics).length === 0) {
      patch.metrics = sug.metrics;
      if (!o.uptimeEntity) patch.uptimeEntity = sug.uptimeEntity;
    }
    set(patch);
  };

  const fillSuggested = () => {
    if (!device) return;
    const before = { metrics: o.metrics, uptimeEntity: o.uptimeEntity };
    const sug = suggest(likeOf(device), entityEntries.peek(), stateOf);
    set({ metrics: sug.metrics, uptimeEntity: sug.uptimeEntity ?? o.uptimeEntity });
    showToast({
      message: `${sug.metrics.length} suggested metrics put in`,
      actionLabel: 'Undo',
      onAction: () => set(before),
    });
  };

  const patchMetric = (id: string, patch: Partial<ServerMetric>) =>
    setMetrics(metrics.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const removeMetric = (id: string) => {
    const before: Partial<Opts> = big ? { detail: o.detail } : { metrics: o.metrics };
    setMetrics(metrics.filter((m) => m.id !== id));
    showToast({ message: 'Metric removed', actionLabel: 'Undo', onAction: () => set(before) });
  };

  const followCard = () => {
    const before = { detail: o.detail };
    set({ detail: { ...o.detail, metrics: undefined } });
    showToast({ message: 'The big view is automatic again', actionLabel: 'Undo', onAction: () => set(before) });
  };

  /** move up/down among the metrics in the same part of the card */
  const move = (id: string, dir: -1 | 1) => {
    const i = metrics.findIndex((m) => m.id === id);
    if (i < 0) return;
    const zone = ZONE_OF[metrics[i].show];
    let j = i + dir;
    while (j >= 0 && j < metrics.length && ZONE_OF[metrics[j].show] !== zone) j += dir;
    if (j < 0 || j >= metrics.length) return;
    const next = [...metrics];
    [next[i], next[j]] = [next[j], next[i]];
    setMetrics(next);
  };

  const addEntity = (zone: Zone, entityId: string) => {
    if (metrics.some((m) => m.entity === entityId)) return;
    const show = showIn(zone, stateOf(entityId), entityId);
    const m: ServerMetric = { id: newMetricId(), show, entity: entityId };
    setMetrics([...metrics, m]);
  };

  const used = new Set(metrics.flatMap((m) => [m.entity, m.sub].filter((x): x is string => !!x)));
  const disks = findDisks(devIds).filter((d) => !isSkippedDisk(d.key));
  const groups = findDotGroups(devIds);
  const hasBays = metrics.some((m) => m.show === 'bays');
  const missingGroups = groups.filter((g) => !metrics.some((m) => m.show === 'dots' && m.label === g.label));
  const uptimeChoices = deviceEntities
    .map((en) => en.entity_id)
    .filter((id) => {
      const e = stateOf(id);
      const dc = e?.attributes.device_class;
      return id.startsWith('sensor.') && (dc === 'timestamp' || dc === 'uptime' || /uptime|up_since/.test(id));
    });
  if (o.uptimeEntity && !uptimeChoices.includes(o.uptimeEntity)) uptimeChoices.push(o.uptimeEntity);

  return (
    <OptionsDialog title="Server card settings" pageId={pageId} element={element} onClose={onClose} maxWidth={640}>
      <Section
        title="Machine"
        info="The Home Assistant device this card is about: a server, router, Raspberry Pi or virtual machine. Its name and model fill in the card's title, and picking it puts in a good first set of metrics, which you can change below."
      >
        <DevicePicker current={device} loaded={loaded} onPick={pickDevice} />
        <WideField label="Name">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder={o.deviceName || 'Server'}
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <WideField label="Second line (type - for none)">
          <input
            type="text"
            value={o.subtitle ?? ''}
            placeholder={o.deviceSub || 'Model and version'}
            onInput={(e) => set({ subtitle: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <Field label="Icon">
          <div class={opt.iconRow}>
            {SERVER_ICONS.map((i) => (
              <button
                key={i.id}
                type="button"
                class={`${opt.iconBtn}${(o.icon ?? 'server') === i.id ? ` ${opt.iconBtnActive}` : ''}`}
                onClick={() => set({ icon: i.id })}
                title={i.name}
                aria-label={i.name}
              >
                <MdiIcon names={[i.mdi]} />
              </button>
            ))}
          </div>
        </Field>
        <Field
          label="Up for"
          info={`Shows "up 56 d" in the corner, from a sensor with the time the machine started or how long it has been up.`}
        >
          <select
            value={o.uptimeEntity ?? ''}
            onChange={(e) => set({ uptimeEntity: (e.target as HTMLSelectElement).value || undefined })}
          >
            <option value="">Don't show</option>
            {uptimeChoices.map((id) => (
              <option key={id} value={id}>
                {nameOf(id, o.deviceName)}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section
        title="Metrics"
        info={
          <>
            The card and its big view (a large window that opens when you tap the card) each have their own
            metrics. Any Home Assistant entity can go on them. "Show as" picks how it looks, and that also
            decides where it goes: dials, numbers and tiles sit side by side at the top, meters and
            groups run full width in the middle, chips and status lights wrap along the bottom. Use the
            arrows to change the order within a part. ★ metrics are the ones a small card shows.
          </>
        }
      >
        <div class={opt.seg} role="group" aria-label="Which metrics">
          {(['card', 'big'] as const).map((p) => (
            <button
              key={p}
              type="button"
              class={`${opt.segBtn}${part === p ? ` ${opt.segActive}` : ''}`}
              aria-pressed={part === p}
              onClick={() => {
                setPart(p);
                setEditing(null);
                setAdding(null);
              }}
            >
              {p === 'card' ? 'On the card' : 'In the big view'}
            </button>
          ))}
        </div>
        {big && (
          <>
            <Field
              label="A tap on the card opens"
              info="Automatic: a small card opens the big view. On a larger card a tap on a reading opens that reading, and a tap on the card's name opens the big view."
            >
              <select
                value={o.tap ?? ''}
                onChange={(e) => set({ tap: ((e.target as HTMLSelectElement).value || undefined) as Opts['tap'] })}
              >
                {TAPS.map((t) => (
                  <option key={t.name} value={t.id ?? ''}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <div class={s.bigNote}>
              <p class={opt.dim}>
                {detail.auto
                  ? 'Automatic: everything on the card, plus the rest of what this machine has. Change anything below to make it your own.'
                  : 'This is your own list. Changes on the card no longer show up here.'}
              </p>
              <button type="button" class={opt.segBtn} onClick={() => setPreview(true)}>
                Show it
              </button>
            </div>
          </>
        )}
        {metrics.length === 0 && <p class={opt.dim}>No metrics yet. Pick a machine above, or add them below.</p>}
        {ZONES.map((z) => {
          const list = metrics.filter((m) => ZONE_OF[m.show] === z.id);
          const open = adding === z.id;
          return (
            <div key={z.id} class={s.zone}>
              <div class={s.zoneHead}>
                <span>{z.name}</span>
                <button
                  type="button"
                  class={s.zoneAdd}
                  aria-expanded={open}
                  aria-label={open ? 'Done adding' : `Add to: ${z.name}`}
                  onClick={() => setAdding(open ? null : z.id)}
                >
                  {open ? 'Done' : '+ Add'}
                </button>
              </div>
              {open && (
                <AddMetric
                  key={`${part}-${z.id}`}
                  zone={z.id}
                  deviceEntities={deviceEntities}
                  deviceLabel={o.deviceName}
                  used={used}
                  onAdd={(id) => addEntity(z.id, id)}
                >
                  {z.id === 'middle' && ((disks.length > 0 && !hasBays) || missingGroups.length > 0) && (
                    <>
                      {disks.length > 0 && !hasBays && (
                        <button
                          type="button"
                          class={opt.segBtn}
                          onClick={() =>
                            setMetrics([
                              ...metrics,
                              { id: newMetricId(), show: 'bays', label: 'Drives', disks: disks.map((d) => d.disk) },
                            ])
                          }
                        >
                          + Drive bays ({disks.length})
                        </button>
                      )}
                      {missingGroups.map((g) => (
                        <button
                          key={g.label}
                          type="button"
                          class={opt.segBtn}
                          onClick={() =>
                            setMetrics([
                              ...metrics,
                              { id: newMetricId(), show: 'dots', label: g.label, entities: g.entities },
                            ])
                          }
                        >
                          + {g.label} as dots ({g.entities.length})
                        </button>
                      ))}
                    </>
                  )}
                </AddMetric>
              )}
              {list.map((m, i) => (
                <MetricRow
                  key={m.id}
                  m={m}
                  big={big}
                  deviceName={o.deviceName ?? ''}
                  first={i === 0}
                  last={i === list.length - 1}
                  open={editing === m.id}
                  onToggle={() => setEditing(editing === m.id ? null : m.id)}
                  onMove={(d) => move(m.id, d)}
                  onPatch={(p) => patchMetric(m.id, p)}
                  onRemove={() => removeMetric(m.id)}
                  devIds={devIds}
                />
              ))}
              {list.length === 0 && !open && <p class={s.zoneEmpty}>Nothing here yet.</p>}
            </div>
          );
        })}
        {!big && device && (
          <div class={s.inline}>
            <button type="button" class={opt.segBtn} onClick={fillSuggested}>
              Start over with suggested metrics
            </button>
          </div>
        )}
        {big && !detail.auto && (
          <div class={s.inline}>
            <button type="button" class={opt.segBtn} onClick={followCard}>
              Back to automatic
            </button>
          </div>
        )}
      </Section>

      <Section title={big ? 'Text in the big view' : 'Text'}>
        {big ? (
          <TextSizeRow
            scale={typeof o.detail?.fontScale === 'number' ? o.detail.fontScale : DEFAULT_FONT_SCALE}
            onChange={(pct) => set({ detail: { ...o.detail, fontScale: pct } })}
          />
        ) : (
          <TextSizeRow
            scale={typeof o.fontScale === 'number' ? o.fontScale : DEFAULT_FONT_SCALE}
            onChange={(pct) => set({ fontScale: pct })}
          />
        )}
      </Section>
      {preview && <ServerPopup options={o} preview onClose={() => setPreview(false)} />}
    </OptionsDialog>
  );
}

function nameOf(id: string, deviceLabel = ''): string {
  const e = useEntity(id).value;
  return shortLabel(e ? displayName(e, id) : id, deviceLabel);
}

/* ---------- machine ---------- */

function DevicePicker({
  current,
  loaded,
  onPick,
}: {
  current: DeviceEntry | undefined;
  loaded: boolean;
  onPick: (d: DeviceEntry) => void;
}) {
  const [open, setOpen] = useState(!current);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);

  const machines = useMemo(() => {
    const score = new Map<string, number>();
    for (const en of entityEntries.value) {
      if (!en.device_id || en.disabled_by !== null) continue;
      if (MACHINE_RE.test(en.entity_id)) score.set(en.device_id, (score.get(en.device_id) ?? 0) + 1);
    }
    return score;
  }, [entityEntries.value]);

  const isMachine = (d: DeviceEntry) => (machines.get(d.id) ?? 0) >= 2;
  const needle = q.trim().toLowerCase();
  const list = devices.value
    .filter((d) => deviceName(d))
    .filter((d) => all || needle || isMachine(d))
    .filter(
      (d) =>
        !needle ||
        `${deviceName(d)} ${d.model ?? ''} ${d.manufacturer ?? ''}`.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        Number(isMachine(b)) - Number(isMachine(a)) || deviceName(a).localeCompare(deviceName(b)),
    );

  return (
    <>
      <div class={opt.summary}>
        <span class={opt.summaryText}>
          <span class={opt.summaryName}>{current ? deviceName(current) : 'No machine picked'}</span>
          {current && <span class={opt.summaryId}>{autoSubtitle(likeOf(current)) || current.manufacturer}</span>}
        </span>
        <button type="button" class={opt.segBtn} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Done' : current ? 'Change…' : 'Choose…'}
        </button>
      </div>
      {open && (
        <div class={s.picker}>
          <input
            type="search"
            class={s.search}
            placeholder="Search devices"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          {!loaded ? (
            <p class={opt.dim}>Loading devices from Home Assistant…</p>
          ) : (
            <ul class={s.devList}>
              {list.slice(0, 60).map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    class={s.devBtn}
                    data-on={current?.id === d.id || undefined}
                    onClick={() => {
                      onPick(d);
                      setOpen(false);
                    }}
                  >
                    <MdiIcon names={[SERVER_ICONS.find((i) => i.id === guessIcon(likeOf(d)))!.mdi]} />
                    <span>
                      <b>{deviceName(d)}</b>
                      <small>{[d.manufacturer, autoSubtitle(likeOf(d))].filter(Boolean).join(' · ')}</small>
                    </span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li class={opt.dim}>No devices match.</li>}
            </ul>
          )}
          {!q && (
            <label class={opt.checkItem}>
              <input type="checkbox" checked={all} onChange={(e) => setAll((e.target as HTMLInputElement).checked)} />
              <span class={opt.checkName}>Show every device, not just ones that look like a computer</span>
            </label>
          )}
        </div>
      )}
    </>
  );
}

/* ---------- one metric ---------- */

function MetricRow({
  m,
  big,
  deviceName: devName,
  first,
  last,
  open,
  onToggle,
  onMove,
  onPatch,
  onRemove,
  devIds,
}: {
  m: ServerMetric;
  /** a row of the big view: no ★ (that is for small cards) */
  big: boolean;
  deviceName: string;
  first: boolean;
  last: boolean;
  open: boolean;
  onToggle: () => void;
  onMove: (dir: -1 | 1) => void;
  onPatch: (p: Partial<ServerMetric>) => void;
  onRemove: () => void;
  devIds: string[];
}) {
  const group = m.show === 'bays' || m.show === 'dots';
  const e = m.entity ? useEntity(m.entity).value : undefined;
  const auto = m.entity ? shortLabel(e ? displayName(e, m.entity) : m.entity, devName) : m.show === 'bays' ? 'Drives' : 'Running';
  const icon =
    m.show === 'bays'
      ? 'mdi:harddisk'
      : m.show === 'dots'
        ? /vm/i.test(m.label ?? '')
          ? 'mdi:monitor'
          : 'mdi:docker'
        : metricIcon(e, m.entity ?? '');
  const detail =
    m.show === 'bays'
      ? `${m.disks?.length ?? 0} drives`
      : m.show === 'dots'
        ? `${m.entities?.length ?? 0} entities`
        : m.entity;

  return (
    <div class={s.row} data-open={open || undefined}>
      <div class={s.rowMain}>
        <span class={s.arrows}>
          <button type="button" disabled={first} onClick={() => onMove(-1)} aria-label="Move up">
            ▲
          </button>
          <button type="button" disabled={last} onClick={() => onMove(1)} aria-label="Move down">
            ▼
          </button>
        </span>
        <MdiIcon names={[icon]} class={s.rowIcon} />
        <span class={s.rowName}>
          <b>{m.label?.trim() || auto}</b>
          <small>{detail}</small>
        </span>
        {group ? (
          <span class={s.kind}>{SHOW_LABEL[m.show]}</span>
        ) : (
          <select
            class={s.kindSel}
            value={m.show}
            onChange={(ev) => onPatch({ show: (ev.target as HTMLSelectElement).value as ShowAs })}
            aria-label="Show as"
          >
            {SINGLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {SHOW_LABEL[k]}
              </option>
            ))}
          </select>
        )}
        {!big && (
          <button
            type="button"
            class={s.star}
            data-on={m.star || undefined}
            onClick={() => onPatch({ star: !m.star })}
            aria-label={m.star ? 'Shown on the small card' : 'Not on the small card'}
            title="Show on the small card"
          >
            {m.star ? '★' : '☆'}
          </button>
        )}
        <button type="button" class={s.small} aria-expanded={open} onClick={onToggle} title="More settings">
          ✎
        </button>
        <button type="button" class={s.small} onClick={onRemove} aria-label="Remove" title="Remove">
          ✕
        </button>
      </div>
      {open && (
        <div class={s.more}>
          <WideField label="Name on the card">
            <input
              type="text"
              value={m.label ?? ''}
              placeholder={auto}
              onInput={(ev) => onPatch({ label: (ev.target as HTMLInputElement).value })}
            />
          </WideField>
          {m.show === 'bays' && <BaysEditor m={m} devIds={devIds} onPatch={onPatch} />}
          {m.show === 'dots' && big && (
            <CheckItem
              checked={m.names !== false}
              onChange={(v) => onPatch({ names: v ? undefined : false })}
              label="Names next to the dots"
            />
          )}
          {m.show === 'dots' && <DotsEditor m={m} devIds={devIds} deviceName={devName} onPatch={onPatch} />}
          {!group && <SingleEditor m={m} onPatch={onPatch} devName={devName} />}
        </div>
      )}
    </div>
  );
}

const numOrUndef = (v: string): number | undefined => {
  const n = Number(v);
  return v.trim() === '' || !Number.isFinite(n) ? undefined : n;
};

function SingleEditor({
  m,
  onPatch,
  devName,
}: {
  m: ServerMetric;
  onPatch: (p: Partial<ServerMetric>) => void;
  devName: string;
}) {
  const e = m.entity ? useEntity(m.entity).value : undefined;
  const numeric = !!e && e.state.trim() !== '' && Number.isFinite(Number(e.state));
  const d = defaults(e);
  const [pick, setPick] = useState<'entity' | 'sub' | null>(null);
  const unit = typeof e?.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : '';
  const num = (key: 'min' | 'max' | 'warn' | 'bad', label: string, ph: number | undefined) => (
    <label class={s.numField}>
      <span>{label}</span>
      <input
        type="number"
        value={m[key] ?? ''}
        placeholder={ph === undefined ? '—' : String(ph)}
        onInput={(ev) => onPatch({ [key]: numOrUndef((ev.target as HTMLInputElement).value) })}
      />
    </label>
  );
  return (
    <>
      <Field label="Entity">
        <span class={s.inline}>
          <code class={s.code}>{m.entity}</code>
          <button type="button" class={opt.segBtn} onClick={() => setPick(pick === 'entity' ? null : 'entity')}>
            {pick === 'entity' ? 'Done' : 'Change…'}
          </button>
        </span>
      </Field>
      {pick === 'entity' && (
        <EntityPicker
          current={m.entity}
          onPick={(id) => {
            onPatch({ entity: id });
            setPick(null);
          }}
        />
      )}
      {numeric && (
        <>
          <div class={s.nums}>
            {num('min', `Scale from${unit ? ` (${unit})` : ''}`, d.min)}
            {num('max', 'to', d.max)}
            {num('warn', 'Amber from', d.warn)}
            {num('bad', 'Red from', d.bad)}
          </div>
          <CheckItem
            checked={!!m.fullOk}
            onChange={(v) => onPatch({ fullOk: v || undefined })}
            label="Full is normal"
            info="For something that is meant to be full, like a camera recorder's disk that records over the oldest video: no amber or red, however high it gets."
          />
        </>
      )}
      <Field
        label="Second line"
        info="A small line under the value, read from another entity: for example the memory used (31 GB) under a memory dial."
      >
        <span class={s.inline}>
          {m.sub ? <code class={s.code}>{nameOf(m.sub, devName)}</code> : <span class={opt.dim}>None</span>}
          <button type="button" class={opt.segBtn} onClick={() => setPick(pick === 'sub' ? null : 'sub')}>
            {pick === 'sub' ? 'Done' : m.sub ? 'Change…' : 'Choose…'}
          </button>
          {m.sub && (
            <button type="button" class={opt.segBtn} onClick={() => onPatch({ sub: undefined })}>
              Clear
            </button>
          )}
        </span>
      </Field>
      {pick === 'sub' && (
        <EntityPicker
          current={m.sub}
          onPick={(id) => {
            onPatch({ sub: id });
            setPick(null);
          }}
        />
      )}
    </>
  );
}

function BaysEditor({
  m,
  devIds,
  onPatch,
}: {
  m: ServerMetric;
  devIds: string[];
  onPatch: (p: Partial<ServerMetric>) => void;
}) {
  const chosen = m.disks ?? [];
  const found = findDisks(devIds)
    .filter((d) => !isSkippedDisk(d.key))
    .map((d) => d.disk);
  // the disks on the card first (in their order), then the ones not on it
  const keyOf = (d: DiskDef) => d.usage ?? d.health ?? d.spin ?? d.name;
  const onCard = new Set(chosen.map(keyOf));
  const rows = [...chosen, ...found.filter((d) => !onCard.has(keyOf(d)))];
  const hasUse = (d: DiskDef) => !!d.usage && Number.isFinite(Number(useEntity(d.usage).value?.state));
  const toggle = (d: DiskDef) =>
    onPatch({ disks: onCard.has(keyOf(d)) ? chosen.filter((x) => keyOf(x) !== keyOf(d)) : [...chosen, d] });
  const rename = (d: DiskDef, name: string) =>
    onPatch({ disks: chosen.map((x) => (keyOf(x) === keyOf(d) ? { ...x, name } : x)) });
  return (
    <div class={s.checkList}>
      <span class={s.listHead}>Drives on the card</span>
      {rows.map((d) => (
        <div key={keyOf(d)} class={s.diskRow}>
          <input type="checkbox" checked={onCard.has(keyOf(d))} onChange={() => toggle(d)} aria-label={d.name} />
          <input
            type="text"
            value={d.name}
            disabled={!onCard.has(keyOf(d))}
            onInput={(ev) => rename(d, (ev.target as HTMLInputElement).value)}
          />
          <small>{isMirror(d, rows, hasUse) ? 'mirror · only with a problem' : [d.usage ? 'use' : '', d.spin ? 'spin' : '', d.health ? 'health' : ''].filter(Boolean).join(' · ')}</small>
        </div>
      ))}
      <WideField label="Amber / red from (% full)">
        <span class={s.nums}>
          <input
            type="number"
            value={m.warn ?? ''}
            placeholder="85"
            onInput={(ev) => onPatch({ warn: numOrUndef((ev.target as HTMLInputElement).value) })}
          />
          <input
            type="number"
            value={m.bad ?? ''}
            placeholder="95"
            onInput={(ev) => onPatch({ bad: numOrUndef((ev.target as HTMLInputElement).value) })}
          />
        </span>
      </WideField>
    </div>
  );
}

function DotsEditor({
  m,
  devIds,
  deviceName: devName,
  onPatch,
}: {
  m: ServerMetric;
  devIds: string[];
  deviceName: string;
  onPatch: (p: Partial<ServerMetric>) => void;
}) {
  const chosen = m.entities ?? [];
  const group = findDotGroups(devIds).find((g) => g.label === m.label) ?? findDotGroups(devIds)[0];
  const rows = [...new Set([...chosen, ...(group?.entities ?? [])])];
  const toggle = (id: string) =>
    onPatch({ entities: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });
  return (
    <div class={s.checkList}>
      <span class={s.listHead}>
        One dot each ({chosen.length} of {rows.length})
        <button type="button" class={opt.segBtn} onClick={() => onPatch({ entities: rows })}>
          All
        </button>
        <button type="button" class={opt.segBtn} onClick={() => onPatch({ entities: [] })}>
          None
        </button>
      </span>
      <div class={s.dotGrid}>
        {rows.map((id) => (
          <label key={id} class={s.dotItem}>
            <input type="checkbox" checked={chosen.includes(id)} onChange={() => toggle(id)} />
            <span>{nameOf(id, devName).replace(/^(container|vm)\s+/i, '')}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/* ---------- adding ---------- */

function AddMetric({
  zone,
  deviceEntities,
  deviceLabel,
  used,
  onAdd,
  children,
}: {
  zone: Zone;
  deviceEntities: EntityEntry[];
  deviceLabel?: string;
  used: Set<string>;
  onAdd: (id: string) => void;
  /** more to add in this part: the machine's groups */
  children?: ComponentChildren;
}) {
  const [any, setAny] = useState(deviceEntities.length === 0);
  const [q, setQ] = useState('');
  // opened from a heading low in the window: bring the list into view
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.scrollIntoView({ block: 'nearest' }), []);
  const free = deviceEntities
    .map((en) => en.entity_id)
    // one entity per container is what the dots are for
    .filter((id) => !used.has(id) && !/_container_(?!updates_available)/.test(id))
    .filter((id) => /^(sensor|binary_sensor|update|switch|number)\./.test(id))
    // a meter needs a number
    .filter((id) => zone !== 'middle' || isNumber(stateOf(id)?.state))
    .filter((id) => !q || `${id} ${nameOf(id, deviceLabel)}`.toLowerCase().includes(q.toLowerCase()))
    .sort();
  return (
    <div class={s.add} ref={box}>
      <div class={s.inline}>
        {deviceEntities.length > 0 && (
          <button
            type="button"
            class={`${opt.segBtn}${any ? '' : ` ${opt.segActive}`}`}
            aria-pressed={!any}
            onClick={() => setAny(false)}
          >
            From {deviceLabel || 'this machine'}
          </button>
        )}
        <button
          type="button"
          class={`${opt.segBtn}${any ? ` ${opt.segActive}` : ''}`}
          aria-pressed={any}
          onClick={() => setAny(true)}
        >
          Any entity
        </button>
        {children}
      </div>
      {any ? (
        <EntityPicker onPick={onAdd} />
      ) : (
        <div class={s.picker}>
          <input
            type="search"
            class={s.search}
            placeholder="Search this machine's entities"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          <ul class={s.devList}>
            {free.map((id) => (
              <FreeEntity key={id} id={id} zone={zone} deviceLabel={deviceLabel} onAdd={onAdd} />
            ))}
            {free.length === 0 && (
              <li class={opt.dim}>{q ? 'Nothing matches.' : 'Nothing left from this machine for this part.'}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

const isNumber = (v: string | undefined) => !!v?.trim() && Number.isFinite(Number(v));

function FreeEntity({
  id,
  zone,
  deviceLabel,
  onAdd,
}: {
  id: string;
  zone: Zone;
  deviceLabel?: string;
  onAdd: (id: string) => void;
}) {
  const e = useEntity(id).value;
  const unit = typeof e?.attributes.unit_of_measurement === 'string' ? ` ${e.attributes.unit_of_measurement}` : '';
  const state = e ? `${e.state}${unit}` : '';
  return (
    <li>
      <button type="button" class={s.devBtn} onClick={() => onAdd(id)}>
        <MdiIcon names={[metricIcon(e, id)]} />
        <span>
          <b>{shortLabel(e ? displayName(e, id) : id, deviceLabel ?? '')}</b>
          <small>
            {id} · {state}
          </small>
        </span>
        <em class={s.addAs}>{SHOW_LABEL[showIn(zone, e, id)]}</em>
      </button>
    </li>
  );
}
