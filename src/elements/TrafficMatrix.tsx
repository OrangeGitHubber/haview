import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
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
  fetchPlexHome,
  type PlexHome,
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
  PinNeededError,
  type NameList,
  type OtherRule,
  type DeviceSeen,
  type TrafficData,
} from './trafficApi';
import { TrafficFlow, type FlowStyle } from './TrafficFlow';
import { PinPad } from '../components/PinPad';
import { HistoryDialog, LastChange } from '../components/HistoryView';
import { isLocked } from '../lib/pin';
import type { FlowApp, TrafficGroup } from './trafficGroups';
import styles from './trafficMatrix.module.css';
import el from './elements.module.css';
import { useTile } from '../grid/tileContext';
import { useElementSize } from '../lib/useElementSize';
import { deviceTypeInfo, guessDeviceType, isDeviceType, type DeviceType } from './deviceTypes';
import { placedMacs, sectionsOf, type DeviceSection } from './trafficSections';
import { DevicePicture } from './DevicePicture';
import { shortWindow, untilText, windowActive, windowEnded, windowText } from './ruleWindow';

/** a hand-made UniFi rule in a line of a dialog: when it runs, and whether now */
function ruleWhen(r: OtherRule): string {
  if (!r.when) return '';
  if (windowEnded(r.when)) return ` · ${windowText(r.when)} (schedule ended)`;
  return ` · ${windowText(r.when)}${windowActive(r.when) ? ' · on now' : ''}`;
}

/** the tag on an app row: "blocks 10:30 PM–8 AM", or "blocked until 8 AM" while it runs */
function ruleTag(r: OtherRule): { text: string; now: boolean } {
  const verb = r.action === 'allow' ? ['allows', 'allowed'] : ['blocks', 'blocked'];
  if (!r.when) return { text: r.scheduled ? 'rule (timed)' : 'UniFi rule', now: false };
  if (windowEnded(r.when)) return { text: 'rule (ended)', now: false };
  if (windowActive(r.when)) return { text: `${verb[1]} ${untilText(r.when)}`, now: true };
  return { text: `${verb[0]} ${shortWindow(r.when)}`, now: false };
}

/* MDI paths, inlined: importing them from '@mdi/js' pulls the whole 2.8 MB set into this tile */
const mdiCancel =
  'M12 2C17.5 2 22 6.5 22 12S17.5 22 12 22 2 17.5 2 12 6.5 2 12 2M12 4C10.1 4 8.4 4.6 7.1 5.7L18.3 16.9C19.3 15.5 20 13.8 20 12C20 7.6 16.4 4 12 4M16.9 18.3L5.7 7.1C4.6 8.4 4 10.1 4 12C4 16.4 7.6 20 12 20C13.9 20 15.6 19.4 16.9 18.3Z';
const mdiSync =
  'M12,18A6,6 0 0,1 6,12C6,11 6.25,10.03 6.7,9.2L5.24,7.74C4.46,8.97 4,10.43 4,12A8,8 0 0,0 12,20V23L16,19L12,15M12,4V1L8,5L12,9V6A6,6 0 0,1 18,12C18,13 17.75,13.97 17.3,14.8L18.76,16.26C19.54,15.03 20,13.57 20,12A8,8 0 0,0 12,4Z';
const mdiHistory =
  'M13.5,8H12V13L16.28,15.54L17,14.33L13.5,12.25V8M13,3A9,9 0 0,0 4,12H1L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3';
const mdiShieldOutline =
  'M21,11C21,16.55 17.16,21.74 12,23C6.84,21.74 3,16.55 3,11V5L12,1L21,5V11M12,21C15.75,20 19,15.54 19,11.22V6.3L12,3.18L5,6.3V11.22C5,15.54 8.25,20 12,21Z';
const mdiChevronRight = 'M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z';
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

