import { at } from '../lib/base';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { DevicePopup } from '../elements/DevicePopup';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { fmtTime } from '../lib/datetime';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { haName, nicknameOf } from '../lib/names';
import type { HassEntity } from '../lib/types';
import { callSvc } from '../lib/ha/service';
import { devices, entityEntries, ensureRegistries } from '../lib/ha/registries';
import hs from './pageHeader.module.css';
import s from './plexPopup.module.css';

/** one stream, as the server's /plex/sessions shapes it (server/plex.mjs) */
interface PlexSession {
  key: string;
  type: 'movie' | 'episode' | 'track' | string;
  user: string;
  player: string;
  product: string;
  /** the library item: HA's Plex media_player has it as media_content_id */
  item?: string;
  /** e.g. "Chrome" / "Windows" for Plex Web */
  platform?: string;
  device?: string;
  /** UniFi's name for the player while it is at home, else remembered */
  deviceName?: string;
  deviceNameFrom?: 'network' | 'remembered' | '';
  /** the player's MAC while it is at home (from UniFi) */
  mac?: string;
  state: 'playing' | 'paused' | 'buffering' | string;
  local: boolean;
  viewOffset: number;
  duration: number;
  rating: string;
  summary: string;
  year: number | null;
  resolution: string;
  decision: string;
  library: string;
  title: string;
  episodeTitle?: string;
  season?: number | null;
  episode?: number | null;
  artist?: string;
  album?: string;
  poster: string | null;
  backdrop: string | null;
}

const POLL_MS = 5000;

/** m:ss or h:mm:ss */
function clock(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function subtitleOf(x: PlexSession): string {
  if (x.type === 'episode') {
    const se = x.season != null && x.episode != null ? `S${x.season} · E${x.episode}` : '';
    const ep = x.episodeTitle && !/^episode \d+$/i.test(x.episodeTitle) ? x.episodeTitle : '';
    return [se, ep].filter(Boolean).join(' — ');
  }
  if (x.type === 'track') return [x.artist, x.album].filter(Boolean).join(' — ');
  return x.library;
}

/** the sessions, polled every few seconds while the popup is open;
    null = still loading, false = Plex not reachable / not set up */
function usePlexSessions(): {
  list: PlexSession[] | null | false;
  got: number;
  /** poll again soon (after a control was used) */
  refresh: () => void;
} {
  const [list, setList] = useState<PlexSession[] | null | false>(null);
  const [got, setGot] = useState(0);
  const [nudge, setNudge] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(at('/plex/sessions'));
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as { sessions?: PlexSession[] };
        if (!alive) return;
        setList(Array.isArray(d.sessions) ? d.sessions : []);
        setGot(Date.now());
      } catch {
        if (alive) setList((prev) => (prev ? prev : false));
      }
    };
    // after a control: give the player a moment to tell Plex, then ask
    const first = setTimeout(load, nudge ? 1500 : 0);
    const t = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [nudge]);
  return { list, got, refresh: () => setNudge((n) => n + 1) };
}

/**
 * A smooth playback clock for one stream. Plex only learns a player's
 * position every ~10 s, so the reported viewOffset sits still and then jumps;
 * re-anchoring on every poll made the time run, snap back and run again.
 * Keep our own anchor and only re-sync when Plex is clearly ahead of it, the
 * stream was sought back, it changed, or it paused/resumed.
 */
function useSmoothOffset(cur: PlexSession | undefined, now: number): number {
  const anchor = useRef<{
    key: string;
    state: string;
    offset: number;
    at: number;
    /** ms Plex is ahead of us, absorbed by running a little fast */
    lag: number;
    lagAt: number;
  } | null>(null);
  if (!cur) return 0;
  const a = anchor.current;
  const shown = (x: NonNullable<typeof a>, t: number) =>
    x.offset + (x.state === 'playing' ? t - x.at + Math.min(x.lag, (t - x.lagAt) * CATCH_UP) : 0);
  if (!a || a.key !== cur.key || a.state !== cur.state) {
    anchor.current = {
      key: cur.key,
      state: cur.state,
      offset: cur.viewOffset,
      at: now,
      lag: 0,
      lagAt: now,
    };
  } else {
    const predicted = shown(a, now);
    if (cur.viewOffset < predicted - 15000 || cur.viewOffset > predicted + 30000) {
      // sought, or far off: jump
      anchor.current = {
        ...a,
        offset: cur.viewOffset,
        at: now,
        lag: 0,
        lagAt: now,
      };
    } else if (cur.viewOffset > predicted + 1500) {
      // Plex is a little ahead (its first report was stale): glide up to it
      anchor.current = {
        ...a,
        offset: predicted,
        at: now,
        lag: cur.viewOffset - predicted,
        lagAt: now,
      };
    }
  }
  const off = shown(anchor.current!, now);
  return Math.max(0, Math.min(off, cur.duration || Infinity));
}

