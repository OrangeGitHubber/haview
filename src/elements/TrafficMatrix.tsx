import { useEffect, useMemo, useState } from 'preact/hooks';
import { Fragment } from 'preact';
import { Modal } from '../components/Modal';
import { showToast } from '../components/Toast';
import { fontScaleOf } from '../lib/fontSizePresets';
import type { ElementProps } from '../grid/elements';
import {
  WINDOWS,
  UNIDENTIFIED_APP,
  appLabel,
  fetchLive,
  fetchNames,
  fetchTraffic,
  fmtBytes,
  fmtRate,
  setBlock,
  setDeviceBlock,
  unlock,
  lock,
  unlockedUntil,
  PinNeededError,
  type NameList,
  type OtherRule,
  type TrafficData,
} from './trafficApi';
import styles from './trafficMatrix.module.css';

export interface TrafficMatrixOptions {
  /** default window in seconds (one of WINDOWS) */
  window?: number;
  /** chosen device MACs, in row order; empty = the busiest `deviceCount` */
  devices?: string[];
  deviceCount?: number;
  /** servers / network gear shown in a second, view-only section (never blockable here) */
  infraDevices?: string[];
  /** chosen compound app ids, in column order; empty = the busiest `appCount` */
  apps?: number[];
  appCount?: number;
  /** display names that override UniFi's (key = MAC / app id) */
  deviceLabels?: Record<string, string>;
  appLabels?: Record<string, string>;
  /** show the live speed column (default on) */
  showLive?: boolean;
  /** show the "24 h ↓" column: total download per device, all apps (default on) */
  showDay?: boolean;
  /** leave out the "Unidentified" (encrypted) column (default on) */
  hideUnidentified?: boolean;
  title?: string;
  fontScale?: number;
}

interface Cell {
  mac: string;
  device: string;
  appId: number;
  app: string;
  down: number;
  up: number;
}

const LIVE_MS = 15000;
const DAY_MS = 5 * 60000;
const DAY = 86400;

