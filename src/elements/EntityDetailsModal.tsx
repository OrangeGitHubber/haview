import { useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { Modal } from '../components/Modal';
import { useEntity } from '../lib/ha/entities';
import { callSvc } from '../lib/ha/service';
import { lightCaps } from './lightCaps';
import { displayName } from '../lib/names';
import { modeLabel } from './thermostatModel';
import styles from './elements.module.css';

/**
 * Rich controls for entities whose card can't fit them: light brightness /
 * color temp / color, climate target + mode, media volume + transport.
 * Sliders commit on change (not input) to avoid flooding HA with calls.
 */
export function EntityDetailsModal({
  entityId,
  onClose,
}: {
  entityId: string;
  onClose: () => void;
}) {
  const entity = useEntity(entityId).value;
  const domain = entityId.split('.')[0];

  return (
    <Modal onClose={onClose} maxWidth={420}>
      <header class={styles.detailHeader}>
        <span>
          {displayName(entity, entityId)}
        </span>
        <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.detailBody}>
        {!entity && <p class={styles.detailDim}>Entity unavailable.</p>}
        {entity && domain === 'light' && <LightControls entity={entity} />}
        {entity && domain === 'climate' && <ClimateControls entity={entity} />}
        {entity && domain === 'media_player' && <MediaControls entity={entity} />}
      </div>
    </Modal>
  );
}

/** 10 hue/saturation presets for color lights. */
const SWATCHES: [number, number][] = [
  [0, 100],
  [30, 100],
  [60, 100],
  [120, 100],
  [160, 100],
  [190, 100],
  [220, 100],
  [260, 100],
  [300, 100],
  [330, 55],
];