/**
 * The stream behind the pill that was tapped. HA's Plex sensor names a stream
 * "<user> - <app>" ("OrangePlexy - Plex for iOS"), while Plex's own session
 * list has the device ("iPhone") and the app separately, so match the user,
 * then the app or device, then the title HA showed. Never another user's or
 * another title's stream: one person can watch two things at once.
 */
function matchSession(
  list: PlexSession[],
  user: string,
  player: string,
  title: string,
): PlexSession | undefined {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const pill = norm(title);
  const sameTitle = (x: PlexSession) => {
    const t = norm(x.title);
    return !!t && pill.startsWith(t);
  };
  const samePlayer = (x: PlexSession) => !!player && (x.player === player || x.product === player);
  const mine = list.filter((x) => x.user === user);
  const pick = (xs: PlexSession[]) => (xs.length === 1 ? xs[0] : undefined);
  return (
    pick(mine.filter((x) => samePlayer(x) && sameTitle(x))) ??
    pick(mine.filter(samePlayer)) ??
    pick(mine.filter(sameTitle)) ??
    (mine.find((x) => samePlayer(x) && sameTitle(x)) || pick(mine))
  );
}

/** web players name themselves after the browser ("Chrome"); "Chrome on
    Windows" says a little more */
function plexOwnName(x: PlexSession): string {
  if (/plex web/i.test(x.product) && x.platform)
    return x.device && x.device !== x.platform ? `${x.platform} on ${x.device}` : x.platform;
  return x.player || x.product || 'a player';
}

/**
 * Which device is playing, best name first:
 *  1. a haview nickname on HA's Plex media_player for this stream
 *  2. the device's name in UniFi, while it is on the home network (Plex only
 *     knows the name a device gave itself: "Chrome", "iPhone", or a Fire TV's
 *     old name long after a rename)
 *  3. the UniFi name the server remembered from the last time this player
 *     was at home (Plex keeps one ID per browser or app install)
 *  4. HA's name for the Plex player, if someone renamed it from HA's default
 *  5. Plex's own name ("Chrome on Windows")
 */