export default function TrafficMatrix({ element, editing }: ElementProps) {
  const o = (element.options ?? {}) as TrafficMatrixOptions;
  const [win, setWin] = useState<number>(
    WINDOWS.some((w) => w.seconds === o.window) ? (o.window as number) : 1800,
  );
  const [data, setData] = useState<TrafficData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, { down: number; up: number }>>({});
  const [open, setOpen] = useState<Cell | null>(null);
  const [openDev, setOpenDev] = useState<{ mac: string; name: string; infra?: boolean } | null>(null);
  /** a change waiting for the PIN pad */
  const [pinFor, setPinFor] = useState<(() => Promise<void>) | null>(null);
  const [, setTick] = useState(0);
  const until = unlockedUntil();

  // count the unlock badge down, and drop it when it expires
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [until]);

  /** run a change, asking for the PIN first when the server wants one */
  const guarded = (run: () => Promise<void>) => {
    if (data?.pinRequired && !unlockedUntil()) {
      setPinFor(() => run);
      return;
    }
    void run().catch((e) => {
      if (e instanceof PinNeededError) setPinFor(() => run);
      else showToast({ message: (e as Error).message, duration: 8000 });
    });
  };
  const [busy, setBusy] = useState(false);
  const [allNames, setAllNames] = useState<NameList | null>(null);
  const [dayData, setDayData] = useState<TrafficData | null>(null);
  const showLive = o.showLive !== false;
  const showDay = o.showDay !== false;

  useEffect(() => {
    fetchNames()
      .then(setAllNames)
      .catch(() => {
        /* columns fall back to "App cat/id" */
      });
  }, []);

  // follow a changed default from the settings dialog
  useEffect(() => {
    if (WINDOWS.some((w) => w.seconds === o.window)) setWin(o.window as number);
  }, [o.window]);

  const load = async () => {
    try {
      const d = await fetchTraffic(win);
      setData(d);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (!stop && document.visibilityState !== 'hidden') void load();
    };
    tick();
    const id = setInterval(tick, win <= 1800 ? 30000 : 60000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [win]);

  // 24 h totals for the "24 h ↓" column, independent of the chosen window
  useEffect(() => {
    if (!showDay || win === DAY) return;
    let stop = false;
    const tick = () => {
      if (stop || document.visibilityState === 'hidden') return;
      fetchTraffic(DAY)
        .then((d) => !stop && setDayData(d))
        .catch(() => {
          /* column just goes blank */
        });
    };
    tick();
    const id = setInterval(tick, DAY_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [showDay, win]);

  useEffect(() => {
    if (!showLive) return;
    let stop = false;
    const tick = () => {
      if (stop || document.visibilityState === 'hidden') return;
      fetchLive()
        .then((r) => !stop && setLive(r))
        .catch(() => {
          /* live column just goes blank */
        });
    };
    tick();
    const id = setInterval(tick, LIVE_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [showLive]);

  const view = useMemo(() => {
    if (!data) return null;
    const byMac = new Map(data.clients.map((c) => [c.mac, c]));
    const devLabel = (mac: string, fallback: string) => o.deviceLabels?.[mac]?.trim() || fallback;

    const infraMacs = new Set(o.infraDevices ?? []);
    const familyRows =
      o.devices && o.devices.length > 0
        ? o.devices
            .filter((mac) => !infraMacs.has(mac))
            .map((mac) => {
              const c = byMac.get(mac);
              return { mac, name: devLabel(mac, c?.name ?? mac), usage: c?.usage ?? [], infra: false };
            })
        : data.clients
            .filter((c) => !infraMacs.has(c.mac))
            .slice(0, Math.max(1, o.deviceCount ?? 8))
            .map((c) => ({ mac: c.mac, name: devLabel(c.mac, c.name), usage: c.usage, infra: false }));
    const infraRows = (o.infraDevices ?? []).map((mac) => {
      const c = byMac.get(mac);
      return { mac, name: devLabel(mac, c?.name ?? mac), usage: c?.usage ?? [], infra: true };
    });
    const rows = [...familyRows, ...infraRows];

    const appById = new Map(data.apps.map((a) => [a.id, a]));
    const hideUnid = o.hideUnidentified !== false;
    let cols: number[];
    if (o.apps && o.apps.length > 0) {
      cols = o.apps;
    } else {
      // busiest apps across the shown devices
      const sums = new Map<number, number>();
      for (const r of familyRows.length ? familyRows : rows)
        for (const [id, d, u] of r.usage) sums.set(id, (sums.get(id) ?? 0) + d + u);
      cols = [...sums.entries()]
        .filter(([id]) => !(hideUnid && id === UNIDENTIFIED_APP))
        .sort((a, b) => b[1] - a[1])
        .slice(0, Math.max(1, o.appCount ?? 8))
        .map(([id]) => id);
    }
    const colInfo = cols.map((id) => {
      const cat = Math.floor(id / 65536);
      const a = appById.get(id) ?? {
        id,
        cat,
        app: id % 65536,
        name: allNames?.apps[String(id)] ?? null,
        catName: allNames?.cats[String(cat)] ?? null,
      };
      return { id, label: appLabel(a, o.appLabels), catName: a.catName };
    });

    const cells = rows.map((r) => {
      const m = new Map(r.usage.map(([id, d, u]) => [id, [d, u] as [number, number]]));
      return cols.map((id) => m.get(id) ?? ([0, 0] as [number, number]));
    });
    // heat is scaled per section, so busy servers don't wash out the family rows
    let max = 0;
    let infraMax = 0;
    cells.forEach((row, i) => {
      for (const [d, u] of row) {
        if (rows[i].infra) infraMax = Math.max(infraMax, d + u);
        else max = Math.max(max, d + u);
      }
    });

    const blocked = new Map<string, boolean>();
    for (const b of data.blocks) blocked.set(`${b.mac}|${b.appId}`, b.enabled);
    const devBlocked = new Set((data.deviceBlocks ?? []).filter((b) => b.enabled).map((b) => b.mac));

    return { rows, colInfo, cells, max, infraMax, blocked, devBlocked };
  }, [
    data,
    allNames,
    o.devices,
    o.deviceCount,
    o.infraDevices,
    o.apps,
    o.appCount,
    o.deviceLabels,
    o.appLabels,
    o.hideUnidentified,
  ]);

  const toggle = async (cell: Cell, block: boolean) => {
    setBusy(true);
    try {
      const r = await setBlock(cell.mac, cell.appId, block);
      setOpen(null);
      if (r.overriddenBy.length > 0) {
        showToast({
          message: `${cell.app} block for ${cell.device} is on, but "${r.overriddenBy[0].name}" allows it first in UniFi.`,
          duration: 10000,
        });
      } else {
        showToast({
          message: `${cell.app} ${r.blocked ? 'blocked' : 'unblocked'} for ${cell.device}.`,
          actionLabel: 'Undo',
          onAction: () => guarded(() => setBlock(cell.mac, cell.appId, !r.blocked).then(load)),
          duration: 8000,
        });
      }
      await load();
    } catch (e) {
      if (e instanceof PinNeededError) throw e;
      showToast({ message: (e as Error).message, duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  const toggleDevice = async (dev: { mac: string; name: string }, block: boolean) => {
    setBusy(true);
    try {
      const r = await setDeviceBlock(dev.mac, block);
      setOpenDev(null);
      showToast({
        message: r.blocked ? `All internet blocked for ${dev.name}.` : `Internet unblocked for ${dev.name}.`,
        actionLabel: 'Undo',
        onAction: () => guarded(() => setDeviceBlock(dev.mac, !r.blocked).then(load)),
        duration: 8000,
      });
      await load();
    } catch (e) {
      if (e instanceof PinNeededError) throw e;
      showToast({ message: (e as Error).message, duration: 8000 });
    } finally {
      setBusy(false);
    }
  };

  const daySource = win === DAY ? data : dayData;
  const dayDown = new Map<string, number>((daySource?.clients ?? []).map((c) => [c.mac, c.down]));
  // 🏆 goes to the busiest family device; servers get their own bar scale
  let dayMax = 0;
  let dayTop = '';
  let dayInfraMax = 0;
  for (const r of view?.rows ?? []) {
    const v = dayDown.get(r.mac) ?? 0;
    if (r.infra) dayInfraMax = Math.max(dayInfraMax, v);
    else if (v > dayMax) {
      dayMax = v;
      dayTop = r.mac;
    }
  }

  const cardScale = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;
  const title = o.title?.trim() || 'Network traffic';

  return (
    <div class={styles.card} style={cardScale}>
      <div class={styles.head}>
        <span class={styles.title}>{title}</span>
        {data?.pinRequired && data.canBlock && until > 0 && (
          <button class={styles.unlocked} onClick={() => void lock().then(() => setTick((t) => t + 1))}>
            🔓 {Math.max(0, Math.ceil((until - Date.now()) / 1000))} s · Lock
          </button>
        )}
        <div class={styles.seg} role="group" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button
              key={w.seconds}
              class={`${styles.segBtn}${w.seconds === win ? ` ${styles.segActive}` : ''}`}
              onClick={() => setWin(w.seconds)}
              disabled={editing}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {error && !data && <div class={styles.msg}>{error}</div>}
      {!error && !data && <div class={styles.msg}>Loading traffic…</div>}

      {view && (
        <div class={styles.scroll}>
          <table class={styles.table}>
            <thead>
              <tr>
                <th class={styles.corner}>Device</th>
                {showLive && <th class={styles.liveHead}>Now ↓</th>}
                {showDay && (
                  <th class={styles.liveHead} title="Total downloaded in the last 24 hours, all apps">
                    24 h ↓
                  </th>
                )}
                {view.colInfo.map((c) => (
                  <th key={c.id} class={styles.appHead} title={c.catName ?? undefined}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r, ri) => (
                <Fragment key={r.mac}>
                {r.infra && (ri === 0 || !view.rows[ri - 1].infra) && (
                  <tr class={styles.sectionRow}>
                    <th colSpan={1 + (showLive ? 1 : 0) + (showDay ? 1 : 0) + view.colInfo.length}>
                      🖥️ Network &amp; servers <span class={styles.sectionNote}>· view only, not blockable here</span>
                    </th>
                  </tr>
                )}
                <tr class={r.infra ? styles.rowInfra : view.devBlocked.has(r.mac) ? styles.rowBlocked : undefined}>
                  <th class={styles.devHead} title={r.mac}>
                    <button
                      class={styles.devBtn}
                      disabled={editing}
                      onClick={() => setOpenDev({ mac: r.mac, name: r.name, infra: r.infra })}
                      aria-label={`${r.name}${view.devBlocked.has(r.mac) ? ', internet blocked' : ''}: device options`}
                    >
                      {r.infra && <span class={styles.icon}>🖥️</span>}
                      {!r.infra && view.devBlocked.has(r.mac) && <span class={styles.icon}>⛔</span>}
                      {r.name}
                    </button>
                  </th>
                  {showLive && (
                    <td class={styles.live}>{live[r.mac] ? fmtRate(live[r.mac].down) : '–'}</td>
                  )}
                  {showDay && (
                    <td
                      class={`${styles.day}${r.mac === dayTop ? ` ${styles.dayTop}` : ''}`}
                      style={
                        {
                          '--pct': (() => {
                            const m = r.infra ? dayInfraMax : dayMax;
                            return m > 0 ? `${Math.round(((dayDown.get(r.mac) ?? 0) / m) * 100)}%` : '0%';
                          })(),
                        } as Record<string, string>
                      }
                      title={r.mac === dayTop ? 'Most data downloaded in the last 24 h' : undefined}
                    >
                      {daySource ? (dayDown.get(r.mac) ? fmtBytes(dayDown.get(r.mac) as number) : '0') : '…'}
                      {r.mac === dayTop && ' 🏆'}
                    </td>
                  )}
                  {view.colInfo.map((c, ci) => {
                    const [down, up] = view.cells[ri][ci];
                    const total = down + up;
                    const key = `${r.mac}|${c.id}`;
                    const mine = view.blocked.get(key) === true;
                    const others: OtherRule[] = data?.otherRules[key] ?? [];
                    const otherBlock = others.find((x) => x.action === 'block');
                    const scale = r.infra ? view.infraMax : view.max;
                    const heat = total > 0 && scale > 0 ? Math.log10(total + 1) / Math.log10(scale + 1) : 0;
                    const cls = [
                      styles.cell,
                      mine ? styles.blocked : '',
                      !mine && otherBlock ? (otherBlock.scheduled ? styles.ruleSched : styles.rule) : '',
                    ].join(' ');
                    return (
                      <td
                        key={c.id}
                        class={cls}
                        style={{ '--heat': heat.toFixed(3) } as Record<string, string>}
                      >
                        <button
                          class={styles.cellBtn}
                          disabled={editing || r.infra || c.id === UNIDENTIFIED_APP}
                          onClick={() =>
                            setOpen({ mac: r.mac, device: r.name, appId: c.id, app: c.label, down, up })
                          }
                          aria-label={`${c.label} on ${r.name}: ${fmtBytes(total)}${mine ? ', blocked' : ''}`}
                        >
                          {mine && <span class={styles.icon}>⛔</span>}
                          {total > 0 ? fmtBytes(total) : '·'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
          {error && <div class={styles.stale}>Not updating: {error}</div>}
        </div>
      )}

      {pinFor && (
        <PinPad
          onCancel={() => setPinFor(null)}
          onUnlocked={() => {
            const run = pinFor;
            setPinFor(null);
            void run().catch((e) => showToast({ message: (e as Error).message, duration: 8000 }));
          }}
        />
      )}

      {openDev && data && (
        <DeviceDialog
          name={openDev.name}
          mac={openDev.mac}
          infra={!!openDev.infra}
          live={live[openDev.mac]}
          day={dayDown.get(openDev.mac)}
          blocked={(data.deviceBlocks ?? []).some((b) => b.mac === openDev.mac && b.enabled)}
          others={data.otherDeviceRules?.[openDev.mac] ?? []}
          canBlock={data.canBlock}
          busy={busy}
          onToggle={(b) => guarded(() => toggleDevice(openDev, b))}
          onClose={() => setOpenDev(null)}
        />
      )}

      {open && data && (
        <CellDialog
          cell={open}
          windowLabel={WINDOWS.find((w) => w.seconds === win)?.label ?? ''}
          blocked={data.blocks.some((b) => b.mac === open.mac && b.appId === open.appId && b.enabled)}
          others={data.otherRules[`${open.mac}|${open.appId}`] ?? []}
          canBlock={data.canBlock}
          busy={busy}
          onToggle={(b) => guarded(() => toggle(open, b))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function CellDialog({
  cell,
  windowLabel,
  blocked,
  others,
  canBlock,
  busy,
  onToggle,
  onClose,
}: {
  cell: Cell;
  windowLabel: string;
  blocked: boolean;
  others: OtherRule[];
  canBlock: boolean;
  busy: boolean;
  onToggle: (block: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} maxWidth={420} labelledBy="tm-dialog-title">
      <div class={styles.dialog}>
        <h2 id="tm-dialog-title" class={styles.dialogTitle}>
          {cell.app} · {cell.device}
        </h2>
        <p class={styles.dialogLine}>
          Last {windowLabel}: <strong>{fmtBytes(cell.down)}</strong> down, <strong>{fmtBytes(cell.up)}</strong> up
        </p>
        <p class={styles.dialogLine}>
          haview block: <strong>{blocked ? 'on ⛔' : 'off'}</strong>
        </p>
        {others.length > 0 && (
          <div class={styles.rules}>
            Other UniFi rules for this:
            <ul>
              {others.map((r) => (
                <li key={r.name}>
                  {r.action === 'block' ? '🛡️ blocks' : '✅ allows'}: {r.name}
                  {r.scheduled ? ' (only at scheduled times)' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!canBlock && <p class={styles.dialogNote}>Your login can view traffic but not block it.</p>}
        <div class={styles.dialogButtons}>
          {canBlock &&
            (blocked ? (
              <button class={styles.btn} disabled={busy} onClick={() => onToggle(false)}>
                Unblock
              </button>
            ) : (
              <button class={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => onToggle(true)}>
                Block {cell.app}
              </button>
            ))}
          <button class={styles.btn} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DeviceDialog({
  name,
  mac,
  infra,
  live,
  day,
  blocked,
  others,
  canBlock,
  busy,
  onToggle,
  onClose,
}: {
  name: string;
  mac: string;
  infra: boolean;
  live?: { down: number; up: number };
  day?: number;
  blocked: boolean;
  others: OtherRule[];
  canBlock: boolean;
  busy: boolean;
  onToggle: (block: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} maxWidth={420} labelledBy="tm-dev-title">
      <div class={styles.dialog}>
        <h2 id="tm-dev-title" class={styles.dialogTitle}>
          {name}
        </h2>
        <p class={styles.dialogLine}>
          <span class={styles.mac}>{mac}</span>
        </p>
        <p class={styles.dialogLine}>
          Now: <strong>{live ? fmtRate(live.down) : 'offline'}</strong> down
          {day !== undefined && (
            <>
              {' '}
              · last 24 h: <strong>{fmtBytes(day)}</strong> down
            </>
          )}
        </p>
        <p class={styles.dialogLine}>
          Internet: <strong>{blocked ? 'blocked ⛔' : 'allowed'}</strong>
        </p>
        {others.length > 0 && (
          <div class={styles.rules}>
            Other UniFi rules that block this device:
            <ul>
              {others.map((r) => (
                <li key={r.name}>
                  🛡️ {r.name}
                  {r.scheduled ? ' (only at scheduled times)' : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
        {infra ? (
          <p class={styles.dialogNote}>
            🖥️ This is a server or network device. Blocking it from here could take down Plex, Home Assistant, this
            dashboard or the whole network, so it is view only. Change its rules in UniFi if you really need to.
          </p>
        ) : (
          <p class={styles.dialogNote}>
            Blocks everything this device sends to the internet. Things on the home network (printer, casting, Home
            Assistant) keep working.
          </p>
        )}
        {!canBlock && !infra && <p class={styles.dialogNote}>Your login can view traffic but not block it.</p>}
        <div class={styles.dialogButtons}>
          {canBlock &&
            !infra &&
            (blocked ? (
              <button class={styles.btn} disabled={busy} onClick={() => onToggle(false)}>
                Unblock internet
              </button>
            ) : (
              <button class={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => onToggle(true)}>
                Block all internet
              </button>
            ))}
          <button class={styles.btn} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Big on-screen keypad; the server checks the PIN and rate-limits tries. */
function PinPad({ onCancel, onUnlocked }: { onCancel: () => void; onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (value: string) => {
    if (!value || busy) return;
    setBusy(true);
    try {
      await unlock(value);
      onUnlocked();
    } catch (e) {
      setErr((e as Error).message);
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const press = (k: string) => {
    setErr(null);
    if (k === '⌫') setPin((p) => p.slice(0, -1));
    else if (k === 'OK') void submit(pin);
    else if (pin.length < 12) setPin((p) => p + k);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('⌫');
      else if (e.key === 'Enter') press('OK');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <Modal onClose={onCancel} maxWidth={340} labelledBy="tm-pin-title">
      <div class={styles.dialog}>
        <h2 id="tm-pin-title" class={styles.dialogTitle}>
          🔒 Enter PIN
        </h2>
        <p class={styles.dialogNote}>Changing blocks needs the PIN. It stays unlocked for 2 minutes.</p>
        <div class={styles.pinDots} aria-live="polite">
          {pin.length ? '●'.repeat(pin.length) : <span class={styles.pinHint}>—</span>}
        </div>
        {err && <p class={styles.pinErr}>{err}</p>}
        <div class={styles.pinGrid}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => (
            <button
              key={k}
              class={`${styles.pinKey}${k === 'OK' ? ` ${styles.pinOk}` : ''}`}
              disabled={busy || (k === 'OK' && !pin)}
              onClick={() => press(k)}
              aria-label={k === '⌫' ? 'Delete' : k === 'OK' ? 'Unlock' : k}
            >
              {k}
            </button>
          ))}
        </div>
        <div class={styles.dialogButtons}>
          <button class={styles.btn} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
