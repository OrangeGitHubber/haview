import { useState } from 'preact/hooks';
import {
  settings,
  addPage,
  removePage,
  renamePage,
  setPageIcon,
  setPageHidden,
  movePage,
} from '../../lib/settings';
import { currentRoute, navigate } from '../../lib/router';
import { iconPath } from '../../lib/icons';
import { IconPickerModal } from './IconPickerModal';
import styles from './settings.module.css';

export function PagesEditor() {
  const pages = settings.value.pages;
  const [iconFor, setIconFor] = useState<string | null>(null);
  const iconPage = iconFor ? pages.find((p) => p.id === iconFor) : undefined;

  const remove = (id: string, title: string) => {
    if (!confirm(`Delete page “${title}”? Its layout is lost.`)) return;
    removePage(id);
    if (currentRoute.value === id) {
      const remaining = settings.peek().pages;
      if (remaining.length > 0) navigate(remaining[0].id);
    }
  };

  return (
    <>
      <ul class={styles.pageList}>
        {pages.map((p, i) => (
          <li key={p.id} class={styles.pageRow}>
            <button
              class={styles.iconBtn}
              onClick={() => setIconFor(p.id)}
              aria-label={`Change icon for ${p.title}`}
            >
              <svg viewBox="0 0 24 24">
                <path d={iconPath(p.icon)} fill="currentColor" />
              </svg>
            </button>
            <input
              class={styles.pageTitleInput}
              type="text"
              value={p.title}
              onInput={(e) => renamePage(p.id, (e.target as HTMLInputElement).value)}
            />
            <label
              class={styles.pageHiddenToggle}
              title="Hidden pages don't show in the sidebar but can still be opened by a Popup element or by navigating to them directly"
            >
              <input
                type="checkbox"
                checked={!!p.hidden}
                onChange={(e) => setPageHidden(p.id, (e.target as HTMLInputElement).checked)}
              />
              Hidden
            </label>
            <button class={styles.pageOpenBtn} onClick={() => navigate(p.id)}>
              Open ↗
            </button>
            <span class={styles.widgetArrows}>
              <button onClick={() => movePage(p.id, -1)} disabled={i === 0} aria-label="Move up">
                ▲
              </button>
              <button
                onClick={() => movePage(p.id, 1)}
                disabled={i === pages.length - 1}
                aria-label="Move down"
              >
                ▼
              </button>
              <button
                onClick={() => remove(p.id, p.title)}
                disabled={pages.length <= 1 || p.kind === 'floor' || p.kind === 'plugin'}
                title={
                  p.kind === 'floor'
                    ? 'Comes from a Home Assistant floor: tick Hidden instead, or turn floor tabs off above'
                    : p.kind === 'plugin'
                      ? 'Comes from a plugin: tick Hidden instead, or turn the plugin off under Plugins'
                      : undefined
                }
                aria-label={`Delete ${p.title}`}
              >
                ✕
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div class={styles.buttonRow}>
        <button
          class={styles.fileBtn}
          onClick={() => {
            const p = addPage();
            navigate(p.id);
          }}
        >
          ＋ Add page
        </button>
      </div>
      {iconPage && (
        <IconPickerModal
          current={iconPage.icon}
          onPick={(name) => setPageIcon(iconPage.id, name)}
          onClose={() => setIconFor(null)}
        />
      )}
    </>
  );
}
