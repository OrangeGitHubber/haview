import { useEffect, useMemo, useState } from 'preact/hooks';
import { Fragment } from 'preact';
import { Modal } from '../components/Modal';
import { showToast } from '../components/Toast';
import { updateElementOptions } from '../lib/settings';
import { fontScaleOf } from '../lib/fontSizePresets';
import type { ElementProps } from '../grid/elements';
import {
  WINDOWS,
  UNIDENTIFIED_APP,
  appLabel,
  fetchLive,
  fetchNames,
  fetchTraffic,
  fmtAgo,
  fmtBytes,
  fmtSeenAt,
  fmtStamp,
  fmtRate,
  reconnectNote,
  setBlock,
  setDeviceBlock,
  unlock,
  lock,
  unlockedUntil,
  PinNeededError,
  type NameList,
  type OtherRule,
  type DeviceSeen,
  type TrafficData,
} from './trafficApi';
import { TrafficFlow, type FlowStyle } from './TrafficFlow';
import type { FlowApp, TrafficGroup } from './trafficGroups';
import styles from './trafficMatrix.module.css';
import { useTile } from '../grid/tileContext';
import { useElementSize } from '../lib/useElementSize';
import { deviceTypeInfo, guessDeviceType, isDeviceType, type DeviceType } from './deviceTypes';
/* MDI paths, inlined: importing them from '@mdi/js' pulls the whole 2.8 MB set into this tile */
const mdiCancel =
  'M12 2C17.5 2 22 6.5 22 12S17.5 22 12 22 2 17.5 2 12 6.5 2 12 2M12 4C10.1 4 8.4 4.6 7.1 5.7L18.3 16.9C19.3 15.5 20 13.8 20 12C20 7.6 16.4 4 12 4M16.9 18.3L5.7 7.1C4.6 8.4 4 10.1 4 12C4 16.4 7.6 20 12 20C13.9 20 15.6 19.4 16.9 18.3Z';
const mdiLockOpenVariantOutline =
  'M10 13C11.1 13 12 13.89 12 15C12 16.11 11.11 17 10 17S8 16.11 8 15 8.9 13 10 13M18 1C15.24 1 13 3.24 13 6V8H4C2.9 8 2 8.9 2 10V20C2 21.1 2.9 22 4 22H16C17.1 22 18 21.1 18 20V10C18 8.9 17.1 8 16 8H15V6C15 4.34 16.34 3 18 3S21 4.34 21 6V8H23V6C23 3.24 20.76 1 18 1M16 10V20H4V10H16Z';
const mdiSync =
  'M12,18A6,6 0 0,1 6,12C6,11 6.25,10.03 6.7,9.2L5.24,7.74C4.46,8.97 4,10.43 4,12A8,8 0 0,0 12,20V23L16,19L12,15M12,4V1L8,5L12,9V6A6,6 0 0,1 18,12C18,13 17.75,13.97 17.3,14.8L18.76,16.26C19.54,15.03 20,13.57 20,12A8,8 0 0,0 12,4Z';
const mdiShieldOutline =
  'M21,11C21,16.55 17.16,21.74 12,23C6.84,21.74 3,16.55 3,11V5L12,1L21,5V11M12,21C15.75,20 19,15.54 19,11.22V6.3L12,3.18L5,6.3V11.22C5,15.54 8.25,20 12,21Z';
const mdiTrophyOutline =
  'M18 2C17.1 2 16 3 16 4H8C8 3 6.9 2 6 2H2V11C2 12 3 13 4 13H6.2C6.6 15 7.9 16.7 11 17V19.08C8 19.54 8 22 8 22H16C16 22 16 19.54 13 19.08V17C16.1 16.7 17.4 15 17.8 13H20C21 13 22 12 22 11V2H18M6 11H4V4H6V11M16 11.5C16 13.43 15.42 15 12 15C8.59 15 8 13.43 8 11.5V6H16V11.5M20 11H18V4H20V11Z';

