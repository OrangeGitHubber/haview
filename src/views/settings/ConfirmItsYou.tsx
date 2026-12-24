import { at } from '../../lib/base';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { encode } from 'uqr';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { pinFetch } from '../../lib/pin';
import styles from './settings.module.css';
import c from './connections.module.css';

/**
 * "Confirm it's you" before changing connections: a passkey (Face ID,
 * fingerprint, Windows Hello) or a code from an authenticator app. Talks to
 * server/stepup.mjs; a success makes this screen "fresh" for 10 minutes.
 */

interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

interface StepupInfo {
  admin: boolean;
  freshUntil: number;
  needsSetupCode: boolean;
  passkeys: Passkey[];
  totp: boolean;
  address: string;
}

interface Answer {
  ok: boolean;
  error?: string;
  options?: unknown;
  secret?: string;
  uri?: string;
}

const API = '/config/stepup';
const HEADERS = { 'Content-Type': 'application/json', 'X-Haview': '1' };

async function post(path: string, body: unknown = {}): Promise<Answer> {
  try {
    const r = await pinFetch(`${API}${path}`, {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify(body),
    });
    return (await r.json()) as Answer;
  } catch {
    return { ok: false, error: "Can't reach haview." };
  }
}

async function del(path: string): Promise<Answer> {
  try {
    const r = await pinFetch(`${API}${path}`, { method: 'DELETE', headers: HEADERS });
    return (await r.json()) as Answer;
  } catch {
    return { ok: false, error: "Can't reach haview." };
  }
}

/** the browser's own words when the person cancels the prompt are long; say it plainly */
function passkeyError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError') return 'Cancelled, or the device said no. Try again.';
  if (name === 'InvalidStateError') return 'This device already has a passkey for haview.';
  return (e as Error)?.message || 'The passkey didn’t work.';
}

/** a name for a new passkey, from what this device is */
function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Linux/.test(ua)) return 'Linux';
  return 'This device';
}

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : 'never';
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

