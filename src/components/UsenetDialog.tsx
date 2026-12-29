import { useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { callService } from 'home-assistant-js-websocket';
import { getConnection } from '../lib/ha/connection';
import { noteAction } from '../lib/history';
import { withPin } from '../lib/pin';
import { fmtGb, type UsenetBlock } from '../lib/ha/usenet';
import { useAutoClose } from '../lib/useAutoClose';
import { settings } from '../lib/settings';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

const SIZES = [50, 100];

/**
 * Behind the Usenet pill: what is left of the prepaid block, and "I bought a
 * new block" buttons. Saving needs the PIN and runs HA's
 * script.usenet_new_block, which sets SABnzbd's limit to what is left plus
 * the new block (and turns the server back on). The pill and HA's daily
 * Slack post stop once the sensor is above the warning level again.
 */
export function UsenetDialog({ block, onClose }: { block: UsenetBlock; onClose: () => void }) {
  const [size, setSize] = useState<number | null>(null);
  const [other, setOther] = useState('');
  const [price, setPrice] = useState('');
  const [sent, setSent] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // closes by itself like the other pill lists
  const secs = busy ? 0 : settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);

  const otherGb = Number.parseFloat(other);
  const gb = size ?? (Number.isFinite(otherGb) && otherGb > 0 && otherGb <= 10000 ? otherGb : null);
  const left = Math.max(0, block.left ?? 0);
  const pct = block.quota ? Math.max(0, Math.min(100, (left / block.quota) * 100)) : 0;
  const warnPct = block.quota ? Math.min(100, (block.warnBelow / block.quota) * 100) : 0;

  const save = () => {
    if (gb === null) return;
    withPin('Adding a Usenet block needs the PIN.', () => {
      const data: Record<string, unknown> = { size_gb: gb };
      if (price.trim()) data.price = price.trim().slice(0, 20);
      setBusy(true);
      setErr('');
      getConnection()
        .then((conn) => callService(conn, 'script', 'usenet_new_block', data))
        .then(() => {
          setSent(gb);
          noteAction({ what: 'usenetBlock', gb });
        })
        .catch((e: unknown) =>
          setErr(
            `Home Assistant refused it: ${
              (e as { message?: string })?.message ?? String(e)
            }`.slice(0, 200),
          ),
        )
        .finally(() => setBusy(false));
    });
  };

  return (
    <Modal onClose={onClose} maxWidth={480} label="Usenet data">
      <header class={opt.header}>
        <span>Usenet data (NewsDemon)</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        <div class={`${styles.batRow} ${styles.usenetRow}`}>
          <MdiIcon names={['mdi:download-network-outline']} class={styles.batIcon} />
          <span class={styles.batName}>
            {block.serverOn ? 'Left of the block' : 'Block used up'}
            <small>
              {block.quota !== null && `limit ${fmtGb(block.quota)}`}
              {block.used !== null && ` · used ${fmtGb(block.used)}`}
            </small>
          </span>
          <span class={styles.batLevel}>
            <b>{fmtGb(block.left)}</b>
            <small>warns below {fmtGb(block.warnBelow)}</small>
          </span>
          <span
            class={styles.batBar}
            style={{ '--lvl': `${pct}%`, '--thr': `${warnPct}%` } as Record<string, string>}
            aria-hidden="true"
          />
        </div>

        {sent !== null ? (
          <p class={styles.batBuy}>
            <MdiIcon names={['mdi:check']} /> Sent to Home Assistant: new limit about{' '}
            {fmtGb(left + sent)}. The pill goes away once HA has read SABnzbd again (a few
            seconds).
          </p>
        ) : !block.canAdd ? (
          <p class={opt.warn}>
            Home Assistant has no script.usenet_new_block yet, so this can't add a block. Set it
            up from docs/usenet-block.md, or raise the limit in SABnzbd by hand.
          </p>
        ) : (
          <>
            <div class={opt.row}>
              Bought a new block?
              <div class={opt.seg}>
                {SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    class={`${opt.segBtn}${size === n ? ` ${opt.segActive}` : ''}`}
                    onClick={() => {
                      setSize(n);
                      setOther('');
                    }}
                  >
                    {n} GB
                  </button>
                ))}
                <input
                  class={opt.num}
                  type="number"
                  inputMode="decimal"
                  min="1"
                  placeholder="Other"
                  aria-label="Other size in GB"
                  value={other}
                  onInput={(e) => {
                    setOther((e.target as HTMLInputElement).value);
                    setSize(null);
                  }}
                />
              </div>
            </div>
            <label class={opt.row}>
              What it cost (optional, goes in HA's logbook)
              <input
                type="text"
                placeholder="$15"
                maxLength={20}
                value={price}
                onInput={(e) => setPrice((e.target as HTMLInputElement).value)}
              />
            </label>
            <div class={styles.batFoot}>
              <span class={opt.dim}>
                {gb !== null
                  ? `New limit: ${fmtGb(left)} left + ${fmtGb(gb)} = ${fmtGb(left + gb)}`
                  : 'Pick the size you bought.'}
              </span>
              <button
                type="button"
                class={opt.goBtn}
                disabled={gb === null || busy}
                onClick={save}
              >
                {busy ? 'Adding…' : 'Add the block'}
              </button>
            </div>
            {err && <p class={opt.warn}>{err}</p>}
          </>
        )}
      </div>
      {secs > 0 && (
        <div
          key={round}
          class={`${styles.wxTimer} ${styles.listTimer}`}
          style={{ animationDuration: `${secs}s` }}
          aria-hidden="true"
        />
      )}
    </Modal>
  );
}