export interface TrafficMatrixOptions {
  /** default window in seconds (one of WINDOWS) */
  window?: number;
  /** device sections with their sub headings (see trafficSections.ts); unset = the
      old layout below */
  sections?: DeviceSection[];
  /** old layout: top section in row order; empty = the busiest `deviceCount` */
  devices?: string[];
  deviceCount?: number;
  /** old layout: servers / network gear, second section, view only */
  infraDevices?: string[];
  /** old layout: TVs / streamers, second section after the servers */
  mediaDevices?: string[];
  /** chosen compound app ids, in column order; empty = the busiest `appCount` */
  apps?: number[];
  appCount?: number;
  /** pictures from UniFi's device catalogue next to the names (default on);
      a type picked by hand below shows its symbol instead */
  pictures?: boolean;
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
  /** "Plex (home)" column: Plex streams inside the house, from Plex's own
      history (UniFi doesn't count them). Default on; hidden without Plex. */
  showPlex?: boolean;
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
/** tile width (px) below which the table turns into a device list */
const COMPACT_PX = 560;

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
  /** run a change, asking for the PIN first when the server wants one */
  const guarded = (run: () => Promise<void>) => {
    if (data?.pinRequired && isLocked()) {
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
  const [historyOpen, setHistoryOpen] = useState(false);
  /** device whose flow diagram is open; `day` = last 24 h, else the chosen window */
  const [flow, setFlow] = useState<{ mac: string; name: string; infra: boolean; day: boolean } | null>(null);
  /** Plex (home) cell whose explanation is open */
  const [plexInfo, setPlexInfo] = useState<{ mac: string; name: string } | null>(null);
  /** phone list: device whose app sheet is open */
  const [sheet, setSheet] = useState<{ mac: string; name: string; infra: boolean } | null>(null);

  // Show only the app columns that fit the card's width (tiles and free
  // layout), so the table never runs off the side; the rest count as Other. Widths are in em of the table text (device,
  // now and 24 h columns ~21em, each app ~5.8em).
  const tile = useTile();
  const { ref: cardRef, size: cardSize } = useElementSize<HTMLDivElement>();
  const cardEl = (cardRef as { current: HTMLDivElement | null }).current;
  const em = cardEl ? parseFloat(getComputedStyle(cardEl).fontSize) || 16 : 16;
  const showOther = o.showOther !== false;
  const [plex, setPlex] = useState<PlexHome | null>(null);
  const showPlex = !!plex && o.showPlex !== false;
  /** in-house Plex bytes for a row: what the player got, or all the server sent */
  const plexOf = (mac: string) => (!plex ? 0 : mac === plex.server ? plex.total : (plex.byMac[mac] ?? 0));
  /** Plex bytes streamed outside the house: by this player, or all the server sent out */
  const plexAwayOf = (mac: string) => (!plex ? 0 : mac === plex.server ? plex.away : (plex.awayByMac[mac] ?? 0));
  const approx = plex?.approx ? '≈ ' : '';
  // The em estimate is only a first guess (Seen and long names make the
  // fixed columns wider): if the table still overflows, drop one more app
  // column per render until it fits. Starts over when the tile resizes.
  const [trim, setTrim] = useState(0);
  useEffect(() => setTrim(0), [cardSize.width]);
  const appFit =
    cardSize.width > 0
      ? Math.max(1, Math.max(2, Math.floor((cardSize.width - 21 * em) / (5.8 * em)) - (showOther ? 1 : 0) - (showPlex ? 1 : 0)) - trim)
      : 0;
  const tableRef = useRef<HTMLTableElement>(null);
  // Narrow tiles (phones): the table can't fit, so devices become a list and
  // a tap opens that device's apps in a sheet.
  const compact = cardSize.width > 0 && cardSize.width < COMPACT_PX;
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
  const sections = useMemo(
    () => sectionsOf(o),
    [o.sections, o.devices, o.deviceCount, o.infraDevices, o.mediaDevices],
  );
  const chosenMacs = [...new Set([...placedMacs(sections), ...Object.keys(o.deviceLabels ?? {})])];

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

  // Plex streams in the house, for the chosen window
  useEffect(() => {
    if (o.showPlex === false) {
      setPlex(null);
      return;
    }
    let stop = false;
    const tick = () => {
      if (stop || document.visibilityState === 'hidden') return;
      fetchPlexHome(win)
        .then((p) => !stop && setPlex(p))
        .catch(() => {
          /* column just goes away */
        });
    };
    tick();
    const id = setInterval(tick, 60000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [win, o.showPlex]);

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

    const placed = new Set(placedMacs(sections));
    const busyTaken = new Set<string>();
    type Row = {
      mac: string;
      type: DeviceType;
      name: string;
      usage: [number, number, number][];
      /** index of its section */
      sec: number;
      /** sub heading id, if any */
      group?: string;
      /** view only: servers and network gear */
      infra: boolean;
      /** not the top section: own heat / bar scale, blue-grey, no 🏆 */
      lower: boolean;
    };
    const row = (mac: string, sec: number, s: DeviceSection, group?: { id: string; viewOnly?: boolean }): Row => {
      const c = byMac.get(mac);
      const name = devLabel(mac, c?.name ?? mac);
      const picked = o.deviceTypes?.[mac];
      const viewOnly = !!(s.viewOnly || group?.viewOnly);
      const type: DeviceType = isDeviceType(picked)
        ? picked
        : guessDeviceType(
            [o.deviceLabels?.[mac], c?.name, data.deviceNames?.[mac]],
            data.seen?.[mac],
            viewOnly ? 'server' : (s.icon ?? 'other'),
          );
      return { mac, type, name, usage: c?.usage ?? [], sec, group: group?.id, infra: viewOnly, lower: sec > 0 };
    };
    const rows: Row[] = [];
    sections.forEach((s, sec) => {
      const groups = s.groups ?? [];
      if (s.busiest && s.devices.length === 0 && groups.every((g) => g.devices.length === 0)) {
        for (const c of data.clients.filter((c) => !placed.has(c.mac) && !busyTaken.has(c.mac)).slice(0, s.busiest)) {
          busyTaken.add(c.mac);
          rows.push(row(c.mac, sec, s));
        }
        return;
      }
      for (const mac of s.devices) rows.push(row(mac, sec, s));
      for (const g of groups) for (const mac of g.devices) rows.push(row(mac, sec, s, g));
    });
    const familyRows = rows.filter((r) => !r.lower);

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
    const secMax = sections.map(() => 0);
    cells.forEach((cellRow, i) => {
      for (const [d, u] of cellRow) secMax[rows[i].sec] = Math.max(secMax[rows[i].sec], d + u);
    });

    const blocked = new Map<string, boolean>();
    for (const b of data.blocks) blocked.set(`${b.mac}|${b.appId}`, b.enabled);
    const devBlocked = new Set((data.deviceBlocks ?? []).filter((b) => b.enabled).map((b) => b.mac));
    /** haview app blocks that are on, per device (phone list) */
    const appBlocks = new Map<string, number>();
    for (const b of data.blocks) if (b.enabled) appBlocks.set(b.mac, (appBlocks.get(b.mac) ?? 0) + 1);

    return { rows, colInfo, cells, other, secMax, blocked, devBlocked, appBlocks };
  }, [
    data,
    allNames,
    sections,
    o.apps,
    o.appCount,
    o.deviceLabels,
    o.deviceTypes,
    o.appLabels,
    o.hideUnidentified,
    appFit,
  ]);

  useLayoutEffect(() => {
    const t = tableRef.current;
    const box = t?.parentElement;
    if (!t || !box || !appFit || appFit <= 1) return;
    if (t.scrollWidth > box.clientWidth + 1) setTrim((n) => n + 1);
  });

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
  /** name of any app id, also ones without a column */
  const appName = (id: number) => {
    const a = data?.apps.find((x) => x.id === id) ?? { id, cat: Math.floor(id / 65536), app: id % 65536, name: null };
    return appLabel({ ...a, name: a.name ?? allNames?.apps[String(id)] ?? null }, o.appLabels);
  };
  const dayDown = new Map<string, number>((daySource?.clients ?? []).map((c) => [c.mac, c.down]));
  // every section gets its own bar scale; the trophy goes to the busiest device of the top one
  const daySecMax = sections.map(() => 0);
  let dayTop = '';
  for (const r of view?.rows ?? []) {
    const v = dayDown.get(r.mac) ?? 0;
    if (v > daySecMax[r.sec]) {
      daySecMax[r.sec] = v;
      if (!r.lower) dayTop = r.mac;
    }
  }

  const cardScale = { '--card-scale': String(fontScaleOf(o.fontScale)) } as Record<string, string>;
  const title = o.title?.trim() || 'Network traffic';
  const span = 1 + (seenMode ? 1 : 0) + (showLive ? 1 : 0) + (showDay ? 1 : 0) + (showOther ? 1 : 0) + (showPlex ? 1 : 0) + (view?.colInfo.length ?? 0);

  return (
    <div class={styles.card} style={cardScale} ref={cardRef} data-tile={tile ?? undefined}>
      <div class={styles.head}>
        <h2 class={`${styles.title} card-title`}>
          <Ico d={mdiShieldOutline} class={styles.titleIcon} />
          <span class={styles.titleText}>{title}</span>
        </h2>
        {!editing && (
          <div class={styles.headBtns}>
            {hasLabels && data && (
              <button
                class={styles.syncBtn}
                onClick={() => setSyncOpen(true)}
                title="Compare the names you gave devices here with their names in UniFi"
              >
                <Ico d={mdiSync} /> Names
                {nameDiffs.length > 0 && <span class={styles.syncBadge}>{nameDiffs.length}</span>}
              </button>
            )}
            <button
              class={styles.syncBtn}
              onClick={() => setHistoryOpen(true)}
              title="Which blocks went on or off, when, and on which screen"
            >
              <Ico d={mdiHistory} /> History
            </button>
          </div>
        )}
        <div class={el.seg} role="group" aria-label="Time window">
          {WINDOWS.map((w) => (
            <button
              key={w.seconds}
              class={`${el.segBtn}${w.seconds === win ? ` ${el.segOn}` : ''}`}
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

      {view && compact && (
        <div class={styles.scroll}>
          <div class={styles.list}>
            {view.rows.map((r, ri) => {
              const prev = view.rows[ri - 1];
              const newSec = ri === 0 || prev.sec !== r.sec;
              const g = r.group ? groupOf(sections, r.sec, r.group) : undefined;
              const devOff = !r.infra && view.devBlocked.has(r.mac);
              const nBlocks = r.infra ? 0 : (view.appBlocks.get(r.mac) ?? 0);
              const seen = data?.seen?.[r.mac];
              const d = dayDown.get(r.mac) ?? 0;
              const m = daySecMax[r.sec];
              return (
                <Fragment key={r.mac}>
                  {newSec && sections[r.sec].title.trim() && (
                    <div class={`${styles.sectionLabel} ${styles.listSection}`}>
                      {sections[r.sec].icon && <Ico d={deviceTypeInfo(sections[r.sec].icon as DeviceType).icon} />}
                      {sections[r.sec].title.trim()}
                      {sections[r.sec].viewOnly && <span class={styles.sectionNote}>view only</span>}
                    </div>
                  )}
                  {r.group && (newSec || prev.group !== r.group) && (
                    <div class={`${styles.groupLabel} ${styles.listGroup}`}>
                      {g?.title.trim() || 'Group'}
                      {g?.viewOnly && !sections[r.sec].viewOnly && <span class={styles.sectionNote}>view only</span>}
                    </div>
                  )}
                  <button
                    class={[
                      styles.listRow,
                      r.lower ? styles.listLower : '',
                      r.group ? styles.listGrouped : '',
                      r.infra ? styles.listInfra : '',
                      devOff ? styles.listBlocked : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ '--pct': m > 0 ? `${Math.round((d / m) * 100)}%` : '0%' } as Record<string, string>}
                    disabled={editing}
                    onClick={() => setSheet({ mac: r.mac, name: r.name, infra: r.infra })}
                    aria-label={`${r.name}${devOff ? ', internet blocked' : ''}${nBlocks ? `, ${nBlocks} apps blocked` : ''}: ${fmtBytes(d)} in 24 hours. Show apps`}
                  >
                    <span class={styles.listIcon}>
                      {devOff ? (
                        <Ico d={mdiCancel} class={styles.listOff} />
                      ) : (
                        <DevicePicture
                          src={o.pictures !== false && !isDeviceType(o.deviceTypes?.[r.mac]) ? data?.pictures?.[r.mac] : undefined}
                          class={styles.listPic}
                          fallback={<Ico d={deviceTypeInfo(r.type).icon} class={styles.kindIcon} />}
                        />
                      )}
                    </span>
                    <span class={styles.listMain}>
                      <span class={styles.listName}>{r.name}</span>
                      <span class={styles.listSub}>
                        {seen?.online ? (
                          <span class={styles.seenOnline}>
                            {live[r.mac]?.down ? `↓ ${fmtRate(live[r.mac].down)}` : 'online'}
                          </span>
                        ) : (
                          <span class={isStale(seen) ? styles.seenStale : undefined}>{fmtAgo(seen)}</span>
                        )}
                        {showPlex && plexOf(r.mac) + plexAwayOf(r.mac) > 0 && (
                          <span class={styles.listPlex}>
                            ▶ Plex {approx}
                            {plexOf(r.mac) > 0 && `🏠 ${fmtBytes(plexOf(r.mac))}`}
                            {plexAwayOf(r.mac) > 0 && ` 🌍 ${fmtBytes(plexAwayOf(r.mac))}`}
                          </span>
                        )}
                        {devOff && <span class={styles.listWarn}>internet blocked</span>}
                        {!devOff && nBlocks > 0 && (
                          <span class={styles.listWarn}>
                            <Ico d={mdiCancel} /> {nBlocks} app{nBlocks === 1 ? '' : 's'}
                          </span>
                        )}
                      </span>
                    </span>
                    <span class={`${styles.listDay}${r.mac === dayTop ? ` ${styles.dayTop}` : ''}`}>
                      {r.mac === dayTop && <Ico d={mdiTrophyOutline} class={styles.trophy} />}
                      {daySource ? (d ? fmtBytes(d) : '0') : '…'}
                    </span>
                    <Ico d={mdiChevronRight} class={styles.listChev} />
                  </button>
                </Fragment>
              );
            })}
          </div>
          {error && <div class={styles.stale}>Not updating: {error}</div>}
        </div>
      )}

      {view && !compact && (
        <div class={styles.scroll}>
          <table class={styles.table} ref={tableRef}>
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
                {showPlex && (
                  <th
                    class={`${styles.appHead} ${styles.plexHead}`}
                    title="Plex streams from Plex's own history: 🏠 at home (UniFi doesn't see these) and 🌍 to players outside the house"
                  >
                    Plex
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
                {(ri === 0 || view.rows[ri - 1].sec !== r.sec) && (
                  <>
                    {ri > 0 && (
                      <tr class={styles.gapRow} aria-hidden="true">
                        <td colSpan={span} />
                      </tr>
                    )}
                    {sections[r.sec].title.trim() && (
                      <tr class={styles.sectionRow}>
                        <th colSpan={span}>
                          <div class={styles.sectionLabel}>
                            {sections[r.sec].icon && <Ico d={deviceTypeInfo(sections[r.sec].icon as DeviceType).icon} />}
                            {sections[r.sec].title.trim()}
                            {sections[r.sec].viewOnly && <span class={styles.sectionNote}>view only</span>}
                          </div>
                        </th>
                      </tr>
                    )}
                  </>
                )}
                {r.group && (ri === 0 || view.rows[ri - 1].group !== r.group || view.rows[ri - 1].sec !== r.sec) && (
                  <tr class={styles.groupRow}>
                    <th colSpan={span}>
                      <div class={styles.groupLabel}>
                        {groupOf(sections, r.sec, r.group)?.title.trim() || 'Group'}
                        {groupOf(sections, r.sec, r.group)?.viewOnly && !sections[r.sec].viewOnly && (
                          <span class={styles.sectionNote}>view only</span>
                        )}
                      </div>
                    </th>
                  </tr>
                )}
                <tr
                  class={[
                    r.lower ? styles.rowLower : '',
                    r.group ? styles.rowGrouped : '',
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
                          <DevicePicture
                            src={
                              o.pictures !== false && !isDeviceType(o.deviceTypes?.[r.mac])
                                ? data?.pictures?.[r.mac]
                                : undefined
                            }
                            class={`${styles.icon} ${styles.pic}`}
                            fallback={<Ico d={deviceTypeInfo(r.type).icon} class={`${styles.icon} ${styles.kindIcon}`} />}
                          />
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
                            const m = daySecMax[r.sec];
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
                  {showPlex &&
                    (() => {
                      const home = plexOf(r.mac);
                      const away = plexAwayOf(r.mac);
                      const b = home + away;
                      return (
                        <td
                          class={`${styles.cell} ${styles.plexCell}${b > 0 ? '' : ` ${styles.zero}`}`}
                          style={{ '--heat': b > 0 && plex ? (Math.log10(b + 1) / Math.log10(plex.total + plex.away + 1)).toFixed(3) : '0' } as Record<string, string>}
                          title={plex?.pending ? `Collecting from Plex: ready in about ${plex.pending} min` : undefined}
                        >
                          <button
                            class={`${styles.cellBtn} ${styles.plexBtn}`}
                            disabled={editing || b === 0}
                            onClick={() => setPlexInfo({ mac: r.mac, name: r.name })}
                            aria-label={`Plex, ${r.name}: ${fmtBytes(home)} at home, ${fmtBytes(away)} away`}
                          >
                            {plex?.pending ? '…' : b === 0 ? '–' : (
                              <>
                                {home > 0 && <span>{approx}🏠 {fmtBytes(home)}</span>}
                                {away > 0 && <span class={styles.plexAway}>🌍 {fmtBytes(away)}</span>}
                              </>
                            )}
                          </button>
                        </td>
                      );
                    })()}
                  {view.colInfo.map((c, ci) => {
                    const [down, up] = view.cells[ri][ci];
                    const total = down + up;
                    const key = `${r.mac}|${c.id}`;
                    const mine = view.blocked.get(key) === true;
                    const others: OtherRule[] = data?.otherRules[key] ?? [];
                    const otherBlock = others.find((x) => x.action === 'block');
                    const scale = view.secMax[r.sec];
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
                        title={!mine && otherBlock ? `UniFi rule “${otherBlock.name}” blocks this${ruleWhen(otherBlock)}` : undefined}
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
          why="Changing blocks"
          note="Changing blocks needs the PIN. It stays unlocked for 5 minutes after the last change."
          onCancel={() => setPinFor(null)}
          onUnlocked={() => {
            const run = pinFor;
            setPinFor(null);
            void run().catch((e) => showToast({ message: (e as Error).message, duration: 8000 }));
          }}
        />
      )}

      {plexInfo && plex && (
        <PlexInfoDialog
          name={plexInfo.name}
          isServer={plexInfo.mac === plex.server}
          bytes={plexOf(plexInfo.mac)}
          away={plexAwayOf(plexInfo.mac)}
          plex={plex}
          windowLabel={windowLabel}
          onClose={() => setPlexInfo(null)}
        />
      )}

      {sheet && data && (
        <DeviceSheet
          name={sheet.name}
          mac={sheet.mac}
          infra={sheet.infra}
          data={data}
          windowLabel={windowLabel}
          live={live[sheet.mac]}
          day={dayDown.get(sheet.mac)}
          appName={appName}
          plexBytes={showPlex ? plexOf(sheet.mac) : 0}
          plexAway={showPlex ? plexAwayOf(sheet.mac) : 0}
          plexServer={sheet.mac === plex?.server}
          busy={busy}
          onApp={(a) =>
            setOpen({ mac: sheet.mac, device: sheet.name, appId: a.id, app: a.label, down: a.down, up: a.up })
          }
          onFlow={(day) => setFlow({ mac: sheet.mac, name: sheet.name, infra: sheet.infra, day })}
          onDeviceToggle={(b) => guarded(() => toggleDevice(sheet, b))}
          onClose={() => setSheet(null)}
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

      {historyOpen && (
        <HistoryDialog title="Change history" onClose={() => setHistoryOpen(false)} />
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
        <div class={styles.dialogHead}>
          <h2 id="tm-sync-title" class={styles.dialogTitle}>
            Sync names with UniFi
          </h2>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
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
        <div class={styles.dialogHead}>
          <h2 id="tm-dialog-title" class={styles.dialogTitle}>
            {cell.app} · {cell.device}
          </h2>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p class={styles.dialogLine}>
          Last {windowLabel}: <strong>{fmtBytes(cell.down)}</strong> down, <strong>{fmtBytes(cell.up)}</strong> up
        </p>
        <p class={styles.dialogLine}>
          haview block: <strong>{blocked ? 'on ⛔' : 'off'}</strong>
        </p>
        <LastChange mac={cell.mac} app={cell.appId} title={`${cell.app} · ${cell.device}`} />
        {others.length > 0 && (
          <div class={styles.rules}>
            Other UniFi rules for this:
            <ul>
              {others.map((r) => (
                <li key={r.name}>
                  {r.action === 'block' ? '🛡️ blocks' : '✅ allows'}: {r.name}
                  {ruleWhen(r)}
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
        <div class={styles.dialogHead}>
          <h2 id="tm-dev-title" class={styles.dialogTitle}>
            {name}
          </h2>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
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
        <LastChange mac={mac} app="all" title={`All internet · ${name}`} />
        {others.length > 0 && (
          <div class={styles.rules}>
            Other UniFi rules that block this device:
            <ul>
              {others.map((r) => (
                <li key={r.name}>
                  🛡️ {r.name}
                  {ruleWhen(r)}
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
        </div>
      </div>
    </Modal>
  );
}

/** what a Plex (home) cell means; Plex streams can't be blocked from here */
function PlexInfoDialog({
  name,
  isServer,
  bytes,
  away,
  plex,
  windowLabel,
  onClose,
}: {
  name: string;
  isServer: boolean;
  bytes: number;
  away: number;
  plex: PlexHome;
  windowLabel: string;
  onClose: () => void;
}) {
  return (
    <Modal onClose={onClose} maxWidth={460} labelledBy="tm-plex-title">
      <div class={styles.dialog}>
        <div class={styles.dialogHead}>
          <h2 id="tm-plex-title" class={styles.dialogTitle}>
            Plex · {name}
          </h2>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p class={styles.dialogLine}>
          🏠 Last {windowLabel}: <strong>{fmtBytes(bytes)}</strong> {isServer ? 'sent to players at home' : 'streamed at home'}
        </p>
        <p class={styles.dialogLine}>
          🌍 <strong>{fmtBytes(away)}</strong> {isServer ? 'sent to players outside the house' : 'streamed while away'}
        </p>
        {plex.approx && (
          <p class={styles.dialogNote}>Plex keeps this in whole hours, so it can include up to an hour before the window.</p>
        )}
        {isServer && plex.awayList.length > 0 && (
          <div class={styles.rules}>
            Streamed outside the house:
            <ul>
              {plex.awayList.map((a) => (
                <li key={`${a.player}|${a.account}`}>
                  {a.player}
                  {a.account ? ` · ${a.account}` : ''}: {fmtBytes(a.bytes)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {isServer && plex.unmatched.length > 0 && (
          <div class={styles.rules}>
            Players not tied to a device yet (they get a row once they play while haview is open):
            <ul>
              {plex.unmatched.map((u) => (
                <li key={u.name}>
                  {u.name}: {fmtBytes(u.bytes)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p class={styles.dialogNote}>
          From Plex's own history. UniFi only counts internet traffic, so streams inside the house are not in the
          other columns or the 24 h total; streams outside the house are counted by UniFi as the server's upload.
          They can't be blocked here.
        </p>
      </div>
    </Modal>
  );
}

/**
 * Phone view of one device: its status, every app it used in the window
 * (blocked ones first) and the whole-device block. Tapping an app opens the
 * same block dialog as a table cell, on top of this sheet.
 */
function DeviceSheet({
  name,
  mac,
  infra,
  data,
  windowLabel,
  live,
  day,
  appName,
  plexBytes,
  plexAway,
  plexServer,
  busy,
  onApp,
  onFlow,
  onDeviceToggle,
  onClose,
}: {
  name: string;
  mac: string;
  infra: boolean;
  data: TrafficData;
  windowLabel: string;
  live?: { down: number; up: number };
  day?: number;
  appName: (id: number) => string;
  /** in-house Plex bytes in the window (0 = none / no Plex) */
  plexBytes: number;
  plexAway: number;
  plexServer: boolean;
  busy: boolean;
  onApp: (a: { id: number; label: string; down: number; up: number }) => void;
  onFlow: (day: boolean) => void;
  onDeviceToggle: (block: boolean) => void;
  onClose: () => void;
}) {
  const [all, setAll] = useState(false);
  const seen = data.seen?.[mac];
  const devBlocked = (data.deviceBlocks ?? []).some((b) => b.mac === mac && b.enabled);
  const usage = data.clients.find((c) => c.mac === mac)?.usage ?? [];
  const byId = new Map(usage.map(([id, d, u]) => [id, [d, u] as [number, number]]));
  const blockedIds = new Set(data.blocks.filter((b) => b.mac === mac && b.enabled).map((b) => b.appId));
  for (const id of blockedIds) if (!byId.has(id)) byId.set(id, [0, 0]);
  const apps = [...byId.entries()]
    .map(([id, [down, up]]) => {
      const others = data.otherRules[`${mac}|${id}`] ?? [];
      return {
        id,
        down,
        up,
        total: down + up,
        label: appName(id),
        mine: blockedIds.has(id),
        rule: others.find((x) => x.action === 'block'),
      };
    })
    .sort((a, b) => Number(b.mine) - Number(a.mine) || b.total - a.total);
  const max = Math.max(1, ...apps.map((a) => a.total));
  const LIMIT = 12;
  const shown = all ? apps : apps.slice(0, Math.max(LIMIT, apps.filter((a) => a.mine).length));
  const others = data.otherDeviceRules?.[mac] ?? [];

  return (
    <Modal onClose={onClose} maxWidth={520} labelledBy="tm-sheet-title">
      <div class={styles.dialog}>
        <div class={styles.dialogHead}>
          <h2 id="tm-sheet-title" class={styles.dialogTitle}>
            {name}
          </h2>
          <button class="hv-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div class={styles.sheetStats}>
          <div>
            <span class={styles.sheetStatLabel}>Now</span>
            <strong>{live?.down ? fmtRate(live.down) : seen?.online ? 'idle' : 'offline'}</strong>
          </div>
          <button class={styles.sheetStatBtn} disabled={!day} onClick={() => onFlow(true)}>
            <span class={styles.sheetStatLabel}>24 h ↓</span>
            <strong>{day !== undefined ? fmtBytes(day) : '…'}</strong>
          </button>
          <div>
            <span class={styles.sheetStatLabel}>Seen</span>
            <strong class={seen?.online ? styles.seenOnline : isStale(seen) ? styles.seenStale : undefined}>
              {seen?.online ? 'now' : fmtAgo(seen)}
            </strong>
          </div>
        </div>

        {plexBytes + plexAway > 0 && (
          <>
            <div class={styles.sheetHead}>
              <span>Plex · last {windowLabel}</span>
            </div>
            <div class={styles.sheetApps}>
              {plexBytes > 0 && (
                <div class={`${styles.appRow} ${styles.plexRow}`}>
                  <span class={styles.appName}>🏠 {plexServer ? 'Sent to players at home' : 'Streamed at home'}</span>
                  <span class={styles.appBytes}>{fmtBytes(plexBytes)}</span>
                </div>
              )}
              {plexAway > 0 && (
                <div class={`${styles.appRow} ${styles.plexRow}`}>
                  <span class={styles.appName}>🌍 {plexServer ? 'Sent outside the house' : 'Streamed while away'}</span>
                  <span class={styles.appBytes}>{fmtBytes(plexAway)}</span>
                </div>
              )}
            </div>
          </>
        )}
        <div class={styles.sheetHead}>
          <span>Apps · last {windowLabel}</span>
          {apps.some((a) => a.total > 0) && (
            <button class={styles.linkBtn} onClick={() => onFlow(false)}>
              Flow diagram
            </button>
          )}
        </div>
        {apps.length === 0 ? (
          <p class={styles.dialogNote}>No traffic in the last {windowLabel}.</p>
        ) : (
          <div class={styles.sheetApps}>
            {shown.map((a) => (
              <button
                key={a.id}
                class={[
                  styles.appRow,
                  a.mine ? styles.appBlocked : '',
                  !a.mine && a.rule ? (a.rule.scheduled ? styles.appRuleSched : styles.appRule) : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ '--pct': `${Math.round((a.total / max) * 100)}%` } as Record<string, string>}
                disabled={infra || a.id === UNIDENTIFIED_APP}
                onClick={() => onApp(a)}
                aria-label={`${a.label}: ${fmtBytes(a.total)}${a.mine ? ', blocked' : ''}`}
              >
                <span class={styles.appName}>
                  {a.mine && <Ico d={mdiCancel} class={styles.icon} />}
                  {a.label}
                </span>
                {a.mine ? (
                  <span class={styles.appTag}>blocked</span>
                ) : a.rule ? (
                  (() => {
                    const t = ruleTag(a.rule);
                    return (
                      <span
                        class={t.now ? styles.appTagRule : styles.appTagSoft}
                        title={`${a.rule.name}${ruleWhen(a.rule)}`}
                      >
                        {t.text}
                      </span>
                    );
                  })()
                ) : null}
                <span class={styles.appBytes}>{a.total > 0 ? fmtBytes(a.total) : '–'}</span>
              </button>
            ))}
            {!all && apps.length > shown.length && (
              <button class={styles.linkBtn} onClick={() => setAll(true)}>
                Show all {apps.length} apps
              </button>
            )}
          </div>
        )}

        {others.length > 0 && (
          <div class={styles.rules}>
            Other UniFi rules that block this device:
            <ul>
              {others.map((r) => (
                <li key={r.name}>
                  🛡️ {r.name}
                  {ruleWhen(r)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {infra ? (
          <p class={styles.dialogNote}>Server or network device: view only.</p>
        ) : (
          <>
            {!data.canBlock && <p class={styles.dialogNote}>Your login can view traffic but not block it.</p>}
            {data.canBlock && (
              <div class={styles.dialogButtons}>
                {devBlocked ? (
                  <button class={styles.btn} disabled={busy} onClick={() => onDeviceToggle(false)}>
                    Unblock internet
                  </button>
                ) : (
                  <button class={`${styles.btn} ${styles.btnDanger}`} disabled={busy} onClick={() => onDeviceToggle(true)}>
                    Block all internet
                  </button>
                )}
              </div>
            )}
          </>
        )}
        <p class={styles.sheetMac}>{mac}</p>
      </div>
    </Modal>
  );
}

function groupOf(sections: DeviceSection[], sec: number, id: string) {
  return sections[sec]?.groups?.find((g) => g.id === id);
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