export function ConfirmItsYou({
  freshUntil,
  onChanged,
}: {
  freshUntil: number;
  onChanged: () => Promise<void>;
}) {
  const [info, setInfo] = useState<StepupInfo | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'main' | 'code' | 'totpSetup'>('main');

  const load = async () => {
    try {
      const r = await fetch(at(API), { cache: 'no-store' });
      if (r.ok) setInfo((await r.json()) as StepupInfo);
    } catch {
      /* the overview says when haview can't be reached */
    }
  };
  useEffect(() => {
    void load();
  }, [freshUntil]);

  if (!info || !info.admin) return null;
  const fresh = freshUntil > Date.now();
  const webauthn = browserSupportsWebAuthn();

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setMsg(null);
    try {
      const err = await fn();
      if (err) setMsg({ ok: false, text: err });
    } finally {
      setBusy(false);
    }
    await load();
    await onChanged();
  };

  /* --- confirm --- */
  const confirmPasskey = () =>
    run(async () => {
      const o = await post('/confirm/options');
      if (!o.ok) return o.error ?? 'Try again.';
      let response;
      try {
        response = await startAuthentication({ optionsJSON: o.options as never });
      } catch (e) {
        return passkeyError(e);
      }
      const v = await post('/confirm/passkey', { response });
      return v.ok ? null : (v.error ?? 'Try again.');
    });

  const confirmCode = (code: string) =>
    run(async () => {
      const v = await post('/confirm/code', { code });
      if (v.ok) setMode('main');
      return v.ok ? null : (v.error ?? 'Try again.');
    });

  /* --- add --- */
  const addPasskey = (name: string, setupCode?: string) =>
    run(async () => {
      const o = await post('/passkey/options', { setupCode });
      if (!o.ok) return o.error ?? 'Try again.';
      let response;
      try {
        response = await startRegistration({ optionsJSON: o.options as never });
      } catch (e) {
        return passkeyError(e);
      }
      const v = await post('/passkey/register', { response, name });
      if (v.ok) setMsg({ ok: true, text: `Added "${name}".` });
      return v.ok ? null : (v.error ?? 'Try again.');
    });

  /* --- first time: nothing set up yet --- */
  if (info.needsSetupCode && !fresh) {
    return (
      <FirstSetup
        busy={busy}
        msg={msg}
        webauthn={webauthn}
        address={info.address}
        onPasskey={addPasskey}
        onDone={async () => {
          await load();
          await onChanged();
        }}
      />
    );
  }

  /* --- confirm it's you --- */
  if (!fresh) {
    return (
      <div class={c.note}>
        <p class={c.noteText}>
          To change connections, confirm it's you. It counts for 10 minutes, on this screen only.
        </p>
        {mode === 'code' ? (
          <CodeForm
            busy={busy}
            label="Code from your authenticator app"
            button="Confirm"
            onCode={confirmCode}
            onCancel={() => setMode('main')}
          />
        ) : (
          <div class={styles.buttonRow}>
            {info.passkeys.length > 0 && webauthn && (
              <button
                type="button"
                class={styles.primaryBtn}
                disabled={busy}
                onClick={confirmPasskey}
              >
                Confirm with passkey
              </button>
            )}
            {info.totp && (
              <button
                type="button"
                class={info.passkeys.length > 0 && webauthn ? styles.fileBtn : styles.primaryBtn}
                disabled={busy}
                onClick={() => setMode('code')}
              >
                Use a code instead
              </button>
            )}
          </div>
        )}
        {info.passkeys.length > 0 && !info.totp && !webauthn && (
          <p class={styles.msgErr}>
            This browser can't use passkeys, and no authenticator app is set up. Use a device with
            your passkey.
          </p>
        )}
        {msg && <p class={msg.ok ? styles.msgOk : styles.msgErr}>{msg.text}</p>}
      </div>
    );
  }

  /* --- confirmed: show and manage the ways to confirm --- */
  return (
    <div class={c.note}>
      <p class={c.noteOk}>You can change connections until {clock(freshUntil)}.</p>
      <details class={c.ways}>
        <summary>Ways to confirm it's you</summary>
        <ul class={c.wayList}>
          {info.passkeys.map((p) => (
            <li key={p.id}>
              <span>
                🔑 {p.name}
                <span class={c.help}>
                  added {day(p.createdAt)} · last used {day(p.lastUsedAt)}
                </span>
              </span>
              <button
                type="button"
                class={styles.fileBtn}
                disabled={busy}
                onClick={() =>
                  confirm(`Remove the passkey "${p.name}"?`) &&
                  run(async () => {
                    const v = await del(`/passkey/${p.id}`);
                    return v.ok ? null : (v.error ?? 'Could not remove it.');
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
          {info.totp && (
            <li>
              <span>🔢 Authenticator app</span>
              <button
                type="button"
                class={styles.fileBtn}
                disabled={busy}
                onClick={() =>
                  confirm('Remove the authenticator app? Its codes stop working.') &&
                  run(async () => {
                    const v = await del('/totp');
                    return v.ok ? null : (v.error ?? 'Could not remove it.');
                  })
                }
              >
                Remove
              </button>
            </li>
          )}
        </ul>
        {mode === 'totpSetup' ? (
          <TotpSetup
            onDone={async () => {
              setMode('main');
              setMsg({ ok: true, text: 'Authenticator app set up.' });
              await load();
            }}
            onCancel={() => setMode('main')}
          />
        ) : (
          <AddButtons
            busy={busy}
            webauthn={webauthn}
            hasTotp={info.totp}
            onPasskey={(name) => addPasskey(name)}
            onTotp={() => setMode('totpSetup')}
          />
        )}
        {!info.totp && (
          <p class={c.help}>
            Tip: set up an authenticator app too, for a device without your passkey.
          </p>
        )}
        <p class={c.help}>
          Passkeys work only at {info.address}. Lost every device? Delete <code>stepup.json</code>{' '}
          in haview's data folder and restart; the log shows a new setup code.
        </p>
      </details>
      {msg && <p class={msg.ok ? styles.msgOk : styles.msgErr}>{msg.text}</p>}
    </div>
  );
}

function AddButtons({
  busy,
  webauthn,
  hasTotp,
  onPasskey,
  onTotp,
  setupCode,
}: {
  busy: boolean;
  webauthn: boolean;
  hasTotp: boolean;
  onPasskey: (name: string) => void;
  onTotp: () => void;
  setupCode?: string;
}) {
  const [name, setName] = useState(deviceName);
  return (
    <div class={c.addRow}>
      {webauthn && (
        <label class={styles.field}>
          Name for this device's passkey
          <input
            value={name}
            maxLength={40}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>
      )}
      <div class={styles.buttonRow}>
        {webauthn && (
          <button
            type="button"
            class={styles.primaryBtn}
            disabled={busy || setupCode === ''}
            onClick={() => onPasskey(name.trim() || deviceName())}
          >
            Add a passkey on this device
          </button>
        )}
        {!hasTotp && (
          <button
            type="button"
            class={styles.fileBtn}
            disabled={busy || setupCode === ''}
            onClick={onTotp}
          >
            Set up an authenticator app
          </button>
        )}
      </div>
    </div>
  );
}

function FirstSetup({
  busy,
  msg,
  webauthn,
  address,
  onPasskey,
  onDone,
}: {
  busy: boolean;
  msg: { ok: boolean; text: string } | null;
  webauthn: boolean;
  address: string;
  onPasskey: (name: string, setupCode: string) => void;
  onDone: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [totp, setTotp] = useState(false);
  return (
    <div class={c.note}>
      <p class={c.noteText}>
        To change connections you'll confirm it's you each time, with a passkey (Face ID,
        fingerprint or Windows Hello) or a code from an authenticator app. Set up the first one
        here. It needs the setup code from haview's log: Unraid → Docker → haview → Logs, the line
        that starts with <code>stepup:</code>.
      </p>
      <label class={styles.field}>
        Setup code
        <input
          value={code}
          placeholder="ABCD-1234"
          autocomplete="off"
          spellcheck={false}
          onInput={(e) => setCode((e.target as HTMLInputElement).value.trim())}
        />
      </label>
      {totp ? (
        <TotpSetup setupCode={code} onDone={onDone} onCancel={() => setTotp(false)} />
      ) : (
        <AddButtons
          busy={busy}
          webauthn={webauthn}
          hasTotp={false}
          setupCode={code}
          onPasskey={(name) => onPasskey(name, code)}
          onTotp={() => setTotp(true)}
        />
      )}
      {webauthn && (
        <p class={c.help}>Passkeys work only at {address}. Add one on each device you use.</p>
      )}
      {msg && <p class={msg.ok ? styles.msgOk : styles.msgErr}>{msg.text}</p>}
    </div>
  );
}

function TotpSetup({
  setupCode,
  onDone,
  onCancel,
}: {
  setupCode?: string;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [start, setStart] = useState<Answer | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void post('/totp/start', { setupCode }).then((a) => {
      if (a.ok) setStart(a);
      else setErr(a.error ?? 'Try again.');
    });
  }, []);

  if (err && !start)
    return (
      <>
        <p class={styles.msgErr}>{err}</p>
        <button type="button" class={styles.fileBtn} onClick={onCancel}>
          Back
        </button>
      </>
    );
  if (!start?.uri) return <p class={styles.dim}>Loading…</p>;

  return (
    <div class={c.totp}>
      <p class={c.noteText}>
        In your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password,
        Bitwarden…), add an account by scanning this code, or type the key. Then enter the 6-digit
        code it shows.
      </p>
      <div class={c.qr}>
        <QrCode text={start.uri} />
      </div>
      <p class={c.secret}>
        <code>{start.secret?.replace(/(.{4})/g, '$1 ').trim()}</code>
      </p>
      <CodeForm
        busy={busy}
        label="Code from the app"
        button="Save"
        onCode={async (code) => {
          setBusy(true);
          const a = await post('/totp/confirm', { code });
          setBusy(false);
          if (a.ok) await onDone();
          else setErr(a.error ?? 'Try again.');
        }}
        onCancel={onCancel}
      />
      {err && <p class={styles.msgErr}>{err}</p>}
    </div>
  );
}

function CodeForm({
  busy,
  label,
  button,
  onCode,
  onCancel,
}: {
  busy: boolean;
  label: string;
  button: string;
  onCode: (code: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState('');
  const ok = /^\d{6}$/.test(code);
  return (
    <form
      class={c.addRow}
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onCode(code);
      }}
    >
      <label class={styles.field}>
        {label}
        <input
          value={code}
          inputMode="numeric"
          autocomplete="one-time-code"
          maxLength={7}
          placeholder="123456"
          onInput={(e) => setCode((e.target as HTMLInputElement).value.replace(/\D/g, ''))}
        />
      </label>
      <div class={styles.buttonRow}>
        <button type="submit" class={styles.primaryBtn} disabled={busy || !ok}>
          {button}
        </button>
        <button type="button" class={styles.fileBtn} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** drawn here, so the secret never leaves the house */
function QrCode({ text }: { text: string }) {
  const qr = useMemo(() => {
    const { data, size } = encode(text, { border: 2 });
    let d = '';
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, size };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label="QR code"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shape-rendering="crispEdges"
    >
      <path d={qr.d} />
    </svg>
  );
}
