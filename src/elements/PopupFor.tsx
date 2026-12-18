import { useEntity } from '../lib/ha/entities';
import type { HassEntity } from '../lib/types';
import { DevicePopup } from './DevicePopup';
import { PlexPopup } from '../components/PlexPopup';
import { TvPopup } from '../components/TvPopup';

/**
 * A TV showing the Plex app: a "now playing" sensor reading "Plex - …", or a
 * media_player (Shield, Fire TV) whose app is Plex. Tapping its pill opens
 * the Plex popup for the stream on that TV, with its remote buttons.
 */
export function plexOn(e: HassEntity): boolean {
  if (/^plex\b/i.test(e.state)) return true;
  if (!e.entity_id.startsWith('media_player.') || !['playing', 'paused'].includes(e.state))
    return false;
  const a = e.attributes;
  return [a.app_name, a.app_id, a.source].some((v) => typeof v === 'string' && /plex/i.test(v));
}

/**
 * A TV's "now playing" sensor ("Tennis Channel", "Spotify - Song (paused)")
 * or a Fire TV / Android TV player: its pill opens the TV popup with the
 * screen and remote (TvPopup falls back to the device card when HA has no
 * remote for it).
 */
export function tvNowPlaying(e: HassEntity): boolean {
  if (e.entity_id.startsWith('sensor.')) return /now_playing$/.test(e.entity_id);
  return (
    e.entity_id.startsWith('media_player.') &&
    ['playing', 'paused'].includes(e.state) &&
    typeof e.attributes.adb_response !== 'undefined'
  );
}

/**
 * The popup a device opens, the same from its header pill and its card: the
 * Plex popup while a TV plays Plex, the TV popup (screen + remote) while a
 * TV plays something else, otherwise the device popup.
 */
export function PopupFor({ entityId, onClose }: { entityId: string; onClose: () => void }) {
  const entity = useEntity(entityId).value;
  if (entity && plexOn(entity))
    return (
      <PlexPopup
        user=""
        player=""
        title={String(entity.attributes.media_title ?? entity.state)}
        entityId={entityId}
        device
        onClose={onClose}
      />
    );
  if (entity && tvNowPlaying(entity)) return <TvPopup entityId={entityId} onClose={onClose} />;
  return <DevicePopup entityId={entityId} onClose={onClose} />;
}
