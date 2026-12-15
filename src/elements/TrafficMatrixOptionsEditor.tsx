import { useEffect, useState } from 'preact/hooks';
import { OptionsDialog, Section, Field, WideField } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { TextSizeRow } from './TextSizeRow';
import { DEFAULT_FONT_SCALE } from '../lib/fontSizePresets';
import type { EditorProps } from './domainOptionsEditor';
import type { TrafficMatrixOptions } from './TrafficMatrix';
import {
  WINDOWS,
  appLabel,
  fetchNames,
  fetchTraffic,
  fmtAgo,
  fmtBytes,
  fmtStamp,
  type NameList,
  type TrafficData,
} from './trafficApi';
import { DEVICE_TYPES, deviceTypeInfo, guessDeviceType, isDeviceType, type DeviceType } from './deviceTypes';
import { TrafficGroupsEditor } from './TrafficGroupsEditor';
import { DevicePicture } from './DevicePicture';
import { TrafficSectionsEditor, placeName } from './TrafficSectionsEditor';
import {
  moveDevice,
  parsePlace,
  placeKey,
  placeOf,
  placedMacs,
  sectionsOf,
  type DeviceSection,
} from './trafficSections';
import opt from '../components/options.module.css';
import styles from './trafficMatrixOptions.module.css';

/**
 * Devices and apps are listed from the last 7 days of traffic, busiest
 * first. Ticking items switches that axis from "busiest N" to a fixed list
 * (in the order ticked); each item can also be renamed.
 */
