import { at } from '../../lib/base';
import { useEffect, useState } from 'preact/hooks';
import { Fragment, type ComponentChildren, type FunctionComponent } from 'preact';
import { pinFetch } from '../../lib/pin';
import { fetchServerConfig, serverConfig } from '../../lib/config';
import { forgetBoard } from '../../plugins/envview/board';
import styles from './settings.module.css';
import c from './connections.module.css';
import { ConfirmItsYou } from './ConfirmItsYou';

/* ---------- what /config/connections answers (server/connections.mjs) ---------- */

interface Field {
  key: string;
  label: string;
  kind: 'url' | 'text' | 'secret' | 'bool';
  required: boolean;
  placeholder?: string;
  help?: string;
  /** offer "Make one": a random secret, shown once so it can be copied */
  generate?: boolean;
}

interface Conn {
  id: string;
  name: string;
  source: 'app' | 'container';
  values: Record<string, string | boolean>;
  secrets: Record<string, { set: boolean; since: string | null }>;
  savedAt: string | null;
  savedBy: string | null;
  complete: boolean;
  status: { ok: boolean; at: number; error?: string; until?: number } | null;
  /** extra lines for the card, e.g. a webhook's address */
  info?: { label: string; value: string; copy?: boolean }[];
}

interface Kind {
  kind: string;
  name: string;
  hint: string;
  required: boolean;
  multi: boolean;
  usedBy: string[];
  fields: Field[];
  envOverride: boolean;
  connections: Conn[];
}

interface Overview {
  canChange: boolean;
  /** until when this screen's "confirm it's you" lasts; 0 = none */
  freshUntil: number;
  adminListSet: boolean;
  kinds: Kind[];
}

interface Feature {
  name: string;
  ok: boolean;
  note?: string;
}

interface Result {
  ok: boolean;
  /** the "confirm it's you" ran out */
  reauth?: boolean;
  error?: string;
  summary?: string;
  features?: Feature[];
}

const API = '/config/connections';
const WRITE_HEADERS = { 'Content-Type': 'application/json', 'X-Haview': '1' };

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

/** a path the server gave ('/hook/…') as a full address on this site */
const fullUrl = (v: string) => (v.startsWith('/') ? `${location.origin}${at(v)}` : v);

/** 32 letters and digits, from the browser's random source */
function randomSecret(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const r = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(r, (b) => abc[b % abc.length]).join('');
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      class={styles.fileBtn}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? 'Copied' : 'Copy'}
    </button>
  );
}

type SubheadFC = FunctionComponent<{ title: string; info?: ComponentChildren }>;

/**
 * Settings → Connections: every outside service haview talks to, for every
 * screen at once. Home Assistant is required; the rest are optional. Saved
 * passwords and keys never come back to the browser.
 */