/** small inline MDI icon that follows the text colour and size */
function Ico({ d, class: cls }: { d: string; class?: string }) {
  return (
    <svg class={`${styles.svg}${cls ? ` ${cls}` : ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

type RowKind = 'family' | 'infra' | 'media';

export interface TrafficMatrixOptions {
  /** default window in seconds (one of WINDOWS) */
  window?: number;
  /** chosen device MACs, in row order; empty = the busiest `deviceCount` */
  devices?: string[];
  deviceCount?: number;
  /** servers / network gear shown in a second, view-only section (never blockable here) */
  infraDevices?: string[];
  /** TVs / streamers, shown in the second section after the servers (still blockable) */
  mediaDevices?: string[];
  /** chosen compound app ids, in column order; empty = the busiest `appCount` */
  apps?: number[];
  appCount?: number;
  /** device type picked by hand (key = MAC); otherwise guessed from the name / UniFi */
  deviceTypes?: Record<string, DeviceType>;
  /** display names that override UniFi's (key = MAC / app id) */
  deviceLabels?: Record<string, string>;
  appLabels?: Record<string, string>;
  /** show the live speed column (default on) */
  showLive?: boolean;
  /** show the "24 h ↓" column: total download per device, all apps (default on) */
  showDay?: boolean;
  /** "Seen" column: off (default), "3 h ago", or a clock time. Helps tell a
      phone's current private MAC from its old ones */
  lastSeen?: 'off' | 'ago' | 'time';
  /** leave out the "Unidentified" (encrypted) column (default on) */
  hideUnidentified?: boolean;
  /** "Other" column: everything that has no column of its own (default on) */
  showOther?: boolean;
  /** how the traffic flow dialog is drawn (default: strings) */
  flowStyle?: FlowStyle;
  /** groups of the flow diagram behind the 24 h number; unset = haview's own */
  groups?: TrafficGroup[];
  /** apps moved to another group by hand (app id → group id) */
  appGroups?: Record<string, string>;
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
  /** period the numbers are for, when it isn't the chosen window */
  period?: string;
}

const LIVE_MS = 15000;
const DAY_MS = 5 * 60000;
const DAY = 86400;

export default function TrafficMatrix({ pageId, element, editing }: ElementProps) {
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
  const [syncOpen, setSyncOpen] = useState(false);
  /** device whose flow diagram is open; `day` = last 24 h, else the chosen window */
  const [flow, setFlow] = useState<{ mac: string; name: string; infra: boolean; day: boolean } | null>(null);

  // Tiles layout: show only the app columns that fit the tile's width, so a
  // tile never scrolls sideways. Widths are in em of the table text (device,
  // now and 24 h columns ~21em, each app ~5.8em).
  const tile = useTile();
  const { ref: cardRef, size: cardSize } = useElementSize<HTMLDivElement>();
  const cardEl = (cardRef as { current: HTMLDivElement | null }).current;
  const em = cardEl ? parseFloat(getComputedStyle(cardEl).fontSize) || 16 : 16;
  const showOther = o.showOther !== false;
  const appFit =
    tile && cardSize.width > 0
      ? Math.max(2, Math.floor((cardSize.width - 21 * em) / (5.8 * em)) - (showOther ? 1 : 0))
      : 0;
  const [allNames, setAllNames] = useState<NameList | null>(null);
  const [dayData, setDayData] = useState<TrafficData | null>(null);
  const showLive = o.showLive !== false;
  const showDay = o.showDay !== false;
  const seenMode = o.lastSeen === 'ago' || o.lastSeen === 'time' ? o.lastSeen : null;
  const fmtSeen = (s: DeviceSeen | undefined) => (seenMode === 'time' ? fmtSeenAt(s) : fmtAgo(s));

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

  // devices picked in the settings (and renamed ones, for "Sync names"):
  // ask the server for their UniFi names too
  const chosenMacs = [
    ...new Set([
      ...(o.devices ?? []),
      ...(o.infraDevices ?? []),
      ...(o.mediaDevices ?? []),
      ...Object.keys(o.deviceLabels ?? {}),
    ]),
  ];

  /** renamed devices whose name here differs from the one UniFi has now */
  const nameDiffs = useMemo(() => {
    if (!data) return [];
    return Object.entries(o.deviceLabels ?? {})
      .map(([mac, label]) => ({ mac, label: label.trim(), unifi: (data.deviceNames?.[mac] ?? '').trim() }))
      .filter((d) => d.label && d.unifi && d.label !== d.unifi)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [data, o.deviceLabels]);
  const hasLabels = Object.keys(o.deviceLabels ?? {}).length > 0;
  const load = async () => {
    try {
      const d = await fetchTraffic(win, chosenMacs);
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
  }, [win, chosenMacs.join(',')]);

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
    // your rename, else UniFi's name (from this window's traffic, else from its client list), else the MAC
    const devLabel = (mac: string, fallback: string) =>
      o.deviceLabels?.[mac]?.trim() || (fallback !== mac ? fallback : data.deviceNames?.[mac]) || fallback;

    const infraMacs = new Set(o.infraDevices ?? []);
    const mediaMacs = new Set((o.mediaDevices ?? []).filter((m) => !infraMacs.has(m)));
    const inSecond = (mac: string) => infraMacs.has(mac) || mediaMacs.has(mac);
    const row = (mac: string, kind: RowKind) => {
      const c = byMac.get(mac);
      const name = devLabel(mac, c?.name ?? mac);
      const picked = o.deviceTypes?.[mac];
      const type: DeviceType = isDeviceType(picked)
        ? picked
        : guessDeviceType(
            [o.deviceLabels?.[mac], c?.name, data.deviceNames?.[mac]],
            data.seen?.[mac],
            kind === 'infra' ? 'server' : kind === 'media' ? 'tv' : 'other',
          );
      return {
        mac,
        type,
        name,
        usage: c?.usage ?? [],
        kind,
        /** view only: servers and network gear */
        infra: kind === 'infra',
        /** second section (servers + media): own heat / bar scale, no 🏆 */
        lower: kind !== 'family',
      };
    };
    const familyRows =
      o.devices && o.devices.length > 0
        ? o.devices.filter((mac) => !inSecond(mac)).map((mac) => row(mac, 'family'))
        : data.clients
            .filter((c) => !inSecond(c.mac))
            .slice(0, Math.max(1, o.deviceCount ?? 8))
            .map((c) => row(c.mac, 'family'));
    const infraRows = (o.infraDevices ?? []).map((mac) => row(mac, 'infra'));
    const mediaRows = [...mediaMacs].map((mac) => row(mac, 'media'));
    const rows = [...familyRows, ...infraRows, ...mediaRows];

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
    if (appFit) cols = cols.slice(0, appFit);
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
    // what the columns leave out, so a row always adds up
    const other = rows.map((r) => {
      const shown = new Set(cols);
      return r.usage.reduce((s, [id, d, u]) => (shown.has(id) ? s : s + d + u), 0);
    });
    // heat is scaled per section, so busy servers don't wash out the family rows
    let max = 0;
    let lowerMax = 0;
    cells.forEach((cellRow, i) => {
      for (const [d, u] of cellRow) {
        if (rows[i].lower) lowerMax = Math.max(lowerMax, d + u);
        else max = Math.max(max, d + u);
      }
    });
    const hasInfra = infraRows.length > 0;
    const hasMedia = mediaRows.length > 0;
    const lowerTitle = hasInfra && hasMedia ? 'Network, servers & media' : hasInfra ? 'Network & servers' : 'Media';

    const blocked = new Map<string, boolean>();
    for (const b of data.blocks) blocked.set(`${b.mac}|${b.appId}`, b.enabled);
    const devBlocked = new Set((data.deviceBlocks ?? []).filter((b) => b.enabled).map((b) => b.mac));

    return { rows, colInfo, cells, other, max, lowerMax, lowerTitle, hasInfra, blocked, devBlocked };
  }, [
    data,
    allNames,
    o.devices,
    o.deviceCount,
    o.infraDevices,
    o.mediaDevices,
    o.apps,
    o.appCount,
    o.deviceLabels,
    o.deviceTypes,
    o.appLabels,
    o.hideUnidentified,
    appFit,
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
          message: `${cell.app} ${r.blocked ? 'blocked' : 'unblocked'} for ${cell.device}.${reconnectNote(r.reconnect)}`,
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
        message: (r.blocked ? `All internet blocked for ${dev.name}.` : `Internet unblocked for ${dev.name}.`) + reconnectNote(r.reconnect),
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

  const windowLabel = WINDOWS.find((w) => w.seconds === win)?.label ?? '';
  const daySource = win === DAY ? data : dayData;
  const flowData = flow ? (flow.day ? daySource : data) : null;
  const flowApps = useMemo<FlowApp[]>(() => {
    if (!flow || !flowData) return [];
    const byId = new Map(flowData.apps.map((a) => [a.id, a]));
    return (flowData.clients.find((c) => c.mac === flow.mac)?.usage ?? []).map(([id, down, up]) => {
      const a = byId.get(id) ?? { id, cat: Math.floor(id / 65536), app: id % 65536, name: null };
      const name = a.name ?? allNames?.apps[String(id)] ?? null;
      return { id, down, up, label: appLabel({ ...a, name }, o.appLabels) };
    });
  }, [flow, flowData, allNames, o.appLabels]);
  const dayDown = new Map<string, number>((daySource?.clients ?? []).map((c) => [c.mac, c.down]));
  // the trophy goes to the busiest family device; the second section gets its own bar scale
  let dayMax = 0;
  let dayTop = '';
  let dayLowerMax = 0;
  for (const r of view?.rows ?? []) {
    const v = dayDown.get(r.mac) ?? 0;
    if (r.lower) dayLowerMax = Math.max(dayLowerMax, v);
    else if (v > dayMax) {
      dayMax = v;
      dayTop = r.mac;
    }
  }

  const cardScale = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;
  const title = o.title?.trim() || 'Network traffic';
  const span = 1 + (seenMode ? 1 : 0) + (showLive ? 1 : 0) + (showDay ? 1 : 0) + (showOther ? 1 : 0) + (view?.colInfo.length ?? 0);

  return (
    <div class={styles.card} style={cardScale} ref={cardRef} data-tile={tile ?? undefined}>
      <div class={styles.head}>
        <h2 class={`${styles.title} card-title`}>
          <Ico d={mdiShieldOutline} class={styles.titleIcon} />
          <span class={styles.titleText}>{title}</span>
        </h2>
        {data?.pinRequired && data.canBlock && until > 0 && (
          <button class={styles.unlocked} onClick={() => void lock().then(() => setTick((t) => t + 1))}>
            <Ico d={mdiLockOpenVariantOutline} /> {Math.max(0, Math.ceil((until - Date.now()) / 1000))} s · Lock
          </button>
        )}
        {hasLabels && !editing && data && (
          <button
            class={styles.syncBtn}
            onClick={() => setSyncOpen(true)}
            title="Compare the names you gave devices here with their names in UniFi"
          >
            <Ico d={mdiSync} /> Names
            {nameDiffs.length > 0 && <span class={styles.syncBadge}>{nameDiffs.length}</span>}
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
                {seenMode && (
                  <th class={styles.liveHead} title="When UniFi last saw this device (MAC) on the network">
                    Seen
                  </th>
                )}
                {showLive && <th class={styles.liveHead}>Now ↓</th>}
                {showDay && (
                  <th class={styles.liveHead} title="Total downloaded in the last 24 hours, all apps">
                    24 h ↓
                  </th>
                )}
                {showOther && (
                  <th class={styles.appHead} title="Everything that has no column of its own">
                    Other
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
                {r.lower && (ri === 0 || !view.rows[ri - 1].lower) && (
                  <>
                    {ri > 0 && (
                      <tr class={styles.gapRow} aria-hidden="true">
                        <td colSpan={span} />
                      </tr>
                    )}
                    <tr class={styles.sectionRow}>
                      <th colSpan={span}>
                        <div class={styles.sectionLabel}>
                          <Ico d={deviceTypeInfo(view.hasInfra ? 'server' : 'tv').icon} />
                          {view.lowerTitle}
                          {view.hasInfra && <span class={styles.sectionNote}>servers are view only</span>}
                        </div>
                      </th>
                    </tr>
                  </>
                )}
                <tr
                  class={[
                    r.lower ? styles.rowLower : '',
                    r.infra ? styles.rowInfra : '',
                    !r.infra && view.devBlocked.has(r.mac) ? styles.rowBlocked : '',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined}
                >
                  <th class={styles.devHead} title={r.mac}>
                    <button
                      class={styles.devBtn}
                      disabled={editing}
                      onClick={() => setOpenDev({ mac: r.mac, name: r.name, infra: r.infra })}
                      aria-label={`${r.name}${view.devBlocked.has(r.mac) ? ', internet blocked' : ''}: device options`}
                    >
                      {!r.infra && view.devBlocked.has(r.mac) ? (
                        <Ico d={mdiCancel} class={styles.icon} />
                      ) : (
                        <span title={deviceTypeInfo(r.type).label}>
                          <Ico d={deviceTypeInfo(r.type).icon} class={`${styles.icon} ${styles.kindIcon}`} />
                        </span>
                      )}
                      {r.name}
                    </button>
                  </th>
                  {seenMode && (
                    <td
                      class={`${styles.seen}${data?.seen?.[r.mac]?.online ? ` ${styles.seenOnline}` : ''}${
                        isStale(data?.seen?.[r.mac]) ? ` ${styles.seenStale}` : ''
                      }`}
                      title={seenTitle(data?.seen?.[r.mac])}
                    >
                      {fmtSeen(data?.seen?.[r.mac])}
                    </td>
                  )}
                  {showLive && (
                    <td class={styles.live}>{live[r.mac] ? fmtRate(live[r.mac].down) : '–'}</td>
                  )}
                  {showDay && (
                    <td
                      class={`${styles.day}${r.mac === dayTop ? ` ${styles.dayTop}` : ''}`}
                      style={
                        {
                          '--pct': (() => {
                            const m = r.lower ? dayLowerMax : dayMax;
                            return m > 0 ? `${Math.round(((dayDown.get(r.mac) ?? 0) / m) * 100)}%` : '0%';
                          })(),
                        } as Record<string, string>
                      }
                      title={r.mac === dayTop ? 'Most data downloaded in the last 24 h' : undefined}
                    >
                      <button
                        class={styles.dayBtn}
                        disabled={editing || !dayDown.get(r.mac)}
                        onClick={() => setFlow({ mac: r.mac, name: r.name, infra: r.infra, day: true })}
                        aria-label={`${r.name}: ${fmtBytes(dayDown.get(r.mac) ?? 0)} in 24 hours. Show what it was`}
                      >
                        {r.mac === dayTop && <Ico d={mdiTrophyOutline} class={styles.trophy} />}
                        {daySource ? (dayDown.get(r.mac) ? fmtBytes(dayDown.get(r.mac) as number) : '0') : '…'}
                      </button>
                    </td>
                  )}
                  {showOther && (
                    <td class={`${styles.cell}${view.other[ri] > 0 ? '' : ` ${styles.zero}`}`}>
                      <button
                        class={styles.cellBtn}
                        disabled={editing || view.other[ri] === 0}
                        onClick={() => setFlow({ mac: r.mac, name: r.name, infra: r.infra, day: false })}
                        aria-label={`Other traffic on ${r.name}: ${fmtBytes(view.other[ri])}. Show what it was`}
                      >
                        {view.other[ri] > 0 ? fmtBytes(view.other[ri]) : '–'}
                      </button>
                    </td>
                  )}
                  {view.colInfo.map((c, ci) => {
                    const [down, up] = view.cells[ri][ci];
                    const total = down + up;
                    const key = `${r.mac}|${c.id}`;
                    const mine = view.blocked.get(key) === true;
                    const others: OtherRule[] = data?.otherRules[key] ?? [];
                    const otherBlock = others.find((x) => x.action === 'block');
                    const scale = r.lower ? view.lowerMax : view.max;
                    const heat = total > 0 && scale > 0 ? Math.log10(total + 1) / Math.log10(scale + 1) : 0;
                    const cls = [
                      styles.cell,
                      mine ? styles.blocked : '',
                      !mine && otherBlock ? (otherBlock.scheduled ? styles.ruleSched : styles.rule) : '',
                      total > 0 ? '' : styles.zero,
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
                          {mine && <Ico d={mdiCancel} class={styles.icon} />}
                          {total > 0 ? fmtBytes(total) : '–'}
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
          seen={data.seen?.[openDev.mac]}
          blocked={(data.deviceBlocks ?? []).some((b) => b.mac === openDev.mac && b.enabled)}
          others={data.otherDeviceRules?.[openDev.mac] ?? []}
          canBlock={data.canBlock}
          busy={busy}
          onToggle={(b) => guarded(() => toggleDevice(openDev, b))}
          onClose={() => setOpenDev(null)}
        />
      )}

      {flow && (
        <TrafficFlow
          device={flow.name}
          windowLabel={flow.day ? '24 h' : windowLabel}
          apps={flowApps}
          options={o}
          look={o.flowStyle}
          canBlock={(id) => !!data?.canBlock && !flow.infra && id !== UNIDENTIFIED_APP}
          onMove={(id, group) =>
            updateElementOptions(pageId, element.id, { appGroups: { ...(o.appGroups ?? {}), [String(id)]: group } })
          }
          onBlock={(a) => {
            setFlow(null);
            setOpen({
              mac: flow.mac,
              device: flow.name,
              appId: a.id,
              app: a.label,
              down: a.down,
              up: a.up,
              period: flow.day ? '24 h' : windowLabel,
            });
          }}
          onClose={() => setFlow(null)}
        />
      )}

      {open && data && (
        <CellDialog
          cell={open}
          windowLabel={open.period ?? windowLabel}
          blocked={data.blocks.some((b) => b.mac === open.mac && b.appId === open.appId && b.enabled)}
          others={data.otherRules[`${open.mac}|${open.appId}`] ?? []}
          canBlock={data.canBlock}
          busy={busy}
          onToggle={(b) => guarded(() => toggle(open, b))}
          onClose={() => setOpen(null)}
        />
      )}

      {syncOpen && (
        <SyncNamesDialog
          diffs={nameDiffs}
          onApply={(macs) => {
            const next = { ...(o.deviceLabels ?? {}) };
            for (const m of macs) delete next[m];
            updateElementOptions(pageId, element.id, { deviceLabels: next });
            setSyncOpen(false);
            showToast({
              message: `${macs.length} device${macs.length === 1 ? '' : 's'} now use${macs.length === 1 ? 's' : ''} the UniFi name`,
              duration: 4000,
            });
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}
    </div>
  );
}

/**
 * Names given here win over UniFi's, so a device renamed in UniFi later keeps
 * the old name on this tile. This lists those and lets you drop the local
 * name, after which the tile follows UniFi (including future renames).
 * Nothing is ticked up front: some local names are on purpose.
 */
function SyncNamesDialog({
  diffs,
  onApply,
  onClose,
}: {
  diffs: { mac: string; label: string; unifi: string }[];
  onApply: (macs: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const flip = (mac: string) =>
    setPicked((p) => (p.includes(mac) ? p.filter((m) => m !== mac) : [...p, mac]));
  const all = picked.length === diffs.length;
  return (
    <Modal onClose={onClose} maxWidth={520} labelledBy="tm-sync-title">
      <div class={styles.dialog}>
        <h2 id="tm-sync-title" class={styles.dialogTitle}>
          Sync names with UniFi
        </h2>
        {diffs.length === 0 ? (
          <p class={styles.dialogNote}>
            Every device you renamed here already has the same name in UniFi. Devices you did not rename always
            show their UniFi name.
          </p>
        ) : (
          <>
            <p class={styles.dialogNote}>
              These devices have a name on this tile that differs from their name in UniFi. Tick the ones that
              should use the UniFi name from now on (and follow later UniFi renames). Unticked ones keep their name
              here.
            </p>
            <div class={styles.syncList}>
              {diffs.map((d) => (
                <label key={d.mac} class={styles.syncRow}>
                  <input type="checkbox" checked={picked.includes(d.mac)} onChange={() => flip(d.mac)} />
                  <span class={styles.syncNames}>
                    <span class={picked.includes(d.mac) ? styles.syncOld : styles.syncKeep}>{d.label}</span>
                    <span aria-hidden="true"> → </span>
                    <strong>{d.unifi}</strong>
                    <span class={styles.mac}>{d.mac}</span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        <div class={styles.dialogButtons}>
          {diffs.length > 1 && (
            <button class={styles.btn} onClick={() => setPicked(all ? [] : diffs.map((d) => d.mac))}>
              {all ? 'Untick all' : 'Tick all'}
            </button>
          )}
          {diffs.length > 0 && (
            <button class={`${styles.btn} ${styles.btnPrimary}`} disabled={!picked.length} onClick={() => onApply(picked)}>
              Use UniFi name{picked.length === 1 ? '' : 's'}
            </button>
          )}
          <button class={styles.btn} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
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
  seen,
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
  seen?: DeviceSeen;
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
        {seen && (
          <p class={styles.dialogLine}>
            Last seen: <strong>{seen.online ? 'online now' : `${fmtStamp(seen.last)} (${fmtAgo(seen)})`}</strong>
            {seen.first > 0 && (
              <>
                {' '}
                · first seen <strong>{fmtStamp(seen.first)}</strong>
              </>
            )}
          </p>
        )}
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
            This is a server or network device. Blocking it from here could take down Plex, Home Assistant, this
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

/** not seen for over a week: probably an old private MAC */
function isStale(seen: DeviceSeen | undefined): boolean {
  return !!seen && !seen.online && seen.last > 0 && Date.now() / 1000 - seen.last > 7 * 86400;
}

function seenTitle(seen: DeviceSeen | undefined): string | undefined {
  if (!seen || !seen.last) return 'UniFi has no record of this MAC';
  if (seen.online) return 'Connected now';
  return `Last seen ${fmtStamp(seen.last)}${isStale(seen) ? ' (over a week ago: maybe an old private MAC)' : ''}`;
}
