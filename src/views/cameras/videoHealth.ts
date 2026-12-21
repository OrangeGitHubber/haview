/**
 * Can this screen keep up with a live video? Judged from the WebRTC counters
 * (getStats) over the last few seconds. A 4K camera on a screen without a
 * hardware H.264 decoder (Raspberry Pi 5) loses a few frames at every key
 * frame, about 5-10%, and still looks fine, so only a clear problem counts.
 */

export interface VideoSample {
  /** ms, any steady clock */
  at: number;
  /** all counted since the stream started */
  received: number;
  dropped: number;
  /** seconds the picture stood still */
  frozen: number;
  /** seconds frames waited in the buffer, summed over `emitted` frames */
  waited: number;
  emitted: number;
}

/** how often to take a sample, and how much of the past counts: long enough
    that the burst at one or two key frames (every ~5 s) doesn't decide */
export const SAMPLE_MS = 2_000;
const WINDOW_MS = 5_500; // three samples back, with room for a timer that runs a bit early
/** share of frames thrown away */
const MAX_DROPPED = 0.2;
/** seconds of standing still within the window */
const MAX_FROZEN_S = 1.5;
/** seconds the picture runs behind */
const MAX_BEHIND_S = 1.5;

/** the video counters of a connection, or null while there are none */
export async function sampleVideo(pc: RTCPeerConnection, at: number): Promise<VideoSample | null> {
  let sample: VideoSample | null = null;
  (await pc.getStats()).forEach((s) => {
    if (s.type !== 'inbound-rtp' || s.kind !== 'video') return;
    // browsers leave out counters they don't keep: those never count as a problem
    sample = {
      at,
      received: s.framesReceived ?? 0,
      dropped: s.framesDropped ?? 0,
      frozen: s.totalFreezesDuration ?? 0,
      waited: s.jitterBufferDelay ?? 0,
      emitted: s.jitterBufferEmittedCount ?? 0,
    };
  });
  return sample;
}

/** true when the samples (oldest first) cover the window and show a video
    this screen can't keep up with */
export function cantKeepUp(samples: VideoSample[]): boolean {
  const last = samples[samples.length - 1];
  if (!last) return false;
  // the newest sample that is a full window old
  const old = samples.filter((s) => last.at - s.at >= WINDOW_MS);
  const first = old[old.length - 1];
  if (!first) return false;
  const received = last.received - first.received;
  const emitted = last.emitted - first.emitted;
  return (
    (received > 0 && (last.dropped - first.dropped) / received > MAX_DROPPED) ||
    last.frozen - first.frozen > MAX_FROZEN_S ||
    (emitted > 0 && (last.waited - first.waited) / emitted > MAX_BEHIND_S)
  );
}

/** cameras whose full channel was too much for this screen, and until when to
    start with the medium one right away. Not for good: a quiet scene or better
    Wi-Fi may play fine later. */
const REMEMBER_MS = 30 * 60_000;
const tooMuch = new Map<string, number>();
export const rememberTooMuch = (id: string) => tooMuch.set(id, Date.now() + REMEMBER_MS);
export const wasTooMuch = (id: string) => (tooMuch.get(id) ?? 0) > Date.now();
