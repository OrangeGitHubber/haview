import { useState } from 'preact/hooks';
import { appLabel, fmtBytes, type TrafficApp } from './trafficApi';
import {
  DEFAULT_GROUPS,
  GROUP_COLORS,
  GROUP_COLOR_NAMES,
  REST_GROUP,
  groupColor,
  groupIdOf,
  groupsOf,
  type GroupOptions,
  type TrafficGroup,
} from './trafficGroups';
import styles from './trafficMatrixOptions.module.css';

/**
 * The groups of the traffic flow diagram: rename, recolour, add, delete, and
 * choose which apps belong to each. Apps that were never moved by hand follow
 * haview's built-in grouping, so only the moves are stored.
 */
export function TrafficGroupsEditor({
  options,
  apps,
  appLabels,
  onChange,
}: {
  options: GroupOptions;
  /** every app seen in the last 7 days, busiest first */
  apps: TrafficApp[];
  appLabels?: Record<string, string>;
  onChange: (patch: GroupOptions) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const groups = groupsOf(options);
  const custom = !!options.groups || Object.keys(options.appGroups ?? {}).length > 0;

  const patchGroup = (id: string, patch: Partial<TrafficGroup>) =>
    onChange({ groups: groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });

  const move = (appId: number, to: string) => {
    const next = { ...(options.appGroups ?? {}) };
    // back where haview would put it: forget the move
    if (groupIdOf(appId, { groups }, groups) === to) delete next[String(appId)];
    else next[String(appId)] = to;
    onChange({ appGroups: next });
  };

  const add = () => {
    const used = new Set(groups.map((g) => g.color));
    const free = GROUP_COLORS.findIndex((_, i) => !used.has(i));
    const id = `g${Date.now().toString(36)}`;
    onChange({ groups: [{ id, name: 'New group', color: free < 0 ? 0 : free }, ...groups] });
    setOpen(id);
    setFilter('');
  };

  const remove = (id: string) => {
    const appGroups = Object.fromEntries(Object.entries(options.appGroups ?? {}).filter(([, g]) => g !== id));
    onChange({ groups: groups.filter((g) => g.id !== id), appGroups });
    setOpen(null);
  };

  const f = filter.trim().toLowerCase();

  return (
    <>
      <p class={styles.note}>
        Tap a device's 24 h number to see its traffic split into these groups. Open a group to rename it, change its
        colour or choose its apps. An app is always in one group.
      </p>
      <div class={styles.groupList}>
        {groups.map((g) => {
          const mine = apps.filter((a) => groupIdOf(a.id, options, groups) === g.id);
          const isOpen = open === g.id;
          const others = isOpen
            ? apps.filter((a) => !mine.includes(a) && (!f || appLabel(a, appLabels).toLowerCase().includes(f)))
            : [];
          return (
            <div key={g.id} class={styles.group}>
              <button
                class={styles.groupHead}
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : g.id);
                  setFilter('');
                }}
              >
                <span class={styles.dot} style={{ background: groupColor(g) }} />
                <span class={styles.name}>{g.name || 'Unnamed group'}</span>
                <span class={styles.size}>
                  {mine.length} app{mine.length === 1 ? '' : 's'} · {fmtBytes(mine.reduce((s, a) => s + a.total, 0))}
                </span>
              </button>
              {isOpen && (
                <div class={styles.groupBody}>
                  <input
                    class={styles.filter}
                    type="text"
                    aria-label="Group name"
                    value={g.name}
                    onInput={(e) => patchGroup(g.id, { name: (e.target as HTMLInputElement).value })}
                  />
                  <div class={styles.swatches} role="group" aria-label="Colour">
                    {GROUP_COLORS.map((c, i) => (
                      <button
                        key={c}
                        class={`${styles.swatch}${g.color === i ? ` ${styles.swatchOn}` : ''}`}
                        style={{ background: c }}
                        aria-label={GROUP_COLOR_NAMES[i]}
                        aria-pressed={g.color === i}
                        onClick={() => patchGroup(g.id, { color: i })}
                      />
                    ))}
                  </div>
                  <div class={styles.chips}>
                    {mine.length === 0 && <span class={styles.note}>No apps yet. Add some below.</span>}
                    {mine.map((a) => (
                      <span key={a.id} class={styles.chip}>
                        {appLabel(a, appLabels)}
                        {g.id !== REST_GROUP && (
                          <button
                            onClick={() => {
                              // a hand-placed app goes home; a built-in one moves to the catch-all
                              const home = groupIdOf(a.id, { groups }, groups);
                              move(a.id, home === g.id ? REST_GROUP : home);
                            }}
                            aria-label={`Take ${appLabel(a, appLabels)} out of ${g.name}`}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <input
                    class={styles.filter}
                    type="search"
                    placeholder="Add an app: type to search"
                    value={filter}
                    onInput={(e) => setFilter((e.target as HTMLInputElement).value)}
                  />
                  <div class={styles.chips}>
                    {others.slice(0, f ? 40 : 12).map((a) => (
                      <button key={a.id} class={styles.addChip} onClick={() => move(a.id, g.id)}>
                        + {appLabel(a, appLabels)}
                      </button>
                    ))}
                    {f && others.length === 0 && (
                      <span class={styles.note}>No other app with that name in the last 7 days.</span>
                    )}
                  </div>
                  {g.id !== REST_GROUP && (
                    <button class={styles.linkBtn} onClick={() => remove(g.id)}>
                      Delete this group
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div class={styles.groupTools}>
        <button class={styles.addChip} onClick={add}>
          + New group
        </button>
        {custom && (
          <button
            class={styles.linkBtn}
            onClick={() => {
              onChange({ groups: undefined, appGroups: undefined });
              setOpen(null);
            }}
          >
            Back to the {DEFAULT_GROUPS.length} standard groups
          </button>
        )}
      </div>
    </>
  );
}
