import { useEffect, useState } from 'preact/hooks';
import type { SettingsKit } from '../types';
import { envviewOptions, setEnvviewOptions, type EnvViewOptions } from './options';
import { listEnvViews, type EnvViewConn } from './board';
import { settings, setPluginConnPage, pluginPageId } from '../../lib/settings';
import { openSettings } from '../../views/settings/openSettings';
import styles from '../../views/settings/settings.module.css';

/** Settings → Plugins → EnvView: which EnvViews get a page in this profile,
    and how those pages behave. The EnvViews themselves (address and key) are
    in Settings → Connections, shared by every screen. */
export default function EnvViewSettings({ Row, Toggle }: SettingsKit) {
  const o = envviewOptions();
  const choice = <K extends keyof EnvViewOptions>(
    key: K,
    options: readonly (readonly [EnvViewOptions[K], string])[],
  ) => (
    <div class={styles.modeRow}>
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          class={`${styles.modeBtn}${o[key] === v ? ` ${styles.modeActive}` : ''}`}
          aria-pressed={o[key] === v}
          onClick={() => setEnvviewOptions({ [key]: v })}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <h2 class={styles.subhead}>EnvView pages (this profile)</h2>
      <Pages Row={Row} Toggle={Toggle} />
      <h2 class={styles.subhead}>How the pages behave (this profile)</h2>
      <Row
        label="Tapping a service"
        hint="Open it also adds a link to EnvView itself. A full-screen browser (wall screen) always shows details, because a site opened there can't be closed"
      >
        {choice('tap', [
          ['details', 'Show details'],
          ['open', 'Open it'],
        ])}
      </Row>
      <Row
        label="Open button in the details"
        hint="Never shown in a full-screen browser. Scan the code with your phone there"
      >
        <Toggle
          label="Open button in the details"
          checked={o.openButton}
          onChange={(v) => setEnvviewOptions({ openButton: v })}
        />
      </Row>
      <Row label="Tile size">
        {choice('size', [
          ['s', 'Small'],
          ['m', 'Medium'],
          ['l', 'Large'],
        ])}
      </Row>
      <Row
        label="List what needs a look"
        hint="A red line at the top of the page, only while something is offline, stopped or fails its health check, or the internet or an access point is down"
      >
        <Toggle
          label="List what needs a look"
          checked={o.offlineFirst}
          onChange={(v) => setEnvviewOptions({ offlineFirst: v })}
        />
      </Row>
    </>
  );
}

/** one page per EnvView: the first is the plugin's own page, the others are
    turned on here */
function Pages({ Row, Toggle }: SettingsKit) {
  const [list, setList] = useState<EnvViewConn[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    listEnvViews()
      .then(setList)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <p class={styles.msgErr}>Can't reach haview.</p>;
  if (!list) return <p class={styles.dim}>Loading…</p>;
  if (list.length === 0)
    return (
      <p class={styles.dim}>
        No EnvView is connected yet.{' '}
        <button type="button" class={styles.linkBtn} onClick={() => openSettings('connections')}>
          Add one in Connections
        </button>
      </p>
    );

  const pages = settings.value.pages;
  return (
    <>
      {list.map((c, i) => {
        const first = i === 0;
        const id = first ? pluginPageId('envview') : pluginPageId('envview', c.id);
        return (
          <Row
            key={c.id}
            label={c.name}
            note={c.url}
            hint={
              first
                ? 'The first EnvView in Connections always has a page while the plugin is on'
                : undefined
            }
          >
            <Toggle
              label={`Page for ${c.name}`}
              checked={first || pages.some((p) => p.id === id)}
              onChange={(v) => {
                if (!first) setPluginConnPage('envview', c.id, v, c.name, 'services');
              }}
            />
          </Row>
        );
      })}
      <p class={styles.dim}>
        Add or change EnvViews in{' '}
        <button type="button" class={styles.linkBtn} onClick={() => openSettings('connections')}>
          Settings → Connections
        </button>
        .
      </p>
    </>
  );
}