export function ConnectionsSettings({ Subhead }: { Subhead: SubheadFC }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = async () => {
    try {
      const r = await fetch(at(API), { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      setOv((await r.json()) as Overview);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => {
    void reload();
  }, []);

  // "confirm it's you" runs out while the page is open
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);

  if (failed) return <p class={styles.msgErr}>Can't reach haview.</p>;
  if (!ov) return <p class={styles.dim}>Loading…</p>;
  const fresh = ov.freshUntil > Date.now();
  const editable = ov.canChange && fresh;

  return (
    <>
      <p class={styles.dim}>
        Only Home Assistant is required. haview checks each connection before it saves it, keeps
        passwords and keys on its server, and never shows them again.
      </p>
      {!ov.canChange && (
        <p class={c.note}>
          {ov.adminListSet ? (
            <>
              You can look here, but only the logins in <code>HAVIEW_ADMIN_EMAILS</code> may change
              connections.
            </>
          ) : (
            <>
              Nobody may change connections yet. Set <code>HAVIEW_ADMIN_EMAILS</code> on the
              container to your Google login.
            </>
          )}
        </p>
      )}
      {ov.canChange && <ConfirmItsYou freshUntil={ov.freshUntil} onChanged={reload} />}
      {ov.kinds.map((k) => (
        <KindSection
          key={k.kind}
          k={k}
          canChange={editable}
          Subhead={Subhead}
          onChanged={reload}
        />
      ))}
    </>
  );
}

function KindSection({
  k,
  canChange,
  Subhead,
  onChanged,
}: {
  k: Kind;
  canChange: boolean;
  Subhead: SubheadFC;
  onChanged: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const canAdd = canChange && (k.multi || k.connections.length === 0);

  return (
    <section class={c.kind}>
      <Subhead
        title={k.required ? `${k.name} (required)` : k.name}
        info={
          <>
            <p>{k.hint}</p>
            <p>Used by: {k.usedBy.join(', ')}.</p>
          </>
        }
      />
      {k.envOverride && (
        <p class={c.note}>
          The container sets {k.name}, so the connection saved here is not used. Remove the {k.name}{' '}
          settings from the container to use it again.
        </p>
      )}
      {k.connections.map((conn) => (
        <ConnCard key={conn.id} k={k} conn={conn} canChange={canChange} onChanged={onChanged} />
      ))}
      {k.connections.length === 0 && !adding && <p class={styles.dim}>Not connected.</p>}
      {adding ? (
        <ConnForm
          k={k}
          onDone={async (saved) => {
            setAdding(false);
            if (saved) await onChanged();
          }}
        />
      ) : (
        canAdd && (
          <button type="button" class={styles.fileBtn} onClick={() => setAdding(true)}>
            {k.connections.length === 0 ? `Connect ${k.name}` : `Add another ${k.name}`}
          </button>
        )
      )}
    </section>
  );
}

function StatusChip({ conn }: { conn: Conn }) {
  if (conn.source === 'container' && !conn.complete)
    return (
      <span class={c.chip} data-tone="bad">
        Container settings incomplete
      </span>
    );
  const s = conn.status;
  if (!s) return <span class={c.chip}>Not checked since haview started</span>;
  if (s.ok)
    return (
      <span class={c.chip} data-tone="ok">
        Working · {clock(s.at)}
      </span>
    );
  return (
    <span class={c.chip} data-tone="bad" title={s.error}>
      {s.until && s.until > Date.now() ? `Paused until ${clock(s.until)}` : 'Not working'}
    </span>
  );
}

function ConnCard({
  k,
  conn,
  canChange,
  onChanged,
}: {
  k: Kind;
  conn: Conn;
  canChange: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const fromContainer = conn.source === 'container';
  const path = `${API}/${k.kind}/${conn.id}`;

  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await pinFetch(`${path}/test`, {
        method: 'POST',
        headers: WRITE_HEADERS,
      });
      setResult((await r.json()) as Result);
      await onChanged();
    } catch {
      setResult({ ok: false, error: "Can't reach haview." });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Remove ${conn.name}? What uses it stops working on every screen.`)) return;
    const r = await pinFetch(path, {
      method: 'DELETE',
      headers: WRITE_HEADERS,
    }).catch(() => null);
    const a = r ? ((await r.json().catch(() => ({}))) as Result) : null;
    if (!a?.ok) {
      setResult({ ok: false, error: a?.error ?? 'Could not remove it.' });
      return;
    }
    if (k.kind === 'envview') forgetBoard();
    await onChanged();
  };

  if (editing)
    return (
      <ConnForm
        k={k}
        conn={conn}
        onDone={async (saved) => {
          setEditing(false);
          if (saved) await onChanged();
        }}
      />
    );

  const secrets = k.fields.filter((f) => f.kind === 'secret');
  return (
    <div class={c.card}>
      <div class={c.cardHead}>
        <span class={c.cardName}>
          {k.multi ? conn.name : (conn.values.url as string) || k.name}
        </span>
        {fromContainer && (
          <span class={c.chip} title="Set in the container's settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12,17A2,2 0 0,0 14,15C14,13.89 13.1,13 12,13A2,2 0 0,0 10,15A2,2 0 0,0 12,17M18,8A2,2 0 0,1 20,10V20A2,2 0 0,1 18,22H6A2,2 0 0,1 4,20V10C4,8.89 4.9,8 6,8H7V6A5,5 0 0,1 12,1A5,5 0 0,1 17,6V8H18M12,3A3,3 0 0,0 9,6V8H15V6A3,3 0 0,0 12,3Z" />
            </svg>
            Set by the container
          </span>
        )}
        <StatusChip conn={conn} />
      </div>
      <dl class={c.facts}>
        {k.multi && conn.values.url && (
          <>
            <dt>Address</dt>
            <dd>{conn.values.url as string}</dd>
          </>
        )}
        {k.fields
          .filter((f) => f.kind === 'text' && conn.values[f.key])
          .map((f) => (
            <Fragment key={f.key}>
              <dt>{f.label}</dt>
              <dd>{conn.values[f.key] as string}</dd>
            </Fragment>
          ))}
        {(conn.info ?? []).map((i) => (
          <Fragment key={i.label}>
            <dt>{i.label}</dt>
            <dd>
              <code class={c.copyable}>{fullUrl(i.value)}</code>
              {i.copy && <CopyButton text={fullUrl(i.value)} />}
            </dd>
          </Fragment>
        ))}
        {secrets.map((f) => (
          <Fragment key={f.key}>
            <dt>{f.label}</dt>
            <dd>
              {conn.secrets[f.key]?.set
                ? conn.secrets[f.key].since
                  ? `Saved ${day(conn.secrets[f.key].since)}`
                  : 'Saved'
                : 'None'}
            </dd>
          </Fragment>
        ))}
      </dl>
      {conn.status && !conn.status.ok && conn.status.error && (
        <p class={styles.msgErr}>{conn.status.error}</p>
      )}
      {result && <ResultView r={result} />}
      {fromContainer ? (
        <p class={styles.dim}>
          Change it in the container's settings, or remove those settings to manage it here.
        </p>
      ) : (
        canChange && (
          <div class={styles.buttonRow}>
            <button
              type="button"
              class={styles.fileBtn}
              disabled={busy}
              onClick={() => void test()}
            >
              {busy ? 'Checking…' : 'Test'}
            </button>
            <button type="button" class={styles.fileBtn} onClick={() => setEditing(true)}>
              Change
            </button>
            {!k.required && (
              <button type="button" class={styles.fileBtn} onClick={() => void remove()}>
                Remove
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}

function ResultView({ r }: { r: Result }) {
  if (!r.ok) return <p class={styles.msgErr}>{r.error ?? 'That did not work.'}</p>;
  return (
    <div>
      {r.summary && <p class={styles.msgOk}>{r.summary}</p>}
      {r.features && (
        <ul class={c.features}>
          {r.features.map((f) => (
            <li key={f.name} data-ok={f.ok ? '' : undefined}>
              <span aria-hidden="true">{f.ok ? '✓' : '!'}</span> {f.name}
              {f.note && <span class={c.featNote}> {f.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** add (no conn) or change one connection; saves only after haview checked it */
function ConnForm({
  k,
  conn,
  onDone,
}: {
  k: Kind;
  conn?: Conn;
  onDone: (saved: boolean) => Promise<void> | void;
}) {
  const [name, setName] = useState(conn?.name ?? (k.multi && k.connections.length ? '' : k.name));
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const v: Record<string, string | boolean> = {};
    for (const f of k.fields)
      if (f.kind !== 'secret') v[f.key] = conn?.values[f.key] ?? (f.kind === 'bool' ? false : '');
    return v;
  });
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  /** secrets made with "Make one": shown in plain text so they can be copied */
  const [made, setMade] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  // a new address (or account) means every secret must be typed again
  const moved =
    !!conn &&
    k.fields.some(
      (f) =>
        (f.kind === 'url' || f.key === 'username') &&
        (conn.values[f.key] ?? '') !== (values[f.key] ?? ''),
    );

  const save = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await pinFetch(`${API}/${k.kind}/${conn?.id ?? 'new'}`, {
        method: 'PUT',
        headers: WRITE_HEADERS,
        body: JSON.stringify({ name, values, secrets }),
      });
      const a = (await r.json()) as Result;
      setResult(a);
      if (a.reauth) await onDone(false);
      if (a.ok) {
        if (k.kind === 'envview') forgetBoard();
        if (k.kind === 'ha') serverConfig.value = await fetchServerConfig();
        // leave the result up for a moment, then show the card
        setTimeout(() => void onDone(true), a.features?.some((f) => !f.ok) ? 4000 : 1200);
      }
    } catch {
      setResult({ ok: false, error: "Can't reach haview." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class={c.card}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div class={c.cardHead}>
        <span class={c.cardName}>{conn ? `Change ${conn.name}` : `Connect ${k.name}`}</span>
      </div>
      {k.multi && (
        <label class={styles.stackField}>
          Name
          <input
            type="text"
            maxLength={40}
            placeholder="Home, Mom's house, Office…"
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>
      )}
      {k.fields.map((f) => {
        if (f.kind === 'bool')
          return (
            <label key={f.key} class={c.check}>
              <input
                type="checkbox"
                checked={values[f.key] === true}
                onChange={(e) =>
                  setValues({
                    ...values,
                    [f.key]: (e.target as HTMLInputElement).checked,
                  })
                }
              />
              <span>
                {f.label}
                {f.help && <span class={c.help}>{f.help}</span>}
              </span>
            </label>
          );
        const isSecret = f.kind === 'secret';
        const saved = isSecret && conn?.secrets[f.key]?.set && !moved;
        return (
          <label key={f.key} class={styles.stackField}>
            {f.label}
            <input
              type={isSecret && !made[f.key] ? 'password' : 'text'}
              inputMode={f.kind === 'url' ? 'url' : undefined}
              autocomplete="off"
              spellcheck={false}
              placeholder={saved ? 'Saved. Leave empty to keep it' : f.placeholder}
              value={isSecret ? (secrets[f.key] ?? '') : (values[f.key] as string)}
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (isSecret) setSecrets({ ...secrets, [f.key]: v });
                else setValues({ ...values, [f.key]: v });
              }}
            />
            {f.generate && (
              <span class={styles.buttonRow}>
                <button
                  type="button"
                  class={styles.fileBtn}
                  onClick={() => {
                    setSecrets({ ...secrets, [f.key]: randomSecret() });
                    setMade({ ...made, [f.key]: true });
                  }}
                >
                  Make one
                </button>
                {made[f.key] && secrets[f.key] && <CopyButton text={secrets[f.key]} />}
              </span>
            )}
            {f.help && <span class={c.help}>{f.help}</span>}
          </label>
        );
      })}
      {moved && k.fields.some((f) => f.kind === 'secret' && conn?.secrets[f.key]?.set) && (
        <p class={c.note}>
          The address changed, so type the saved passwords and keys again. haview never sends a
          saved one to a new address.
        </p>
      )}
      {result && <ResultView r={result} />}
      <div class={styles.buttonRow}>
        <button type="submit" class={styles.primaryBtn} disabled={busy}>
          {busy ? 'Checking…' : 'Check and save'}
        </button>
        <button type="button" class={styles.fileBtn} onClick={() => void onDone(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
