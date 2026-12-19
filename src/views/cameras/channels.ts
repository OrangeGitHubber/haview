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
    else null. Live video plays it when Home Assistant has it: 720p starts
    quickly and decodes easily, where a 4K / 2.7K high channel stutters on a
    screen without hardware H.264 decoding (Raspberry Pi 5) until the player
    gives up and shows a picture every 2 seconds. Snapshots keep the channel
    the card was set up with. */
export function mediumChannelOf(entityId: string): string | null {
  return /_high_resolution_channel$/.test(entityId)
    ? entityId.replace(/_high_resolution_channel$/, '_medium_resolution_channel')
    : null;
}
