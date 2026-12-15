import { useState } from 'preact/hooks';
import { useEntity } from '../lib/ha/entities';
import { displayName } from '../lib/names';
import { MdiIcon } from '../components/MdiIcon';
import { entityIcon, stateTone } from './EntityCard';
import { alertActive, alertReason, type AlertItem } from './alertRules';
import { DevicePopup } from './DevicePopup';
import { PlexPopup } from '../components/PlexPopup';
import { TvPopup } from '../components/TvPopup';
import type { HassEntity } from '../lib/types';
import styles from './alertPill.module.css';

/** the colour an alert takes: its state colour, red when it has none */
function toneOf(t: ReturnType<typeof stateTone>): string {
  return t && t !== 'off' ? t : 'alert';
}

/**
 * One triggered "show while…" rule: a soft tinted pill with a round icon,
 * the device's name and why it shows ("Open", "63 °F · over 60 °F"). Used by
 * the page header and the alert ribbon alike. Red alerts breathe a little
 * so they're noticed; tap opens the device's card.
 */
/**
 * A TV showing the Plex app: a "now playing" sensor reading "Plex - …", or a
 * media_player (Shield, Fire TV) whose app is Plex. Tapping its pill opens
 * the Plex popup for the stream on that TV, with its remote buttons.
 */
function plexOn(e: HassEntity): boolean {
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
function tvNowPlaying(e: HassEntity): boolean {
  if (e.entity_id.startsWith('sensor.')) return /now_playing$/.test(e.entity_id);
  return (
    e.entity_id.startsWith('media_player.') &&
    ['playing', 'paused'].includes(e.state) &&
    typeof e.attributes.adb_response !== 'undefined'
  );
}

/**
 * Is a TV pill reading "Plex - <episode> (<show>)" the same stream as one of
 * the blue Plex pills ("<show> - s34e10 - <episode>", "<movie> (2025)")?
 */
export function samePlexStream(tvText: string, plexTitles: string[]): boolean {
  const norm = (x: string) =>
    x
      .toLowerCase()
      .replace(/\(\d{4}\)/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const tv = norm(tvText);
  return plexTitles.some((title) =>
    title
      .split(' - ')
      .map(norm)
      .some((part) => part.length >= 4 && !/^s\d+e\d+$/.test(part) && tv.includes(part)),
  );
}

export function AlertPill({
  item,
  fill,
  plexTitles,
}: {
  item: AlertItem;
  fill?: boolean;
  /** what the blue Plex pills beside this one show: a TV pill in the Plex
      app showing one of these is the same stream, so it stays hidden (the
      blue pill opens the same popup, with the TV's remote buttons) */
  plexTitles?: string[];
}) {
  const [open, setOpen] = useState(false);
  const entity = useEntity(item.entityId).value;
  if (!entity || !alertActive(entity, item)) return null;
  if (plexTitles?.length && plexOn(entity)) {
    const text = String(entity.attributes.media_title ?? entity.state);
    if (samePlexStream(text, plexTitles)) return null;
  }
  const tone = toneOf(stateTone(entity));
  const icon = entityIcon(entity);
  const name = displayName(entity, item.entityId);
  const why = alertReason(entity, item);
  return (
    <>
      <button
        type="button"
        class={`${styles.pill}${fill ? ` ${styles.fill}` : ''}`}
        data-tone={tone}
        style={{ '--tone': `var(--tone-${tone})` }}
        onClick={() => setOpen(true)}
        title={`${name}: ${why}`}
      >
        <span class={styles.icon}>
          <MdiIcon names={icon.names} fallbackPath={icon.fallbackPath} />
        </span>
        <span class={styles.text}>
          <span class={styles.name}>{name}</span>
          <span class={styles.why}>{why}</span>
        </span>
      </button>
      {open &&
        (plexOn(entity) ? (
          <PlexPopup
            user=""
            player=""
            title={String(entity.attributes.media_title ?? entity.state)}
            entityId={item.entityId}
            device
            onClose={() => setOpen(false)}
          />
        ) : tvNowPlaying(entity) ? (
          <TvPopup entityId={item.entityId} onClose={() => setOpen(false)} />
        ) : (
          <DevicePopup entityId={item.entityId} onClose={() => setOpen(false)} />
        ))}
    </>
  );
}

/** how many of these rules hold right now */
export function useActiveCount(items: AlertItem[]): number {
  let n = 0;
  for (const it of items) {
    // useEntity is a plain signal getter (not a hook), safe in a loop
    const e = useEntity(it.entityId).value;
    if (e && alertActive(e, it)) n++;
  }
  return n;
}