function playerName(x: PlexSession, players: HassEntity[]): string {
  const ha = x.item
    ? players.find(
        (e) =>
          e.attributes.player_source === 'session' &&
          e.attributes.username === x.user &&
          String(e.attributes.media_content_id) === x.item,
      )
    : undefined;
  const nick = ha ? nicknameOf(ha.entity_id) : undefined;
  if (nick) return nick;
  if (x.deviceName) return x.deviceName;
  // HA's default is "Plex (<app> - <device>)": nothing new; a rename is
  if (ha) {
    const n = haName(ha, ha.entity_id)
      .replace(/\s*\(plex\)\s*$/i, '')
      .trim();
    if (n && !/^plex \(/i.test(n)) return n;
  }
  return plexOwnName(x);
}

/**
 * How HA can control a device: a Fire TV over ADB (androidtv: one Android
 * key code per command) or an Android TV such as the NVIDIA Shield over
 * Android TV Remote (androidtv_remote: key names sent to its remote entity).
 * Phones, browsers and anything away from home have neither.
 */
export interface Ctl {
  kind: 'adb' | 'atvr';
  /** the media_player, for play / pause */
  player: string;
  /** androidtv_remote: the remote entity the keys go to */
  remote?: string;
}

export function controllerForDevice(deviceId: string | null | undefined): Ctl | null {
  if (!deviceId) return null;
  const mine = entityEntries.value.filter((x) => x.device_id === deviceId && !x.disabled_by);
  const of = (platform: string, domain: string) =>
    mine.find((x) => x.platform === platform && x.entity_id.startsWith(domain + '.'))?.entity_id;
  const adb = of('androidtv', 'media_player');
  if (adb) return { kind: 'adb', player: adb };
  const atv = of('androidtv_remote', 'media_player');
  const remote = of('androidtv_remote', 'remote');
  if (atv && remote) return { kind: 'atvr', player: atv, remote };
  return null;
}

function deviceIdForMac(mac: string | undefined): string | null {
  if (!mac) return null;
  const m = mac.toLowerCase();
  return (
    devices.value.find((d) =>
      (d.connections ?? []).some(([kind, v]) => kind === 'mac' && v.toLowerCase() === m),
    )?.id ?? null
  );
}

/** the device behind an entity (e.g. a TV's "now playing" sensor): its id and MACs */
export function deviceOfEntity(entityId: string | undefined): { id: string; macs: string[] } | null {
  if (!entityId) return null;
  const e = entityEntries.value.find((x) => x.entity_id === entityId);
  const d = e?.device_id ? devices.value.find((x) => x.id === e.device_id) : undefined;
  if (!d) return null;
  const macs = (d.connections ?? [])
    .filter(([kind]) => kind === 'mac')
    .map(([, v]) => v.toLowerCase());
  return { id: d.id, macs };
}

/**
 * The stream on a TV whose own "now playing" pill was tapped: the Plex
 * session from that device's MAC, else the one whose title is in the pill
 * ("Plex - <episode> (The Graham Norton Show)").
 */
function matchDevice(list: PlexSession[], macs: string[], text: string): PlexSession | undefined {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const pill = norm(text);
  const named = (x: PlexSession) => !!norm(x.title) && pill.includes(norm(x.title));
  const onIt = list.filter((x) => x.mac && macs.includes(x.mac.toLowerCase()));
  if (onIt.length === 1) return onIt[0];
  if (onIt.length > 1) return onIt.find(named) ?? onIt[0];
  const byTitle = list.filter((x) => x.local && named(x));
  return byTitle.length === 1 ? byTitle[0] : undefined;
}

/** keys per kind of remote; one per tap (a chained command drops HA's ADB link) */
const KEYS = {
  back10: { adb: 89, atvr: 'MEDIA_REWIND' },
  fwd30: { adb: 90, atvr: 'MEDIA_FAST_FORWARD' },
  // adb volume codes are unused: Fire TVs show no volume buttons (see Controls)
  volDown: { adb: 25, atvr: 'VOLUME_DOWN' },
  volUp: { adb: 24, atvr: 'VOLUME_UP' },
  mute: { adb: 164, atvr: 'VOLUME_MUTE' },
} as const;
type KeyName = keyof typeof KEYS;

function CtlButton({
  icon,
  label,
  onClick,
  big,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  big?: boolean;
}) {
  return (
    <button
      type="button"
      class={`${s.ctl}${big ? ` ${s.ctlBig}` : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <MdiIcon names={[icon]} class={s.ctlIcon} />
    </button>
  );
}

/**
 * Remote buttons. Stop works for every stream (the Plex server ends it);
 * the rest only when HA can control the device (a Fire TV over ADB).
 * Stop needs a second tap within 4 s: it may be someone else's show.
 */
function Controls({
  cur,
  playing,
  ctl,
  onDone,
}: {
  cur: PlexSession;
  playing: boolean;
  ctl: Ctl | null;
  onDone: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [err, setErr] = useState('');
  const armTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(armTimer.current), []);

  const key = (k: KeyName) => {
    if (!ctl) return;
    if (ctl.kind === 'adb')
      void callSvc(
        'androidtv',
        'adb_command',
        { command: `input keyevent ${KEYS[k].adb}` },
        { entity_id: ctl.player },
      );
    else if (ctl.remote)
      void callSvc('remote', 'send_command', { command: KEYS[k].atvr }, { entity_id: ctl.remote });
    onDone();
  };
  // what the button shows right after a tap, until Plex catches up (it can
  // lag well behind, or keep saying "playing" while paused)
  const [assumed, setAssumed] = useState<{ playing: boolean; until: number } | null>(null);
  const shown = assumed && Date.now() < assumed.until ? assumed.playing : playing;
  const playPause = () => {
    if (!ctl) return;
    // a toggle (the remote's play/pause key), never "pause" or "play" by
    // Plex's state: Plex kept reporting "playing" after a pause, so the
    // next tap paused again instead of resuming
    void callSvc('media_player', 'media_play_pause', undefined, { entity_id: ctl.player });
    setAssumed({ playing: !shown, until: Date.now() + 15000 });
    onDone();
  };
  const stop = async () => {
    if (!armed) {
      setArmed(true);
      setErr('');
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), 4000);
      return;
    }
    clearTimeout(armTimer.current);
    setArmed(false);
    try {
      const r = await fetch(at('/plex/stop'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Haview': '1' },
        body: JSON.stringify({ key: cur.key }),
      });
      if (!r.ok) {
        const d = (await r.json().catch(() => ({}))) as { error?: string };
        setErr(d.error || `Could not stop it (${r.status}).`);
      }
    } catch {
      setErr('Could not reach haview.');
    }
    onDone();
  };

  return (
    <div class={s.controls}>
      {ctl && (
        <>
          <div class={s.ctlGroup}>
            <CtlButton icon="mdi:rewind-10" label="Back 10 seconds" onClick={() => key('back10')} />
            <CtlButton
              icon={shown ? 'mdi:pause' : 'mdi:play'}
              label={shown ? 'Pause' : 'Play'}
              onClick={playPause}
              big
            />
            <CtlButton
              icon="mdi:fast-forward-30"
              label="Forward 30 seconds"
              onClick={() => key('fwd30')}
            />
          </div>
          {/* Fire TVs: an ADB volume key only changes the stick's own (fixed
              HDMI) output and sends no CEC to the TV; Alexa's "volume up"
              did nothing either (tested on the office and 70" TVs). An
              Android TV (Shield) over androidtv_remote passes it on. */}
          {ctl.kind === 'atvr' && (
            <div class={s.ctlGroup}>
              <CtlButton
                icon="mdi:volume-minus"
                label="Volume down"
                onClick={() => key('volDown')}
              />
              <CtlButton icon="mdi:volume-mute" label="Mute" onClick={() => key('mute')} />
              <CtlButton icon="mdi:volume-plus" label="Volume up" onClick={() => key('volUp')} />
            </div>
          )}
        </>
      )}
      <button
        type="button"
        class={`${s.stop}${armed ? ` ${s.stopArmed}` : ''}`}
        onClick={() => void stop()}
      >
        <MdiIcon names={['mdi:stop']} class={s.ctlIcon} />
        {armed ? 'Tap again to stop' : 'Stop'}
      </button>
      {err && <p class={s.ctlErr}>{err}</p>}
    </div>
  );
}

/**
 * True when Plex says a stream is playing but its position has not moved for
 * a while. Plex updates the position about every 10 s while playing; a Fire
 * TV paused from HA kept reporting "playing" with a frozen position.
 */
function useStuck(cur: PlexSession | undefined, now: number): boolean {
  const seen = useRef<{ key: string; off: number; at: number } | null>(null);
  if (!cur) return false;
  const s = seen.current;
  if (!s || s.key !== cur.key || s.off !== cur.viewOffset) {
    seen.current = { key: cur.key, off: cur.viewOffset, at: now };
    return false;
  }
  return cur.state === 'playing' && now - s.at > STUCK_MS;
}

const STUCK_MS = 25000;

/** extra seconds of playback shown per second while catching up with Plex */
const CATCH_UP = 0.5;

/** re-render every second while something plays, so the progress moves */
function useTick(on: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/**
 * Now playing on Plex, opened from a Plex pill in the page header: the
 * poster (album art for music) over a blurred backdrop, title, episode or
 * album, who is watching on which player, a live progress bar with when it
 * ends, and the summary. Only the stream of the pill that was tapped (each
 * viewer has their own pill). Falls back to the Plex sensor's card when the haview server
 * has no Plex connection (Settings → Connections).
 */
export function PlexPopup({
  user,
  player,
  title,
  entityId,
  device = false,
  onClose,
}: {
  user: string;
  /** what HA's Plex sensor names the player: usually the app ("Plex for
      iOS"), sometimes the device */
  player: string;
  /** the pill's text from HA, e.g. "Dig (2026) - s01e03 - Dirt Crush" */
  title: string;
  /** HA's Plex sensor, for the fallback card */
  entityId: string;
  /** entityId is a TV's own "now playing" sensor or media_player (a Fire TV
      or Shield running the Plex app): show the stream on that device, and
      its card when Plex has none */
  device?: boolean;
  onClose: () => void;
}) {
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  const { list, refresh } = usePlexSessions();
  useEffect(ensureRegistries, []);
  const players = useEntitiesByDomain('media_player').value;
  const dev = device ? deviceOfEntity(entityId) : null;
  const cur = list
    ? device
      ? matchDevice(list, dev?.macs ?? [], title)
      : matchSession(list, user, player, title)
    : undefined;
  // the device Plex says is playing, else (a Shield's Wi-Fi and wired MACs
  // differ) the device behind the tapped pill
  const ctl = cur
    ? (controllerForDevice(deviceIdForMac(cur.mac)) ??
      (cur.local ? controllerForDevice(dev?.id) : null))
    : null;
  const now = useTick(!!cur && cur.state === 'playing');
  const stuck = useStuck(cur, now);
  // Plex can keep saying "playing" after a pause: trust the position instead
  const playing = cur?.state === 'playing' && !stuck;
  const offset = useSmoothOffset(cur && stuck ? { ...cur, state: 'paused' } : cur, now);

  if (list === false || (device && list && !cur))
    return <DevicePopup entityId={entityId} onClose={onClose} />;

  const pct = cur?.duration ? Math.min(100, (offset / cur.duration) * 100) : 0;
  const left = cur?.duration ? cur.duration - offset : 0;
  const ends = cur?.duration ? new Date(Date.now() + left) : null;
  const square = cur?.type === 'track';
  const sub = cur ? subtitleOf(cur) : '';
  const meta = cur
    ? [
        cur.year && cur.type !== 'track' ? String(cur.year) : '',
        cur.rating,
        cur.resolution,
        cur.decision,
      ].filter(Boolean)
    : [];

  return (
    <Modal
      onClose={onClose}
      maxWidth={820}
      label="Now playing on Plex"
      solidOverlay
      panelClass={s.panel}
    >
      <div class={s.pop}>
        {cur?.backdrop && (
          <div
            class={s.backdrop}
            style={{ backgroundImage: `url(${at(cur.backdrop)}&w=160&ar=wide)` }}
            aria-hidden="true"
          />
        )}
        <div class={s.shade} aria-hidden="true" />

        <header class={s.bar}>
          <span class={s.brand}>
            <MdiIcon names={['mdi:plex']} class={s.brandIcon} />
            Now playing
          </span>
          {cur && (
            <span class={`${s.state} ${playing ? s.live : s.paused}`}>
              <span class={s.dot} />
              {cur.state === 'buffering' ? 'Buffering' : playing ? 'Playing' : 'Paused'}
            </span>
          )}
          <button type="button" class={s.close} onClick={onClose} aria-label="Close">
            <MdiIcon names={['mdi:close']} class={s.closeIcon} />
          </button>
        </header>

        {list === null && <p class={s.msg}>Asking Plex…</p>}
        {list && !cur && (
          <p class={s.msg}>{user || 'This player'} isn’t playing anything on Plex right now.</p>
        )}

        {cur && (
          <div class={s.body}>
            <div class={`${s.poster}${square ? ` ${s.square}` : ''}`}>
              {cur.poster ? (
                <img
                  src={at(`${cur.poster}&w=480${square ? '&ar=square' : ''}`)}
                  alt=""
                  loading="eager"
                />
              ) : (
                <MdiIcon names={[square ? 'mdi:music' : 'mdi:movie-open']} class={s.posterIcon} />
              )}
            </div>

            <div class={s.info}>
              <h2 class={s.title}>{cur.title}</h2>
              {sub && <p class={s.sub}>{sub}</p>}
              {meta.length > 0 && (
                <div class={s.meta}>
                  {meta.map((m) => (
                    <span key={m} class={s.tag}>
                      {m}
                    </span>
                  ))}
                </div>
              )}

              <div class={s.who}>
                <span class={s.avatar}>{(cur.user || '?').slice(0, 1).toUpperCase()}</span>
                <span class={s.whoText}>
                  <strong>{cur.user || 'Someone'}</strong>
                  <span>
                    on {playerName(cur, players)}
                    <span class={s.where}>{cur.local ? 'At home' : 'Away'}</span>
                  </span>
                </span>
              </div>

              {cur.duration > 0 && (
                <div class={s.progress}>
                  <div class={s.track}>
                    <div class={s.fill} style={{ transform: `scaleX(${pct / 100})` }} />
                  </div>
                  <div class={s.times}>
                    <span>{clock(offset)}</span>
                    {ends && playing && (
                      <span class={s.ends}>
                        ends {fmtTime(ends, { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    )}
                    <span>-{clock(left)}</span>
                  </div>
                </div>
              )}

              <Controls key={cur.key} cur={cur} playing={playing} ctl={ctl} onDone={refresh} />

              {cur.summary && <p class={s.summary}>{cur.summary}</p>}
            </div>
          </div>
        )}

        {secs > 0 && (
          <div key={round} class={hs.wxTimer} style={{ animationDuration: `${secs}s` }} />
        )}
      </div>
    </Modal>
  );
}