function toHex(rgb: unknown): string {
  if (Array.isArray(rgb) && rgb.length >= 3) {
    return (
      '#' +
      rgb
        .slice(0, 3)
        .map((c: number) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
        .join('')
    );
  }
  return '#ffcc66';
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function LightControls({ entity }: { entity: HassEntity }) {
  const id = entity.entity_id;
  const caps = lightCaps(entity);
  const isOn = entity.state === 'on';
  const [palette, setPalette] = useState(false);
  const brightness = entity.attributes.brightness;
  const pct = typeof brightness === 'number' ? Math.round((brightness / 255) * 100) : 0;
  // controls take on the light's live color; updates in realtime as the
  // entity's state changes after each service call
  const rgb = entity.attributes.rgb_color;
  const liveColor =
    isOn && Array.isArray(rgb) && rgb.length >= 3
      ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
      : null;
  const ctx = liveColor ? { '--light-accent': liveColor } : undefined;
  const minK =
    typeof entity.attributes.min_color_temp_kelvin === 'number'
      ? entity.attributes.min_color_temp_kelvin
      : 2000;
  const maxK =
    typeof entity.attributes.max_color_temp_kelvin === 'number'
      ? entity.attributes.max_color_temp_kelvin
      : 6500;
  const curK =
    typeof entity.attributes.color_temp_kelvin === 'number'
      ? entity.attributes.color_temp_kelvin
      : Math.round((minK + maxK) / 2);

  return (
    <div class={styles.lightControls} style={ctx}>
      <button
        class={`${styles.toggleBtn}${isOn ? ` ${styles.toggleOn}` : ''}`}
        onClick={() => callSvc('homeassistant', 'toggle', undefined, { entity_id: id })}
      >
        {isOn ? 'On — tap to turn off' : 'Off — tap to turn on'}
      </button>
      {caps.brightness && (
        <label class={styles.sliderRow}>
          <span>Brightness{isOn ? ` · ${pct}%` : ''}</span>
          <input
            type="range"
            min={1}
            max={100}
            value={pct}
            disabled={!isOn}
            onChange={(e) =>
              callSvc(
                'light',
                'turn_on',
                { brightness_pct: Number((e.target as HTMLInputElement).value) },
                { entity_id: id },
              )
            }
          />
        </label>
      )}
      {caps.colorTemp && (
        <label class={styles.sliderRow}>
          <span>Color temperature</span>
          <input
            class={styles.tempSlider}
            type="range"
            min={minK}
            max={maxK}
            step={50}
            value={curK}
            disabled={!isOn}
            onChange={(e) =>
              callSvc(
                'light',
                'turn_on',
                { color_temp_kelvin: Number((e.target as HTMLInputElement).value) },
                { entity_id: id },
              )
            }
          />
        </label>
      )}
      {caps.color && (
        <div class={styles.swatchSection}>
          <span class={styles.detailDim}>Color</span>
          <div class={styles.swatchRow}>
            {SWATCHES.map(([h, s]) => (
              <button
                key={h}
                class={styles.swatch}
                style={{ background: `hsl(${h}, ${s}%, 55%)` }}
                disabled={!isOn}
                onClick={() =>
                  callSvc('light', 'turn_on', { hs_color: [h, s] }, { entity_id: id })
                }
                aria-label={`Set color hue ${h}`}
              />
            ))}
          </div>
          <button class={styles.moreColors} onClick={() => setPalette(!palette)}>
            Custom color {palette ? '▴' : '▾'}
          </button>
          {palette && (
            <label class={styles.paletteRow}>
              <input
                type="color"
                value={toHex(rgb)}
                disabled={!isOn}
                onChange={(e) =>
                  callSvc(
                    'light',
                    'turn_on',
                    { rgb_color: hexToRgb((e.target as HTMLInputElement).value) },
                    { entity_id: id },
                  )
                }
              />
              <span class={styles.detailDim}>Pick any color from the palette</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

export function ClimateControls({
  entity,
  comfort,
  hideCurrent = false,
}: {
  entity: HassEntity;
  /** ecobee comfort setting (select.*_current_mode: home / sleep / away), when there is one */
  comfort?: HassEntity;
  /** the caller already shows the room temperature big */
  hideCurrent?: boolean;
}) {
  const id = entity.entity_id;
  const a = entity.attributes;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const target = n(a.temperature);
  const low = n(a.target_temp_low);
  const high = n(a.target_temp_high);
  const current = n(a.current_temperature);
  const step =
    n(a.target_temp_step) ?? (String(a.temperature_unit ?? '').includes('C') ? 0.5 : 1);
  const strs = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((m: unknown): m is string => typeof m === 'string') : [];
  const modes = strs(a.hvac_modes);
  const fanModes = strs(a.fan_modes);
  const presets = strs(a.preset_modes);
  const comfortOpts = comfort ? strs(comfort.attributes.options) : [];
  const round = (t: number) => Math.round(t * 10) / 10;

  const setTarget = (t: number) =>
    callSvc('climate', 'set_temperature', { temperature: round(t) }, { entity_id: id });
  const setRange = (lo: number, hi: number) =>
    callSvc(
      'climate',
      'set_temperature',
      { target_temp_low: round(lo), target_temp_high: round(hi) },
      { entity_id: id },
    );

  // one grid for every row: the labels in a column on the left, the steppers
  // and pills lined up on the right
  const stepper = (label: string | null, value: number, onSet: (v: number) => void) => {
    const ctl = (
      <div class={styles.tempRow} role="group" aria-label={label ?? 'Set to'}>
        <button class={styles.tempBtn} onClick={() => onSet(value - step)} aria-label="Lower">
          −
        </button>
        <span class={styles.tempTarget}>{round(value)}°</span>
        <button class={styles.tempBtn} onClick={() => onSet(value + step)} aria-label="Higher">
          +
        </button>
      </div>
    );
    return label ? (
      <>
        <span class={styles.ccLabel}>{label}</span>
        {ctl}
      </>
    ) : (
      <div class={styles.ccWide}>{ctl}</div>
    );
  };

  const pills = (
    label: string,
    list: string[],
    active: string,
    pick: (m: string) => void,
    text: (m: string) => string = (m) => m.replace(/_/g, ' '),
  ) =>
    list.length > 0 && (
      <>
        <span class={styles.ccLabel}>{label}</span>
        <div class={styles.modeRow} role="group" aria-label={label}>
          {list.map((m) => (
            <button
              key={m}
              class={`${styles.modeBtn}${active === m ? ` ${styles.modeActive}` : ''}`}
              onClick={() => pick(m)}
            >
              {text(m)}
            </button>
          ))}
        </div>
      </>
    );

  return (
    <div class={styles.climate}>
      {current !== null && !hideCurrent && (
        <p class={`${styles.detailDim} ${styles.ccWide}`}>
          Currently <strong>{current}°</strong>
        </p>
      )}
      {entity.state !== 'off' && low !== null && high !== null ? (
        <>
          {stepper('Heat to', low, (v) => setRange(Math.min(v, high - step), high))}
          {stepper('Cool to', high, (v) => setRange(low, Math.max(v, low + step)))}
        </>
      ) : (
        entity.state !== 'off' &&
        target !== null &&
        stepper(
          entity.state === 'heat' ? 'Heat to' : entity.state === 'cool' ? 'Cool to' : 'Set to',
          target,
          setTarget,
        )
      )}
      {pills(
        'Mode',
        modes,
        entity.state,
        (m) => callSvc('climate', 'set_hvac_mode', { hvac_mode: m }, { entity_id: id }),
        modeLabel,
      )}
      {pills('Fan', fanModes, String(a.fan_mode ?? ''), (m) =>
        callSvc('climate', 'set_fan_mode', { fan_mode: m }, { entity_id: id }),
      )}
      {comfort && comfortOpts.length > 0
        ? pills('Comfort', comfortOpts, comfort.state, (m) =>
            callSvc('select', 'select_option', { option: m }, { entity_id: comfort.entity_id }),
          )
        : pills('Preset', presets, String(a.preset_mode ?? ''), (m) =>
            callSvc('climate', 'set_preset_mode', { preset_mode: m }, { entity_id: id }),
          )}
    </div>
  );
}

export function MediaControls({ entity }: { entity: HassEntity }) {
  const id = entity.entity_id;
  const title = typeof entity.attributes.media_title === 'string' ? entity.attributes.media_title : null;
  const artist =
    typeof entity.attributes.media_artist === 'string' ? entity.attributes.media_artist : null;
  const vol =
    typeof entity.attributes.volume_level === 'number'
      ? Math.round(entity.attributes.volume_level * 100)
      : null;
  const playing = entity.state === 'playing';

  const svc = (service: string, data?: Record<string, unknown>) =>
    callSvc('media_player', service, data, { entity_id: id });

  return (
    <>
      {(title || artist) && (
        <p class={styles.nowPlaying}>
          {title}
          {artist && <span class={styles.detailDim}> — {artist}</span>}
        </p>
      )}
      <div class={styles.transportRow}>
        <button class={styles.tempBtn} onClick={() => svc('media_previous_track')} aria-label="Previous">
          ⏮
        </button>
        <button class={styles.tempBtn} onClick={() => svc('media_play_pause')} aria-label="Play/pause">
          {playing ? '⏸' : '▶'}
        </button>
        <button class={styles.tempBtn} onClick={() => svc('media_next_track')} aria-label="Next">
          ⏭
        </button>
      </div>
      {vol !== null && (
        <label class={styles.sliderRow}>
          <span>Volume · {vol}%</span>
          <input
            type="range"
            min={0}
            max={100}
            value={vol}
            onChange={(e) =>
              svc('volume_set', { volume_level: Number((e.target as HTMLInputElement).value) / 100 })
            }
          />
        </label>
      )}
    </>
  );
}
