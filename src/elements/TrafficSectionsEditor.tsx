import { Glyph } from '../components/Glyph';
import { useState } from 'preact/hooks';
import { DEVICE_TYPES, type DeviceType } from './deviceTypes';
import {
  moveDevice,
  newId,
  placeOf,
  sectionsOf,
  shift,
  type DeviceGroup,
  type DeviceSection,
  type Place,
  type SectionOptions,
} from './trafficSections';
import styles from './trafficMatrixOptions.module.css';
import opt from '../components/options.module.css';

export interface PickDevice {
  mac: string;
  name: string;
  /** small grey text after the name, e.g. when UniFi last saw it */
  hint?: string;
}

/**
 * The tile's device sections and their sub headings: rename, reorder, add,
 * delete, view only, and which devices go where (in row order). A device is
 * in one place at most; adding it somewhere takes it out of where it was.
 */
export function TrafficSectionsEditor({
  options,
  devices,
  onChange,
}: {
  options: SectionOptions;
  /** every device seen in the last 7 days (busiest first) plus the placed ones */
  devices: PickDevice[];
  onChange: (sections: DeviceSection[]) => void;
}) {
  const sections = sectionsOf(options);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  /** where the "add a device" search is: section id or section/group */
  const [addTo, setAddTo] = useState<string | null>(null);
  /** chip showing its move buttons */
  const [sel, setSel] = useState<string | null>(null);

  const nameOf = (mac: string) => devices.find((d) => d.mac === mac)?.name ?? mac;
  const patchSection = (id: string, patch: Partial<DeviceSection>) =>
    onChange(sections.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const patchGroup = (sid: string, gid: string, patch: Partial<DeviceGroup>) =>
    onChange(
      sections.map((s) =>
        s.id === sid ? { ...s, groups: (s.groups ?? []).map((g) => (g.id === gid ? { ...g, ...patch } : g)) } : s,
      ),
    );

  const addSection = () => {
    const id = newId('s');
    onChange([...sections, { id, title: 'New section', devices: [], groups: [] }]);
    setOpen(id);
  };
  const removeSection = (id: string) => {
    onChange(sections.filter((s) => s.id !== id));
    setOpen(null);
  };
  const addGroup = (s: DeviceSection) => {
    const gid = newId('g');
    patchSection(s.id, { groups: [...(s.groups ?? []), { id: gid, title: 'New sub heading', devices: [] }] });
    setAddTo(`${s.id}/${gid}`);
    setFilter('');
  };
  const removeGroup = (s: DeviceSection, gid: string) => {
    // its devices stay in the section, without a sub heading
    const g = (s.groups ?? []).find((x) => x.id === gid);
    patchSection(s.id, {
      devices: [...s.devices, ...(g?.devices ?? [])],
      groups: (s.groups ?? []).filter((x) => x.id !== gid),
    });
  };

  const f = filter.trim().toLowerCase();

  /** the device chips of one place, with move buttons on the tapped chip */
  const chips = (list: string[], place: Place, setList: (l: string[]) => void, emptyNote: string) => {
    const key = place.group ? `${place.section}/${place.group}` : place.section;
    const adding = addTo === key;
    const candidates = adding
      ? devices.filter((d) => !list.includes(d.mac) && (!f || `${d.name} ${d.mac}`.toLowerCase().includes(f)))
      : [];
    return (
      <>
        <div class={styles.chips}>
          {list.length === 0 && <span class={styles.note}>{emptyNote}</span>}
          {list.map((mac, i) => {
            const on = sel === `${key}|${mac}`;
            return (
              <span key={mac} class={`${styles.chip}${on ? ` ${styles.chipOn}` : ''}`}>
                <span
                  class={styles.chipName}
                  role="button"
                  tabIndex={0}
                  title={mac}
                  onClick={() => setSel(on ? null : `${key}|${mac}`)}
                >
                  {nameOf(mac)}
                </span>
                {on && (
                  <>
                    <button disabled={i === 0} onClick={() => setList(shift(list, i, -1))} aria-label="Move up">
                      ‹
                    </button>
                    <button
                      disabled={i === list.length - 1}
                      onClick={() => setList(shift(list, i, 1))}
                      aria-label="Move down"
                    >
                      ›
                    </button>
                  </>
                )}
                <button onClick={() => onChange(moveDevice(sections, mac, null))} aria-label={`Take ${nameOf(mac)} out`}>
                  ×
                </button>
              </span>
            );
          })}
          {!adding && (
            <button
              class={styles.addChip}
              onClick={() => {
                setAddTo(key);
                setFilter('');
              }}
            >
              + Add devices
            </button>
          )}
        </div>
        {adding && (
          <>
            <input
              class={styles.filter}
              type="search"
              placeholder="Type to search devices"
              value={filter}
              onInput={(e) => setFilter((e.target as HTMLInputElement).value)}
            />
            <div class={styles.chips}>
              {candidates.slice(0, f ? 40 : 16).map((d) => {
                const now = placeOf(sections, d.mac);
                const where = now ? placeName(sections, now) : '';
                return (
                  <button
                    key={d.mac}
                    class={styles.addChip}
                    title={where ? `Now in ${where}: moves it here` : d.mac}
                    onClick={() => onChange(moveDevice(sections, d.mac, place))}
                  >
                    + {d.name}
                    {d.hint && <span class={styles.chipWhere}>{'\u00a0'}· {d.hint}</span>}
                    {where && <span class={styles.chipWhere}>{'\u00a0'}· now in {where}</span>}
                  </button>
                );
              })}
              {f && candidates.length === 0 && <span class={styles.note}>No device with that name.</span>}
              <button class={styles.linkBtn} onClick={() => setAddTo(null)}>
                Done adding
              </button>
            </div>
          </>
        )}
      </>
    );
  };

  return (
    <>
      <p class={styles.note}>
        This is where you choose which devices the tile shows. Open a section and tap <b>+ Add devices</b>; a device
        can only be in one place, so adding it somewhere moves it there. Sub headings group devices inside a section
        (for example everything of one person, or all Alexas). Tap a device chip to move it up or down, × takes it
        off the tile. View only sections can't be blocked from the tile (servers, network gear). A section without
        devices can show the busiest devices instead; an empty heading is not shown.
      </p>
      <div class={styles.groupList}>
        {sections.map((s, si) => {
          const isOpen = open === s.id;
          const groups = s.groups ?? [];
          const count = s.devices.length + groups.reduce((n, g) => n + g.devices.length, 0);
          return (
            <div key={s.id} class={styles.group}>
              <button class={styles.groupHead} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>
                {s.icon ? (
                  <svg class={styles.typeIcon} viewBox="0 0 24 24" aria-hidden="true">
                    <Glyph name={s.icon} d={DEVICE_TYPES.find((t) => t.id === s.icon)?.icon ?? ''} />
                  </svg>
                ) : (
                  <span class={styles.typeIcon} />
                )}
                <span class={styles.name}>{s.title.trim() || 'No heading'}</span>
                <span class={styles.size}>
                  {count === 0 && s.busiest ? `busiest ${s.busiest}` : `${count} device${count === 1 ? '' : 's'}`}
                  {groups.length > 0 && ` · ${groups.length} sub heading${groups.length === 1 ? '' : 's'}`}
                  {s.viewOnly && ' · view only'}
                </span>
              </button>
              {isOpen && (
                <div class={styles.groupBody}>
                  <div class={styles.secRow}>
                    <input
                      class={styles.filter}
                      type="text"
                      aria-label="Section heading"
                      placeholder="Heading (empty = none)"
                      value={s.title}
                      onInput={(e) => patchSection(s.id, { title: (e.target as HTMLInputElement).value })}
                    />
                    <select
                      class={styles.typeSelect}
                      aria-label="Heading icon"
                      value={s.icon ?? ''}
                      onChange={(e) =>
                        patchSection(s.id, {
                          icon: ((e.target as HTMLSelectElement).value || undefined) as DeviceType | undefined,
                        })
                      }
                    >
                      <option value="">No icon</option>
                      {DEVICE_TYPES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label class={styles.check}>
                    <input
                      type="checkbox"
                      checked={!!s.viewOnly}
                      onChange={() => patchSection(s.id, { viewOnly: !s.viewOnly || undefined })}
                    />
                    <span>View only (no blocking, for servers and network gear)</span>
                  </label>

                  {chips(
                    s.devices,
                    { section: s.id },
                    (l) => patchSection(s.id, { devices: l }),
                    groups.length ? 'No devices above the sub headings.' : 'No devices yet.',
                  )}
                  {count === 0 && (
                    <label class={styles.check}>
                      <span>Until you add devices, show the busiest</span>
                      <input
                        class={opt.num}
                        type="number"
                        min={0}
                        max={40}
                        value={s.busiest ?? 0}
                        onInput={(e) =>
                          patchSection(s.id, { busiest: Number((e.target as HTMLInputElement).value) || undefined })
                        }
                      />
                      <span>devices (0 = none)</span>
                    </label>
                  )}

                  {groups.map((g, gi) => (
                    <div key={g.id} class={styles.subGroup}>
                      <div class={styles.secRow}>
                        <input
                          class={styles.filter}
                          type="text"
                          aria-label="Sub heading"
                          value={g.title}
                          onInput={(e) => patchGroup(s.id, g.id, { title: (e.target as HTMLInputElement).value })}
                        />
                        <div class={styles.orderBtns}>
                          <button
                            disabled={gi === 0}
                            onClick={() => patchSection(s.id, { groups: shift(groups, gi, -1) })}
                            aria-label="Move sub heading up"
                          >
                            ↑
                          </button>
                          <button
                            disabled={gi === groups.length - 1}
                            onClick={() => patchSection(s.id, { groups: shift(groups, gi, 1) })}
                            aria-label="Move sub heading down"
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                      {!s.viewOnly && (
                        <label class={styles.check}>
                          <input
                            type="checkbox"
                            checked={!!g.viewOnly}
                            onChange={() => patchGroup(s.id, g.id, { viewOnly: !g.viewOnly || undefined })}
                          />
                          <span>View only</span>
                        </label>
                      )}
                      {chips(
                        g.devices,
                        { section: s.id, group: g.id },
                        (l) => patchGroup(s.id, g.id, { devices: l }),
                        'No devices yet.',
                      )}
                      <button class={styles.linkBtn} onClick={() => removeGroup(s, g.id)}>
                        Delete this sub heading{g.devices.length ? ' (its devices stay in the section)' : ''}
                      </button>
                    </div>
                  ))}

                  <div class={styles.groupTools}>
                    <button class={styles.addChip} onClick={() => addGroup(s)}>
                      + Sub heading
                    </button>
                    <button
                      class={styles.addChip}
                      disabled={si === 0}
                      onClick={() => onChange(shift(sections, si, -1))}
                    >
                      ↑ Move section up
                    </button>
                    <button
                      class={styles.addChip}
                      disabled={si === sections.length - 1}
                      onClick={() => onChange(shift(sections, si, 1))}
                    >
                      ↓ Move section down
                    </button>
                    {sections.length > 1 && (
                      <button class={styles.linkBtn} onClick={() => removeSection(s.id)}>
                        Delete this section{count ? ` (its ${count} devices leave the tile)` : ''}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div class={styles.groupTools}>
        <button class={styles.addChip} onClick={addSection}>
          + New section
        </button>
      </div>
    </>
  );
}

/** "Personal devices › Kid's devices" */
export function placeName(sections: DeviceSection[], p: Place): string {
  const s = sections.find((x) => x.id === p.section);
  if (!s) return '';
  const title = s.title.trim() || 'No heading';
  const g = p.group ? (s.groups ?? []).find((x) => x.id === p.group) : undefined;
  return g ? `${title} › ${g.title.trim() || 'Sub heading'}` : title;
}
