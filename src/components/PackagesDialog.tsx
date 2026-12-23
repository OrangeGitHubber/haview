import { useEffect, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { fmtDate, fmtTime } from '../lib/datetime';
import { hidePackage, type PackageGroup, type Packages, type ShippedPackage } from '../lib/ha/packages';
import opt from './options.module.css';
import styles from './pageHeader.module.css';

const TITLES: Record<PackageGroup, string> = {
  late: 'Late',
  today: 'Today',
  coming: 'On the way',
  delivered: 'Delivered today',
};
const ICONS: Record<PackageGroup, string> = {
  late: 'mdi:package-variant-closed-remove',
  today: 'mdi:truck-delivery-outline',
  coming: 'mdi:package-variant-closed',
  delivered: 'mdi:package-variant-closed-check',
};

/** a promised day is a plain date: the same day in every time zone */
function day(eta: string): string {
  return new Date(`${eta}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function when(p: ShippedPackage): [string, string] {
  if (p.group === 'delivered')
    return [p.doneAt ? fmtTime(p.doneAt, { hour: 'numeric', minute: '2-digit' }) : 'Delivered', ''];
  if (p.group === 'today') return [p.out ? 'Out for delivery' : 'Today', p.window];
  if (p.group === 'late') return [`Due ${day(p.eta)}`, ''];
  return p.eta ? [day(p.eta), p.window] : ['Shipped', 'no date yet'];
}

/**
 * Behind the packages pill: what is late, due today, on the way and delivered
 * today. "Track" opens the carrier's page; "Hide" takes a package off the
 * list on every screen (for one that never got a "delivered" email).
 */
export function PackagesDialog({ packages, onClose }: { packages: Packages; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  const { items, quiet } = packages;
  useEffect(() => {
    if (!items.length) onClose();
  }, [items.length]);

  const hide = (p: ShippedPackage) => {
    setBusy(p.key);
    setErr('');
    hidePackage(p)
      .catch((e: unknown) =>
        setErr(
          `Home Assistant refused it: ${(e as { message?: string })?.message ?? String(e)}`.slice(0, 200),
        ),
      )
      .finally(() => setBusy(null));
  };

  return (
    <Modal onClose={onClose} maxWidth={560} label="Packages">
      <header class={opt.header}>
        <span>Packages</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={opt.form}>
        {(Object.keys(TITLES) as PackageGroup[]).map((g) => {
          const rows = items.filter((p) => p.group === g);
          return (
            rows.length > 0 && (
              <section key={g} class={`${styles.pkGroup} ${styles[`pk_${g}`]}`}>
                <h3>{TITLES[g]}</h3>
                <ul class={styles.batList}>
                  {rows.map((p) => {
                    const [main, sub] = when(p);
                    return (
                      <li key={p.key} class={`${styles.batRow} ${styles.pkRow}`}>
                        <MdiIcon names={[ICONS[g]]} class={styles.batIcon} />
                        <span class={styles.batName}>
                          {p.shop}
                          <small>
                            {[p.what, p.who && `for ${p.who}`, p.carrier !== p.shop && p.carrier]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        </span>
                        <span class={styles.batLevel}>
                          <b>{main}</b>
                          {sub && <small>{sub}</small>}
                        </span>
                        <span class={styles.newAnswer}>
                          {p.url && (
                            <a class={styles.allOff} href={p.url} target="_blank" rel="noopener noreferrer">
                              <MdiIcon names={['mdi:map-marker-path']} />
                              Track
                            </a>
                          )}
                          <button
                            type="button"
                            class={styles.allOff}
                            disabled={busy !== null}
                            onClick={() => hide(p)}
                            aria-label={`Hide ${p.shop} ${p.what}`}
                          >
                            Hide
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )
          );
        })}
        {err && <p class={styles.newErr}>{err}</p>}
        {quiet.map((q) => (
          <p key={q.person} class={styles.pkQuiet}>
            <MdiIcon names={['mdi:email-alert-outline']} />
            {q.person}’s mailbox has not been read since{' '}
            {fmtDate(q.since, { weekday: 'short', month: 'short', day: 'numeric' })},{' '}
            {fmtTime(q.since, { hour: 'numeric', minute: '2-digit' })}. This list may be out of date.
          </p>
        ))}
        <p class={opt.dim}>From the shipping emails, so it is as fresh as the last email.</p>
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
