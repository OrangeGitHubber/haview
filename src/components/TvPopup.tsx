import { useEffect, useRef, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { MdiIcon } from './MdiIcon';
import { DevicePopup } from '../elements/DevicePopup';
import { useArtwork } from '../elements/MediaCard';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { callSvc } from '../lib/ha/service';
import { ensureRegistries, registriesLoaded } from '../lib/ha/registries';
import { controllerForDevice, deviceOfEntity, type Ctl } from './PlexPopup';
import hs from './pageHeader.module.css';
import s from './plexPopup.module.css';
import t from './tvPopup.module.css';

/** an app's look on the popup: its icon and brand colour */
export interface AppLook {
  icon: string;
  color: string;
}

const APPS: [RegExp, AppLook][] = [
  [/tennis/i, { icon: 'mdi:tennis', color: '#c6d80f' }],
  [/flosports/i, { icon: 'mdi:trophy', color: '#1d9bf0' }],
  [/espn/i, { icon: 'mdi:football', color: '#d00' }],
  [/netflix/i, { icon: 'mdi:netflix', color: '#e50914' }],
  [/youtube music/i, { icon: 'mdi:youtube', color: '#ff0033' }],
  [/youtube/i, { icon: 'mdi:youtube', color: '#ff0033' }],
  [/spotify/i, { icon: 'mdi:spotify', color: '#1db954' }],
  [/prime video/i, { icon: 'mdi:movie-open-play', color: '#1399ff' }],
  [/amazon music/i, { icon: 'mdi:music', color: '#25d1da' }],
  [/disney/i, { icon: 'mdi:castle', color: '#113ccf' }],
  [/hulu/i, { icon: 'mdi:hulu', color: '#1ce783' }],
  [/\bmax\b/i, { icon: 'mdi:filmstrip', color: '#002be7' }],
  [/peacock/i, { icon: 'mdi:television-classic', color: '#fff' }],
  [/paramount/i, { icon: 'mdi:image-filter-hdr', color: '#0064ff' }],
  [/apple tv/i, { icon: 'mdi:apple', color: '#fff' }],
  [/pluto|tubi|sling/i, { icon: 'mdi:television-classic', color: '#fdd835' }],
  [/kodi/i, { icon: 'mdi:kodi', color: '#17b2e7' }],
  [/cast/i, { icon: 'mdi:cast', color: '#4285f4' }],
];

/** dark or light ink for a button filled with the app's colour */
function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1).padEnd(6, hex.slice(1)), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#14110a' : '#fff';
}

export function lookOf(app: string): AppLook {
  return (
    APPS.find(([re]) => re.test(app))?.[1] ?? { icon: 'mdi:television-play', color: '#e5a00d' }
  );
}

/** "Spotify - Song (Artist) (paused)" → app, title, paused */
export function parseNowPlaying(text: string): { app: string; title: string; paused: boolean } {
  const paused = /\s*\(paused\)\s*$/i.test(text);
  const bare = text.replace(/\s*\(paused\)\s*$/i, '').trim();
  const i = bare.indexOf(' - ');
  return i < 0
    ? { app: bare, title: '', paused }
    : { app: bare.slice(0, i).trim(), title: bare.slice(i + 3).trim(), paused };
}

const SHOT_MS = 10_000;

/**
 * The TV's live screenshot (HA's androidtv entity_picture), refreshed every
 * few seconds while open. Streaming apps protect their video, so a frame
 * can come back black: then null, and the app's badge is shown instead.
 */
