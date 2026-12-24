import { Glyph } from '../../../components/Glyph';
import { useState } from 'preact/hooks';
import type { HassEntity } from 'home-assistant-js-websocket';
import { usePersonInfo, initials, CAR_ICON, HOME_ICON } from '../../people/personInfo';
import { PersonMapModal } from '../../people/PersonMapModal';
import styles from './family.module.css';

/**
 * One person in the Family widget, in one of five looks. Every size inside is
 * in em, so the widget sets ONE font size on the grid and the whole person
 * scales with it (see fitFamily in PresenceWidget.tsx):
 *   card     photo, name, state + last update, address, battery bar
 *   line     the same on one row (wide, short boxes)
 *   compact  photo, name and state
 *   face     photo over first name and state
 *   dot      photo only, ringed by state
 */
export type Look = 'card' | 'line' | 'compact' | 'face' | 'dot';

export interface FamilyPersonProps {
  entity: HassEntity;
  look: Look;
  activityEntityId?: string;
  geocodedEntityId?: string;
  showAddress?: boolean;
  showLastSeen?: boolean;
}

export function FamilyPerson({
  entity,
  look,
  activityEntityId,
  geocodedEntityId,
  showAddress,
  showLastSeen,
}: FamilyPersonProps) {
  const p = usePersonInfo({
    entity,
    activityEntityId,
    geocodedEntityId,
    showAddress,
    showLastSeen,
  });
  const [mapOpen, setMapOpen] = useState(false);
  const state = p.driving ? 'driving' : p.isHome ? 'home' : p.isAway ? 'away' : 'zone';
  const stateLabel = p.driving ? 'Driving' : p.label;
  const first = p.name.split(/\s+/)[0];

  const avatar = p.avatar ? (
    <img class={styles.av} src={p.avatar} alt="" />
  ) : (
    <span class={`${styles.av} ${styles.avInitials}`}>{initials(p.name)}</span>
  );

  const chip = (
    <span class={styles.chip}>
      {(p.driving || p.isHome) && (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <Glyph name={p.driving ? 'car' : 'home'} d={p.driving ? CAR_ICON : HOME_ICON} />
        </svg>
      )}
      {stateLabel}
    </span>
  );

  const battery = p.batteryPct !== null && (
    <span class={styles.batt} data-level={p.battLevel ?? undefined}>
      <span class={styles.battTrack}>
        <span class={styles.battFill} style={{ width: `${p.batteryPct}%` }} />
      </span>
      <span class={styles.battPct}>{p.batteryPct}%</span>
    </span>
  );

  const seen = p.lastSeen && <span class={styles.seen}>{p.lastSeen}</span>;
  const addr = p.secondary && (
    <span class={styles.addr} title={p.secondary}>
      {p.secondary}
    </span>
  );

  let body;
  if (look === 'card') {
    body = (
      <>
        {avatar}
        <span class={styles.text}>
          <span class={styles.name}>{p.name}</span>
          <span class={styles.row}>
            {chip}
            {seen}
          </span>
          {addr}
          {battery}
        </span>
      </>
    );
  } else if (look === 'line') {
    body = (
      <>
        {avatar}
        <span class={styles.name}>{p.name}</span>
        {chip}
        {addr || <span class={styles.spacer} />}
        {seen}
        {battery}
      </>
    );
  } else if (look === 'compact') {
    body = (
      <>
        {avatar}
        <span class={styles.text}>
          <span class={styles.name}>{p.name}</span>
          {chip}
        </span>
      </>
    );
  } else if (look === 'face') {
    body = (
      <>
        {avatar}
        <span class={styles.name}>{first}</span>
        <span class={styles.stateText}>{stateLabel}</span>
      </>
    );
  } else {
    body = avatar;
  }

  return (
    <>
      <button
        class={styles.person}
        data-look={look}
        data-state={state}
        onClick={() => setMapOpen(true)}
        title={look === 'dot' ? `${p.name}: ${stateLabel}` : undefined}
        aria-label={`${p.name}: ${stateLabel}. Show on the map`}
      >
        {body}
      </button>
      {mapOpen && (
        <PersonMapModal entity={entity} address={p.address} onClose={() => setMapOpen(false)} />
      )}
    </>
  );
}
