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
} {
  const [list, setList] = useState<PlexSession[] | null | false>(null);
  const [got, setGot] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/plex/sessions');
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as { sessions?: PlexSession[] };
        if (!alive) return;
        setList(Array.isArray(d.sessions) ? d.sessions : []);
        setGot(Date.now());
      } catch {
        if (alive) setList((prev) => (prev ? prev : false));
      }
    };
    void load();
    const t = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return { list, got };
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
 * has no Plex access (PLEX_URL / PLEX_TOKEN not set).
 */
export function PlexPopup({
  user,
  player,
  title,
  entityId,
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
  onClose: () => void;
}) {
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  const { list } = usePlexSessions();
  const players = useEntitiesByDomain('media_player').value;
  const cur = list ? matchSession(list, user, player, title) : undefined;
  const playing = cur?.state === 'playing';
  const now = useTick(!!cur && playing);
  const offset = useSmoothOffset(cur, now);

  if (list === false) return <DevicePopup entityId={entityId} onClose={onClose} />;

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
            style={{ backgroundImage: `url(${cur.backdrop}&w=160&ar=wide)` }}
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
                  src={`${cur.poster}&w=480${square ? '&ar=square' : ''}`}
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