function useScreenshot(player: string | undefined): string | null {
  const entity = useEntity(player ?? '').value;
  const base = useArtwork(player ? entity : undefined);
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {
    if (!base) {
      setShot(null);
      return;
    }
    let alive = true;
    const load = () => {
      const url = `${base}${base.includes('?') ? '&' : '?'}t=${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        if (!alive) return;
        setShot(isBlack(img) ? null : url);
      };
      img.onerror = () => alive && setShot(null);
      img.src = url;
    };
    load();
    const timer = setInterval(load, SHOT_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [base]);
  return shot;
}

/** a (nearly) black frame: what protected video gives a screenshot */
function isBlack(img: HTMLImageElement): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 18;
    const g = c.getContext('2d');
    if (!g) return false;
    g.drawImage(img, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return sum / (d.length / 4) / 3 < 10;
  } catch {
    return false;
  }
}

/** remote keys: Fire TV over ADB (Android key codes) or Android TV Remote (names) */
const KEYS = {
  rewind: { adb: 89, atvr: 'MEDIA_REWIND' },
  forward: { adb: 90, atvr: 'MEDIA_FAST_FORWARD' },
  home: { adb: 3, atvr: 'HOME' },
} as const;

function sendKey(ctl: Ctl, k: keyof typeof KEYS) {
  if (ctl.kind === 'adb')
    void callSvc(
      'androidtv',
      'adb_command',
      { command: `input keyevent ${KEYS[k].adb}` },
      { entity_id: ctl.player },
    );
  else if (ctl.remote)
    void callSvc('remote', 'send_command', { command: KEYS[k].atvr }, { entity_id: ctl.remote });
}

function Btn({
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
      class={`${s.ctl}${big ? ` ${s.ctlBig} ${t.big}` : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <MdiIcon names={[icon]} class={s.ctlIcon} />
    </button>
  );
}

/**
 * Now playing on a TV in any app but Plex (Plex has its own popup), opened
 * from the TV's "now playing" pill: the TV's live screenshot over a blurred
 * copy of itself (or the app's badge when the video is protected), the app
 * and title, and the remote: rewind, play/pause, fast forward and Home.
 * Falls back to the plain device card when HA has no remote for the TV.
 */
export function TvPopup({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const secs = settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  useEffect(ensureRegistries, []);
  const entity = useEntity(entityId).value;
  const dev = deviceOfEntity(entityId);
  const ctl = controllerForDevice(dev?.id);
  const shot = useScreenshot(ctl?.player);

  // after a tap, show what we asked for until the sensor's next poll (~20 s)
  const [assumed, setAssumed] = useState<{ paused: boolean; until: number } | null>(null);
  const [homeArmed, setHomeArmed] = useState(false);
  const armTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(armTimer.current), []);

  // the device list can still be loading on the first tap: show the popup, remote once it's known
  if (!entity || (!ctl && registriesLoaded.value))
    return <DevicePopup entityId={entityId} onClose={onClose} />;

  const text = entity.entity_id.startsWith('media_player.')
    ? [entity.attributes.app_name, entity.attributes.media_title]
        .filter((x) => typeof x === 'string' && x)
        .join(' - ') + (entity.state === 'paused' ? ' (paused)' : '')
    : entity.state;
  const np = parseNowPlaying(text || '');
  const idle = !np.app || /^(idle|off|unavailable|unknown)$/i.test(np.app);
  const paused = assumed && Date.now() < assumed.until ? assumed.paused : np.paused;
  const look = lookOf(np.app);
  const tv = displayName(entity, entityId).replace(/\s*now playing$/i, '');

  const playPause = () => {
    if (!ctl) return;
    void callSvc('media_player', 'media_play_pause', undefined, { entity_id: ctl.player });
    setAssumed({ paused: !paused, until: Date.now() + 25_000 });
  };
  const home = () => {
    if (!homeArmed) {
      setHomeArmed(true);
      clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setHomeArmed(false), 4000);
      return;
    }
    clearTimeout(armTimer.current);
    setHomeArmed(false);
    if (ctl) sendKey(ctl, 'home');
  };

  return (
    <Modal
      onClose={onClose}
      maxWidth={760}
      label={`Now playing on ${tv}`}
      solidOverlay
      panelClass={s.panel}
    >
      <div class={s.pop} style={{ '--app': look.color, '--app-ink': inkOn(look.color) }}>
        {shot && (
          <div class={s.backdrop} style={{ backgroundImage: `url(${shot})` }} aria-hidden="true" />
        )}
        <div class={`${s.shade} ${t.shade}`} aria-hidden="true" />

        <header class={s.bar}>
          <span class={s.brand}>
            <MdiIcon names={['mdi:television-play']} class={`${s.brandIcon} ${t.brandIcon}`} />
            Now playing
          </span>
          {!idle && (
            <span class={`${s.state} ${paused ? s.paused : s.live}`}>
              <span class={s.dot} />
              {paused ? 'Paused' : 'Playing'}
            </span>
          )}
          <button type="button" class={s.close} onClick={onClose} aria-label="Close">
            <MdiIcon names={['mdi:close']} class={s.closeIcon} />
          </button>
        </header>

        <div class={t.body}>
          <div class={t.screen}>
            {shot ? (
              <img src={shot} alt={`What ${tv} is showing`} />
            ) : (
              <div class={t.badge}>
                <MdiIcon names={[look.icon, 'mdi:television-play']} class={t.badgeIcon} />
              </div>
            )}
            {shot && (
              <span class={t.live}>
                <span class={t.liveDot} />
                Live from the TV
              </span>
            )}
          </div>

          <div class={t.info}>
            <span class={t.appIcon}>
              <MdiIcon names={[look.icon, 'mdi:television-play']} class={t.appIconSvg} />
            </span>
            <div class={t.text}>
              <h2 class={s.title}>{idle ? 'Nothing playing' : np.app}</h2>
              {np.title && <p class={s.sub}>{np.title}</p>}
              <p class={t.where}>
                on <strong>{tv}</strong>
              </p>
            </div>
          </div>

          {ctl && (
            <div class={`${s.controls} ${t.controls}`}>
              <div class={s.ctlGroup}>
                <Btn icon="mdi:rewind" label="Rewind" onClick={() => sendKey(ctl, 'rewind')} />
                <Btn
                  icon={paused ? 'mdi:play' : 'mdi:pause'}
                  label={paused ? 'Play' : 'Pause'}
                  onClick={playPause}
                  big
                />
                <Btn
                  icon="mdi:fast-forward"
                  label="Fast forward"
                  onClick={() => sendKey(ctl, 'forward')}
                />
              </div>
              <button
                type="button"
                class={`${s.stop}${homeArmed ? ` ${s.stopArmed}` : ''}`}
                onClick={home}
                title="Leave the app: the TV goes to its home screen"
              >
                <MdiIcon names={['mdi:home']} class={s.ctlIcon} />
                {homeArmed ? 'Tap again to leave the app' : 'Home'}
              </button>
            </div>
          )}
        </div>

        {secs > 0 && (
          <div key={round} class={hs.wxTimer} style={{ animationDuration: `${secs}s` }} />
        )}
      </div>
    </Modal>
  );
}
