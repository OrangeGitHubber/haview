/**
 * UniFi Protect gives each camera up to three channels as separate Home
 * Assistant entities: camera.<name>_high_resolution_channel, _medium_ and
 * _low_ (plus a package camera on some doorbells).
 */

const CHANNEL_SUFFIX = /\s+(high|medium|low)\s+resolution\s+channel$/i;

/** the camera's own name when it has no area: "Doorbell Pro High resolution
    channel" → "Doorbell Pro" */
export function cameraName(friendly: string | undefined, id: string): string {
  const n = friendly ?? id.replace(/^camera\./, '').replace(/_/g, ' ');
  return n.replace(CHANNEL_SUFFIX, '').trim() || n;
}

/** the medium resolution channel of a high resolution channel entity
    (camera.g5_pro_high_resolution_channel → camera.g5_pro_medium_resolution_channel),
    else null. Live video goes on with it when the screen can't keep up with
    the high one: 720p decodes easily, where 4K is at the limit of a screen
    without hardware H.264 decoding (Raspberry Pi 5). */
export function mediumChannelOf(entityId: string): string | null {
  return /_high_resolution_channel$/.test(entityId)
    ? entityId.replace(/_high_resolution_channel$/, '_medium_resolution_channel')
    : null;
}