export default function TrafficMatrixOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as TrafficMatrixOptions;
  const set = (patch: Partial<TrafficMatrixOptions>) => updateElementOptions(pageId, element.id, patch);
  const fontScale = typeof o.fontScale === 'number' ? o.fontScale : DEFAULT_FONT_SCALE;

  const [week, setWeek] = useState<TrafficData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devFilter, setDevFilter] = useState('');
  const [appFilter, setAppFilter] = useState('');

  const [allNames, setAllNames] = useState<NameList | null>(null);
  useEffect(() => {
    fetchNames()
      .then(setAllNames)
      .catch(() => {
        /* numbers instead of names */
      });
  }, []);

  useEffect(() => {
    fetchTraffic(604800, placedMacs(sectionsOf(o)))
      .then(setWeek)
      .catch((e: Error) => setError(e.message));
  }, []);

  const sections = sectionsOf(o);
  const placed = placedMacs(sections);
  /** sections replace the old devices / infraDevices / mediaDevices lists */
  const setSections = (next: DeviceSection[]) =>
    set({ sections: next, devices: undefined, infraDevices: undefined, mediaDevices: undefined });
  /** the section (and sub heading) a device's row is in, for the device list */
  const placeOptions = sections.flatMap((s) => [
    { key: placeKey({ section: s.id }), label: placeName(sections, { section: s.id }) },
    ...(s.groups ?? []).map((g) => ({
      key: placeKey({ section: s.id, group: g.id }),
      label: placeName(sections, { section: s.id, group: g.id }),
    })),
  ]);
  const viewOnlyAt = (mac: string) => {
    const p = placeOf(sections, mac);
    const s = p && sections.find((x) => x.id === p.section);
    return !!s && (!!s.viewOnly || !!(s.groups ?? []).find((g) => g.id === p?.group)?.viewOnly);
  };
  const apps = o.apps ?? [];

  /** '' = automatic (guessed from the name / UniFi) */
  const setType = (mac: string, t: DeviceType | '') => {
    const next = { ...(o.deviceTypes ?? {}) };
    if (t) next[mac] = t;
    else delete next[mac];
    set({ deviceTypes: next });
  };
  const autoType = (mac: string, name: string): DeviceType =>
    guessDeviceType(
      [o.deviceLabels?.[mac], name, week?.deviceNames?.[mac]],
      week?.seen?.[mac],
      viewOnlyAt(mac) ? 'server' : (sections.find((s) => s.id === placeOf(sections, mac)?.section)?.icon ?? 'other'),
    );

  const toggleIn = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const setLabel = (key: 'deviceLabels' | 'appLabels', id: string, value: string) => {
    const next = { ...(o[key] ?? {}) };
    if (value.trim()) next[id] = value;
    else delete next[id];
    set({ [key]: next });
  };

  // chosen-but-quiet devices/apps still need a row in the list
  const devRows = week
    ? [
        ...week.clients.map((c) => ({ mac: c.mac, name: c.name, total: c.total })),
        ...placed
          .filter((m, i, all) => all.indexOf(m) === i && !week.clients.some((c) => c.mac === m))
          .map((m) => ({ mac: m, name: week.deviceNames?.[m] ?? m, total: 0 })),
      ]
    : [];
  const appRows = week
    ? [
        ...week.apps,
        ...apps
          .filter((id) => !week.apps.some((a) => a.id === id))
          .map((id) => {
            const cat = Math.floor(id / 65536);
            return {
              id,
              cat,
              app: id % 65536,
              name: allNames?.apps[String(id)] ?? null,
              catName: allNames?.cats[String(cat)] ?? null,
              total: 0,
            };
          }),
      ]
    : [];

  const df = devFilter.trim().toLowerCase();
  const af = appFilter.trim().toLowerCase();

  return (
    <OptionsDialog
      title="Traffic matrix settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={620}
      withTitleOverride={false}
    >
      <Section title="Display">
        <Field label="Default window">
          <div class={opt.seg}>
            {WINDOWS.map((w) => (
              <button
                key={w.seconds}
                class={`${opt.segBtn}${(o.window ?? 1800) === w.seconds ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ window: w.seconds })}
              >
                {w.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Live speed column">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${o.showLive !== false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showLive: true })}
            >
              Show
            </button>
            <button
              class={`${opt.segBtn}${o.showLive === false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showLive: false })}
            >
              Hide
            </button>
          </div>
        </Field>
        <Field label="24 h download column">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${o.showDay !== false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showDay: true })}
            >
              Show
            </button>
            <button
              class={`${opt.segBtn}${o.showDay === false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showDay: false })}
            >
              Hide
            </button>
          </div>
        </Field>
        <Field label="“Other” column">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${o.showOther !== false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showOther: true })}
            >
              Show
            </button>
            <button
              class={`${opt.segBtn}${o.showOther === false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ showOther: false })}
            >
              Hide
            </button>
          </div>
        </Field>
        <Field label="Traffic flow look">
          <div class={opt.seg}>
            {(['strings', 'sankey'] as const).map((v) => (
              <button
                key={v}
                class={`${opt.segBtn}${(o.flowStyle ?? 'strings') === v ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ flowStyle: v })}
              >
                {v === 'strings' ? 'Strings' : 'Sankey'}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Device pictures">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${o.pictures !== false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ pictures: true })}
            >
              From UniFi
            </button>
            <button
              class={`${opt.segBtn}${o.pictures === false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ pictures: false })}
            >
              Symbols only
            </button>
          </div>
        </Field>
        <Field label="Last seen column">
          <div class={opt.seg}>
            {(
              [
                ['off', 'Off'],
                ['ago', '3 h ago'],
                ['time', 'Time'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                class={`${opt.segBtn}${(o.lastSeen ?? 'off') === v ? ` ${opt.segActive}` : ''}`}
                onClick={() => set({ lastSeen: v })}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Unidentified traffic">
          <div class={opt.seg}>
            <button
              class={`${opt.segBtn}${o.hideUnidentified === false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ hideUnidentified: false })}
            >
              Show
            </button>
            <button
              class={`${opt.segBtn}${o.hideUnidentified !== false ? ` ${opt.segActive}` : ''}`}
              onClick={() => set({ hideUnidentified: true })}
            >
              Hide
            </button>
          </div>
        </Field>
        <WideField label="Title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="Network traffic"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <TextSizeRow scale={fontScale} onChange={(pct) => set({ fontScale: pct })} />
      </Section>

      {error && (
        <Section title="UniFi">
          <p class={styles.note}>{error}</p>
        </Section>
      )}
      {!error && !week && (
        <Section title="UniFi">
          <p class={styles.note}>Loading devices and apps from the last 7 days…</p>
        </Section>
      )}

      {week && (
        <Section title={`Sections (${sections.length})`}>
          <TrafficSectionsEditor
            options={o}
            devices={devRows.map((d) => ({ mac: d.mac, name: o.deviceLabels?.[d.mac]?.trim() || d.name }))}
            onChange={setSections}
          />
        </Section>
      )}

      {week && (
        <Section title={`Devices (${placed.length} on the tile)`}>
          <p class={styles.note}>
            Every device from the last 7 days, busiest first. Pick the section (and sub heading) its row goes in;
            it lands at the end there. The grey time is when UniFi last saw that MAC: phones with a rotating private
            address leave old entries behind that stop being seen.
          </p>
          <input
            class={styles.filter}
            type="search"
            placeholder="Filter devices"
            value={devFilter}
            onInput={(e) => setDevFilter((e.target as HTMLInputElement).value)}
          />
          <div class={styles.list}>
            {devRows
              .filter((d) => !df || d.name.toLowerCase().includes(df) || d.mac.includes(df))
              .map((d) => (
                <div key={d.mac} class={`${styles.item} ${styles.devItem}`}>
                  <div class={styles.check}>
                    <DevicePicture
                      src={
                        o.pictures !== false && !isDeviceType(o.deviceTypes?.[d.mac])
                          ? week.pictures?.[d.mac]
                          : undefined
                      }
                      class={styles.pic}
                      fallback={
                        <svg class={styles.typeIcon} viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d={
                              deviceTypeInfo(
                                isDeviceType(o.deviceTypes?.[d.mac])
                                  ? (o.deviceTypes?.[d.mac] as DeviceType)
                                  : autoType(d.mac, d.name),
                              ).icon
                            }
                            fill="currentColor"
                          />
                        </svg>
                      }
                    />
                    <span class={styles.name} title={d.mac}>
                      {d.name}
                    </span>
                    <span
                      class={`${styles.seen}${week.seen?.[d.mac]?.online ? ` ${styles.seenOnline}` : ''}`}
                      title={
                        week.seen?.[d.mac]?.last
                          ? `Last seen ${fmtStamp(week.seen[d.mac].last)} · ${d.mac}`
                          : d.mac
                      }
                    >
                      {fmtAgo(week.seen?.[d.mac])}
                    </span>
                    <span class={styles.size}>{fmtBytes(d.total)}</span>
                  </div>
                  <select
                    class={`${styles.typeSelect}${placeOf(sections, d.mac) ? ` ${styles.placeOn}` : ''}`}
                    value={placeKey(placeOf(sections, d.mac))}
                    onChange={(e) =>
                      setSections(moveDevice(sections, d.mac, parsePlace((e.target as HTMLSelectElement).value)))
                    }
                    aria-label={`Section for ${d.name}`}
                  >
                    <option value="">Not on the tile</option>
                    {placeOptions.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <select
                    class={styles.typeSelect}
                    value={isDeviceType(o.deviceTypes?.[d.mac]) ? o.deviceTypes?.[d.mac] : ''}
                    onChange={(e) => setType(d.mac, (e.target as HTMLSelectElement).value as DeviceType | '')}
                    aria-label={`Device type for ${d.name}`}
                  >
                    <option value="">
                      Auto: {o.pictures !== false && week.pictures?.[d.mac] ? 'UniFi picture' : deviceTypeInfo(autoType(d.mac, d.name)).label}
                    </option>
                    {DEVICE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <input
                    class={styles.rename}
                    type="text"
                    placeholder="Rename"
                    value={o.deviceLabels?.[d.mac] ?? ''}
                    onInput={(e) => setLabel('deviceLabels', d.mac, (e.target as HTMLInputElement).value)}
                  />
                </div>
              ))}
          </div>
        </Section>
      )}

      {week && (
        <Section title={`Apps (${apps.length ? `${apps.length} chosen` : 'busiest'})`}>
          {apps.length === 0 && (
            <Field label="How many">
              <input
                class={opt.num}
                type="number"
                min={1}
                max={40}
                value={o.appCount ?? 8}
                onInput={(e) => set({ appCount: Number((e.target as HTMLInputElement).value) || 8 })}
              />
            </Field>
          )}
          <p class={styles.note}>
            {week.namesFromApiKey
              ? 'App names come from UniFi.'
              : 'Most apps show as numbers until the UniFi Network API key is set up. Rename the ones you recognise.'}
          </p>
          <input
            class={styles.filter}
            type="search"
            placeholder="Filter apps"
            value={appFilter}
            onInput={(e) => setAppFilter((e.target as HTMLInputElement).value)}
          />
          <div class={styles.list}>
            {appRows
              .filter((a) => {
                if (!af) return true;
                return `${appLabel(a, o.appLabels)} ${a.catName ?? ''} ${a.cat}/${a.app}`.toLowerCase().includes(af);
              })
              .map((a) => (
                <div key={a.id} class={styles.item}>
                  <label class={styles.check}>
                    <input
                      type="checkbox"
                      checked={apps.includes(a.id)}
                      onChange={() => set({ apps: toggleIn(apps, a.id) })}
                    />
                    <span class={styles.name}>
                      {appLabel(a)}
                      {a.catName && <span class={styles.cat}> · {a.catName}</span>}
                    </span>
                    <span class={styles.size}>{fmtBytes(a.total)}</span>
                  </label>
                  <input
                    class={styles.rename}
                    type="text"
                    placeholder="Rename"
                    value={o.appLabels?.[String(a.id)] ?? ''}
                    onInput={(e) => setLabel('appLabels', String(a.id), (e.target as HTMLInputElement).value)}
                  />
                </div>
              ))}
          </div>
        </Section>
      )}

      {week && (
        <Section title="Traffic groups">
          <TrafficGroupsEditor options={o} apps={appRows} appLabels={o.appLabels} onChange={set} />
        </Section>
      )}
    </OptionsDialog>
  );
}
