import { useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import type { HassEntity } from 'home-assistant-js-websocket';
import type HlsType from 'hls.js';
import { getConnection } from '../../lib/ha/connection';
import { useEntity } from '../../lib/ha/entities';
import { haBase } from '../../lib/config';
import { settings } from '../../lib/settings';
import { useAutoClose } from '../../lib/useAutoClose';
import { Spinner } from '../../components/Spinner';
import { CloseTimer } from '../../elements/ThermostatPopup';
import { useSnapshot } from './useSnapshot';
import { cameraName, mediumChannelOf } from './channels';
import {
  SAMPLE_MS,
  cantKeepUp,
  rememberTooMuch,
  sampleVideo,
  wasTooMuch,
  type VideoSample,
} from './videoHealth';
import styles from './cameras.module.css';

const START_TIMEOUT_MS = 30_000;
/** WebRTC connected but no picture within this → try HLS instead. Generous:
    a screen without hardware H.264 decoding (Raspberry Pi 5) can take a
    while over a 4K camera, and HLS is slower still once it gets going */
const FIRST_FRAME_MS = 15_000;
/** the same when a lighter channel can take over: don't wait that long */
const FIRST_FRAME_LIGHTER_MS = 7_000;
/** no new video frame for this long → show the refreshing snapshot again
    (a slow decoder's hiccups shouldn't swap the live video for stills) */
const STALL_MS = 8_000;
/** snapshot refresh while there is no moving picture */
const SNAP_FAST_MS = 2_000;

/**
 * Live camera view. Tries WebRTC first (this is what HA's own UI uses for
 * UniFi Protect / go2rtc), falling back to HLS. It only counts as playing
 * once real video frames are drawn (requestVideoFrameCallback, else a moving
 * currentTime with a picture size): 'loadeddata'/'playing' can fire on the
 * audio track alone, or for video the browser can't decode, which left a
 * black box over the snapshot. WebRTC that connects without frames falls
 * back to HLS. Until there is a picture, and whenever the video freezes,
 * the camera snapshot shows, refreshed every 2 s. A hard timeout guarantees
 * feedback instead of an endless spinner. The player alone (16:9 box);
 * StreamModal and the door camera takeover put it on screen.
 *
 * With `lighter` (the same camera in a smaller size) it also watches whether
 * the screen keeps up, and asks for that one through onTooHeavy when it
 * doesn't.
 */
export function LiveVideo({
  entity,
  label,
  lighter,
  still,
  onSettled,
  onTooHeavy,
}: {
  entity: HassEntity;
  label?: string;
  /** a smaller channel of this camera to fall back to */
  lighter?: HassEntity;
  /** the entity whose snapshot shows while there is no moving picture (default: `entity`) */
  still?: HassEntity;
  /** the video plays, or it gave up and shows snapshots */
  onSettled?: () => void;
  /** this screen can't keep up with the video: play `lighter` instead */
  onTooHeavy?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [stalled, setStalled] = useState(false);
  const name = (entity.attributes.friendly_name as string | undefined) ?? entity.entity_id;
  const moving = !starting && !error && !stalled;
  useEffect(() => {
    if (!starting) onSettled?.();
  }, [starting]);
  const picture = still ?? entity;
  const { src: snapshotSrc } = useSnapshot(
    picture.entity_id,
    0,
    picture.attributes.entity_picture as string | undefined,
    moving ? undefined : SNAP_FAST_MS,
  );

  useEffect(() => {
    let cancelled = false;
    let started = false;
    let hls: HlsType | null = null;
    let pc: RTCPeerConnection | null = null;
    let unsub: (() => void) | null = null;
    let webrtcDiag = '';
    const video = videoRef.current;

    const markPlaying = () => {
      if (cancelled) return;
      started = true;
      window.clearTimeout(timeout);
      setStarting(false);
    };

    const timeout = window.setTimeout(() => {
      if (cancelled || started) return;
      setError(
        `Timed out starting the live stream.${webrtcDiag ? ` (${webrtcDiag})` : ''} The stream may not be reachable from this device — snapshots still update below.`,
      );
      setStarting(false);
    }, START_TIMEOUT_MS);

    // real frames only: a picture size and a new frame drawn
    let lastFrameAt = 0;
    let rvfc = 0;
    let lastTime = -1;
    const sawFrame = () => {
      if (cancelled || !video || video.videoWidth === 0) return;
      lastFrameAt = performance.now();
      if (!started) markPlaying();
    };
    const hasRvfc =
      typeof (video as { requestVideoFrameCallback?: unknown } | null)?.requestVideoFrameCallback ===
      'function';
    const onFrame = () => {
      sawFrame();
      if (!cancelled && video) rvfc = video.requestVideoFrameCallback(onFrame);
    };
    if (video && hasRvfc) rvfc = video.requestVideoFrameCallback(onFrame);
    const poll = window.setInterval(() => {
      if (cancelled || !video) return;
      if (!hasRvfc) {
        const t = video.currentTime;
        if (!video.paused && t !== lastTime) sawFrame();
        lastTime = t;
      }
      if (!started) return;
      const frozen = performance.now() - lastFrameAt > STALL_MS;
      setStalled(frozen);
      if (frozen && pc) tooHeavy();
    }, 500);

    // does the screen keep up? (WebRTC only: HLS already plays the lighter channel)
    let samples: VideoSample[] = [];
    let asked = false;
    const tooHeavy = () => {
      if (cancelled || asked || !lighter || !onTooHeavy) return;
      asked = true;
      onTooHeavy();
    };
    const health = window.setInterval(async () => {
      if (cancelled || !started || !pc || !lighter) return;
      if (document.hidden) {
        samples = []; // a hidden page draws nothing: that says nothing about the screen
        return;
      }
      const s = await sampleVideo(pc, performance.now()).catch(() => null);
      if (cancelled || !s) return;
      samples = [...samples.slice(-9), s];
      if (cantKeepUp(samples)) tooHeavy();
    }, SAMPLE_MS);
    const waitFrame = (ms: number) =>
      new Promise<boolean>((resolve) => {
        const until = performance.now() + ms;
        const check = () => {
          if (cancelled || started) return resolve(started);
          if (performance.now() > until) return resolve(false);
          window.setTimeout(check, 200);
        };
        check();
      });

    const features =
      typeof entity.attributes.supported_features === 'number'
        ? entity.attributes.supported_features
        : 0;
    const canStream = (features & 2) !== 0;

    // ---- WebRTC (matches HA's frontend: trickle ICE over camera/webrtc/*) ----
    // Local refs; cleans up on failure, hands off to effect-scope pc/unsub
    // only on success.
    async function tryWebRTC(): Promise<boolean> {
      if (!video || typeof RTCPeerConnection === 'undefined') return false;
      const localPc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      let localUnsub: (() => void) | null = null;
      let sessionId: string | null = null;
      const pending: RTCIceCandidate[] = [];
      const giveUp = (): false => {
        if (localUnsub) localUnsub();
        localPc.close();
        return false;
      };
      try {
        const conn = await getConnection();
        localPc.addTransceiver('video', { direction: 'recvonly' });
        localPc.addTransceiver('audio', { direction: 'recvonly' });
        localPc.addEventListener('track', (ev) => {
          if (cancelled) return;
          if (video.srcObject !== ev.streams[0]) {
            video.srcObject = ev.streams[0];
            video.play().catch(() => {});
          }
        });

        const sendCandidate = (cand: RTCIceCandidate | null) => {
          const sid = sessionId;
          if (!cand || !sid) return;
          conn
            .sendMessagePromise({
              type: 'camera/webrtc/candidate',
              entity_id: entity.entity_id,
              session_id: sid,
              candidate: cand.toJSON(),
            })
            .catch(() => {});
        };
        localPc.addEventListener('icecandidate', (ev) => {
          if (cancelled) return;
          if (!sessionId) {
            if (ev.candidate) pending.push(ev.candidate);
          } else {
            sendCandidate(ev.candidate);
          }
        });

        const offer = await localPc.createOffer();
        await localPc.setLocalDescription(offer);
        const sdp = localPc.localDescription?.sdp;
        if (cancelled || !sdp) return giveUp();

        const ok = await new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (result: boolean) => {
            if (settled) return;
            settled = true;
            if (result) {
              pc = localPc;
              unsub = localUnsub;
            } else {
              giveUp();
            }
            resolve(result);
          };

          // ICE connected commits us to WebRTC, but DON'T hide the snapshot
          // yet — only real video frames (the <video> 'playing'/'loadeddata'
          // events) do that. Otherwise a connected-but-frameless stream (e.g.
          // RTSPS not enabled) shows a black box with no snapshot.
          localPc.addEventListener('iceconnectionstatechange', () => {
            const st = localPc.iceConnectionState;
            webrtcDiag = `WebRTC ICE ${st}`;
            if (st === 'connected' || st === 'completed') {
              finish(true);
            } else if (st === 'failed') {
              finish(false);
            }
          });

          conn
            .subscribeMessage<{
              type: string;
              answer?: string;
              candidate?: string | RTCIceCandidateInit;
              session_id?: string;
              error?: { message?: string };
            }>(
              (msg) => {
                if (cancelled) return;
                if (msg.type === 'session' && msg.session_id) {
                  sessionId = msg.session_id;
                  for (const c of pending) sendCandidate(c);
                  pending.length = 0;
                } else if (msg.type === 'answer' && msg.answer) {
                  webrtcDiag = 'WebRTC answer received';
                  localPc
                    .setRemoteDescription({ type: 'answer', sdp: msg.answer })
                    .catch(() => {});
                } else if (msg.type === 'candidate' && msg.candidate) {
                  const c = msg.candidate;
                  const init: RTCIceCandidateInit =
                    typeof c === 'string' ? { candidate: c, sdpMLineIndex: 0 } : c;
                  localPc.addIceCandidate(init).catch(() => {});
                } else if (msg.type === 'error') {
                  webrtcDiag = `WebRTC rejected: ${msg.error?.message ?? 'error'}`;
                  finish(false);
                }
              },
              { type: 'camera/webrtc/offer', entity_id: entity.entity_id, offer: sdp },
            )
            .then((u) => {
              localUnsub = u;
            })
            .catch(() => {
              webrtcDiag = 'WebRTC not supported by this Home Assistant';
              finish(false);
            });

          // overall cap on the WebRTC attempt → fall back to HLS
          window.setTimeout(() => finish(false), 10_000);
        });

        return ok;
      } catch {
        return giveUp();
      }
    }

    // ---- HLS fallback ----
    async function tryHLS(): Promise<void> {
      if (!video) return;
      try {
        const conn = await getConnection();
        const { url } = await conn.sendMessagePromise<{ url: string }>({
          type: 'camera/stream',
          // HLS is the heavier way to play, so take the lighter channel
          entity_id: (lighter ?? entity).entity_id,
        });
        const streamUrl = haBase() + url; // HLS served through the reverse proxy
        if (cancelled) return;

        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = streamUrl; // iOS / Safari native HLS
          video.play().catch(() => {});
        } else {
          const { default: Hls } = await import('hls.js');
          if (cancelled) return;
          if (!Hls.isSupported()) throw new Error('HLS unsupported in this browser');
          hls = new Hls({ liveSyncDurationCount: 3, enableWorker: true });
          hls.loadSource(streamUrl);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
          hls.on(Hls.Events.ERROR, (_ev, data) => {
            if (data.fatal && !cancelled && !started) {
              setError(
                `The live stream failed (${data.type}: ${data.details}). WebRTC also did not connect — snapshots still update below.`,
              );
              setStarting(false);
              window.clearTimeout(timeout);
            }
          });
        }
      } catch (err) {
        if (cancelled || started) return;
        const msg =
          err instanceof Error
            ? err.message
            : err && typeof err === 'object' && 'message' in err
              ? String((err as { message: unknown }).message)
              : '';
        setError(
          `Could not start the live stream${msg ? ` — ${msg}` : ''}. Snapshots still update below.`,
        );
        setStarting(false);
        window.clearTimeout(timeout);
      }
    }

    (async () => {
      if (!canStream) {
        setError(
          'This camera entity does not offer a live stream (in UniFi Protect, enable RTSPS for this channel and reload the integration, or point this card at a streamable channel entity). Snapshots still update below.',
        );
        setStarting(false);
        window.clearTimeout(timeout);
        return;
      }
      const rtcOk = await tryWebRTC();
      if (cancelled || started) return;
      if (rtcOk) {
        // connected, but is there a picture? (audio alone, or a codec this
        // browser can't show, gives a connected stream with no frames)
        if (await waitFrame(lighter ? FIRST_FRAME_LIGHTER_MS : FIRST_FRAME_MS)) return;
        if (cancelled) return;
        if (lighter && onTooHeavy) {
          tooHeavy();
          return;
        }
        webrtcDiag = 'WebRTC connected but sent no picture';
        if (unsub) (unsub as () => void)();
        unsub = null;
        if (pc) (pc as RTCPeerConnection).close();
        pc = null;
        if (video) video.srcObject = null;
      }
      // tryWebRTC cleaned up after itself on failure; fall back
      await tryHLS();
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (unsub) unsub();
      if (pc) pc.close();
      if (hls) hls.destroy();
      window.clearInterval(poll);
      window.clearInterval(health);
      if (video && rvfc) video.cancelVideoFrameCallback(rvfc);
      if (video) {
        video.pause();
        video.srcObject = null;
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [entity.entity_id]);

  return (
    <div class={styles.videoWrap}>
      {label && <span class={styles.videoLabel}>{label}</span>}
      <video ref={videoRef} playsInline muted autoPlay controls={false} />
      {/* show the live snapshot immediately while the stream connects, so
          the camera image appears in ~1s instead of black + spinner */}
      {(starting || stalled) && !error && snapshotSrc && (
        <img class={styles.fallbackSnap} src={snapshotSrc} alt={name} />
      )}
      {stalled && !starting && !error && (
        <div class={styles.fallbackNote}>Live video paused, showing a picture every 2 seconds…</div>
      )}
      {starting && !error && (
        <div class={styles.videoOverlay}>
          <Spinner />
          <span class={styles.connectingNote}>Connecting live view…</span>
        </div>
      )}
      {error && snapshotSrc && (
        <>
          <img class={styles.fallbackSnap} src={snapshotSrc} alt={name} />
          <div class={styles.fallbackNote}>{error}</div>
        </>
      )}
      {error && !snapshotSrc && <div class={styles.videoOverlay}>{error}</div>}
    </div>
  );
}

/** a camera's live view in a dialog (camera tiles). Plays the channel the tile
    is set up with; when that is a high resolution one this screen can't keep up
    with (4K on a Raspberry Pi), it goes on with the camera's medium channel, if
    Home Assistant has it (see mediumChannelOf). Closes by itself like the other
    popups (header.weatherClose), counted from when the video plays: a slow start
    would eat most of a short time. */
export function StreamModal({ entity, onClose }: { entity: HassEntity; onClose: () => void }) {
  const pressedBackdrop = useRef(false);
  const mediumId = mediumChannelOf(entity.entity_id);
  const medium = useEntity(mediumId ?? entity.entity_id).value;
  const lighter = mediumId && medium && medium.state !== 'unavailable' ? medium : undefined;
  const [light, setLight] = useState(() => wasTooMuch(entity.entity_id));
  const live = light && lighter ? lighter : entity;
  // the channel shown can differ from the tile's, so no "High resolution channel" in the title
  const name = cameraName(entity.attributes.friendly_name as string | undefined, entity.entity_id);
  const [settled, setSettled] = useState(false);
  const secs = settled ? settings.value.header.weatherClose : 0;
  const round = useAutoClose(secs, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // portal: must paint above grid items regardless of where it's rendered
  return createPortal(
    <div
      class={styles.modal}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div class={styles.modalInner} onClick={(e) => e.stopPropagation()}>
        <header class={styles.modalHeader}>
          <span>{name}</span>
          <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <LiveVideo
          key={live.entity_id}
          entity={live}
          lighter={live === entity ? lighter : undefined}
          still={entity}
          onSettled={() => setSettled(true)}
          onTooHeavy={() => {
            rememberTooMuch(entity.entity_id);
            setLight(true);
          }}
        />
        {/* the bar's room is there from the start, so nothing moves when it appears */}
        {settings.value.header.weatherClose > 0 && (
          <div class={styles.timerSlot}>
            <CloseTimer secs={secs} round={round} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
