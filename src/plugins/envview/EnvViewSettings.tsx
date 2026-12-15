import { useEffect, useState } from 'preact/hooks';
import type { SettingsKit } from '../types';
import { envviewOptions, setEnvviewOptions, type EnvViewOptions } from './options';
import { forgetBoard } from './board';
import { pinFetch } from '../../lib/pin';
import styles from '../../views/settings/settings.module.css';

/** Settings → Plugins → EnvView: the connection (shared by every screen, kept
    on the haview server) and how the page behaves in this profile. */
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
      <h2 class={styles.subhead}>EnvView connection (all screens)</h2>
      <Connection />
      <h2 class={styles.subhead}>EnvView page (this profile)</h2>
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

const ENDPOINT = '/plugins/envview/connection';

function Connection() {
  /** the saved address; null = not connected, undefined = not known yet */
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch(ENDPOINT, { cache: 'no-store' })
      .then((r) => r.json())
      .then((c: { url: string | null }) => {
        setSaved(c.url);
        setUrl(c.url ?? '');
      })
      .catch(() => setMsg({ ok: false, text: "Can't reach haview." }));
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await pinFetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, key }),
      });
      const a = await r.json();
      if (a.ok) {
        setSaved(a.url);
        setUrl(a.url);
        setKey('');
        forgetBoard();
        setMsg({ ok: true, text: `Connected to ${a.title}: ${a.count} items.` });
      } else setMsg({ ok: false, text: a.error ?? 'That did not work.' });
    } catch {
      setMsg({ ok: false, text: "Can't reach haview." });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm('Disconnect EnvView? The EnvView page stops working on every screen.')) return;
    const r = await pinFetch(ENDPOINT, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) {
      setMsg({ ok: false, text: 'Could not disconnect.' });
      return;
    }
    setSaved(null);
    setUrl('');
    forgetBoard();
    setMsg({ ok: true, text: 'Disconnected.' });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p class={styles.dim}>
        In EnvView 1.5.21 or newer, sign in as admin, open Settings → Other apps → Access keys and
        create a key. It can only read the board. haview keeps it on its server and never shows it
        again.
      </p>
      <label class={styles.stackField}>
        EnvView address
        <input
          type="text"
          inputMode="url"
          autocomplete="off"
          placeholder="http://192.168.1.10:7577"
          value={url}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
        />
      </label>
      <label class={styles.stackField}>
        Access key
        <input
          type="password"
          autocomplete="off"
          placeholder={saved ? 'Saved. Leave empty to keep it' : 'evk_…'}
          value={key}
          onInput={(e) => setKey((e.target as HTMLInputElement).value)}
        />
      </label>
      <div class={styles.buttonRow} style={{ padding: '6px 0 10px' }}>
        <button type="submit" class={styles.primaryBtn} disabled={busy || saved === undefined}>
          {busy ? 'Checking…' : saved ? 'Check and save' : 'Connect'}
        </button>
        {saved && (
          <button type="button" class={styles.fileBtn} onClick={() => void disconnect()}>
            Disconnect
          </button>
        )}
      </div>
      {msg && (
        <p class={msg.ok ? styles.msgOk : styles.msgErr} role="status">
          {msg.text}
        </p>
      )}
    </form>
  );
}
