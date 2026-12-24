import { useEffect, useRef, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import { callSvc } from '../lib/ha/service';
import { lightCaps } from './lightCaps';
import { cap, modeLabel, presetHoldOf, targetsOf, targetText } from './thermostatModel';
import { forgetSet, gapOf, justHeld, nudge, pendingSetOf, pointsText, withPicked } from './setPoints';
import styles from './elements.module.css';

/**
 * The extra controls a device popup shows (DevicePopup, DeviceDetails,
 * ThermostatPopup): light brightness / colour temperature / colour, climate
 * set points + mode, media volume + transport. Sliders commit on change (not
 * input) so HA isn't flooded with calls.
 */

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
  clearHold,
  hideCurrent = false,
}: {
  entity: HassEntity;
  /** ecobee comfort setting (select.*_current_mode: home / sleep / away), when there is one */
  comfort?: HassEntity;
  /** ecobee "Clear hold" button (button.*_clear_hold), when there is one */
  clearHold?: string;
  /** the caller already shows the room temperature big */
  hideCurrent?: boolean;
}) {
  const id = entity.entity_id;
  // Mode and Fan are rarely changed: small tiles, one open at a time
  const [open, setOpen] = useState<'Mode' | 'Fan' | 'Preset' | null>(null);
  const a = entity.attributes;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  // the set points as picked, while a change is on its way (setPoints)
  const { single: target, low, high } = targetsOf(withPicked(entity));
  const current = n(a.current_temperature);
  const strs = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((m: unknown): m is string => typeof m === 'string') : [];
  const modes = strs(a.hvac_modes);
  const fanModes = strs(a.fan_modes);
  const presets = strs(a.preset_modes);
  const comfortOpts = comfort ? strs(comfort.attributes.options) : [];

  // Resume schedule: ends a hold (a set point changed by hand). An ecobee has a
  // Clear hold button but doesn't say whether a hold is on, so it is always
  // offered (pressing it without a hold changes nothing); a Honeywell's hold
  // is its "hold" preset, so it is offered only while that is on.
  const presetHold = presetHoldOf(entity);
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    if (!resumed) return;
    const t = setTimeout(() => setResumed(false), 4000);
    return () => clearTimeout(t);
  }, [resumed]);

  // ecobee comfort setting (Home / Sleep / Away). The ecobee doesn't announce
  // it over HomeKit; HA reads it once a minute. So a tap lights the button
  // at once ("Setting Home…") and asks HA for a fresh read (HA runs it
  // ~10 s later), with a second ask in case the ecobee was still switching.
  // Picking one is a hold; when the ecobee is on a hand-set hold or a custom
  // comfort setting, the select reads "unknown" and no button is lit.
  const comfortState = comfort?.state ?? '';
  const comfortName = (m: string) => cap(m.replace(/_/g, ' '));
  const rereadComfort = () => {
    if (!comfort) return;
    const sel = comfort.entity_id;
    const reread = () => callSvc('homeassistant', 'update_entity', undefined, { entity_id: sel });
    void reread();
    setTimeout(reread, 12_000);
  };
  const [pendingComfort, setPendingComfort] = useState<string | null>(null);
  useEffect(() => {
    if (pendingComfort && comfortState === pendingComfort) setPendingComfort(null);
  }, [comfortState, pendingComfort]);
  useEffect(() => {
    if (!pendingComfort) return;
    const t = setTimeout(() => setPendingComfort(null), 90_000);
    return () => clearTimeout(t);
  }, [pendingComfort]);

  // After Resume schedule the comfort setting shown is the schedule's, but
  // HomeKit reports "Sleep" the same for a hold and for the schedule. So the
  // note says what the schedule runs for a minute: "checking" until the
  // fresh read is in (the setting changes, or 12 s pass), then "it runs
  // Sleep now".
  const [resumeStage, setResumeStage] = useState<'checking' | 'known' | null>(null);
  const resumeFrom = useRef<string | null>(null);
  useEffect(() => {
    if (resumeStage === 'checking' && comfortState !== resumeFrom.current) setResumeStage('known');
  }, [comfortState, resumeStage]);
  useEffect(() => {
    if (!resumeStage) return;
    const t = setTimeout(
      () => setResumeStage(resumeStage === 'checking' ? 'known' : null),
      resumeStage === 'checking' ? 12_000 : 48_000,
    );
    return () => clearTimeout(t);
  }, [resumeStage]);

  const resume = async () => {
    forgetSet(id);
    if (clearHold) await callSvc('button', 'press', undefined, { entity_id: clearHold });
    else await callSvc('climate', 'set_preset_mode', { preset_mode: 'none' }, { entity_id: id });
    setResumed(true);
    if (comfort) {
      setPendingComfort(null);
      resumeFrom.current = comfortState;
      setResumeStage('checking');
      rereadComfort();
    }
  };
  const pickComfort = async (m: string) => {
    if (!comfort) return;
    forgetSet(id);
    setResumeStage(null);
    setPendingComfort(m);
    await callSvc('select', 'select_option', { option: m }, { entity_id: comfort.entity_id });
    rereadComfort();
  };
  // a set point changed by hand ends Home / Sleep / Away at once; the ecobee's
  // own answer ("unknown") comes some 10 s later
  const byHand = justHeld(id) && !pendingComfort;
  const comfortNote = pendingComfort
    ? `Setting ${comfortName(pendingComfort)}…`
    : comfortState === 'unavailable'
      ? 'Not reachable right now'
      : resumeStage === 'checking'
        ? 'Back on schedule · checking what it runs…'
        : resumeStage === 'known'
          ? comfortOpts.includes(comfortState)
            ? `Back on schedule · it runs ${comfortName(comfortState)} now`
            : 'Back on schedule · it runs a custom setting now'
          : '';

  const range = low !== null && high !== null;
  const gap = gapOf(entity, !!clearHold);
  const tap = (which: 'temp' | 'low' | 'high', dir: 1 | -1) => {
    setResumeStage(null);
    setPendingComfort(null);
    nudge(entity, which, dir, gap, comfort?.entity_id);
  };
  const change = pendingSetOf(id);
  const setNote = !change
    ? ''
    : change.stage === 'set'
      ? `Set to ${pointsText(change.want)}${clearHold ? ' · held until you resume the schedule' : ''}`
      : change.stage === 'refused'
        ? `The thermostat is on ${targetText(entity) ?? '–'}, it didn't take ${pointsText(change.want)}`
        : `Setting ${pointsText(change.want)}…`;
  // one line for both; a refused set point matters most
  const note = setNote || comfortNote;

  const stepper = (label: string, value: number, which: 'temp' | 'low' | 'high', kind?: string) => (
    <div class={styles.setCard} data-kind={kind} role="group" aria-label={label}>
      <span class={styles.setLabel}>{label}</span>
      <div class={styles.setRow}>
        <button type="button" class={styles.tempBtn} onClick={() => tap(which, -1)} aria-label="Lower">
          −
        </button>
        <span class={styles.tempTarget}>{Math.round(value * 10) / 10}°</span>
        <button type="button" class={styles.tempBtn} onClick={() => tap(which, 1)} aria-label="Higher">
          +
        </button>
      </div>
    </div>
  );

  const plain = (m: string) => cap(m.replace(/_/g, ' '));
  const rare = [
    {
      label: 'Mode' as const,
      list: modes,
      active: entity.state,
      text: modeLabel,
      pick: (m: string) => {
        forgetSet(id);
        void callSvc('climate', 'set_hvac_mode', { hvac_mode: m }, { entity_id: id });
      },
    },
    {
      label: 'Fan' as const,
      list: fanModes,
      active: String(a.fan_mode ?? ''),
      text: plain,
      pick: (m: string) => void callSvc('climate', 'set_fan_mode', { fan_mode: m }, { entity_id: id }),
    },
    {
      label: 'Preset' as const,
      list: comfort && comfortOpts.length > 0 ? [] : presets,
      active: String(a.preset_mode ?? ''),
      text: plain,
      pick: (m: string) =>
        void callSvc('climate', 'set_preset_mode', { preset_mode: m }, { entity_id: id }),
    },
  ].filter((r) => r.list.length > 0);
  const opened = rare.find((r) => r.label === open);

  return (
    <div class={styles.calm}>
      {current !== null && !hideCurrent && (
        <p class={styles.detailDim}>
          Currently <strong>{current}°</strong>
        </p>
      )}
      {entity.state !== 'off' && (range || target !== null) && (
        <div class={styles.setGrid}>
          {low !== null && high !== null ? (
            <>
              {stepper('Heat to', low, 'low', 'heat')}
              {stepper('Cool to', high, 'high', 'cool')}
            </>
          ) : (
            target !== null &&
            stepper(
              entity.state === 'heat' ? 'Heat to' : entity.state === 'cool' ? 'Cool to' : 'Set to',
              target,
              'temp',
              entity.state,
            )
          )}
        </div>
      )}
      {comfort && comfortOpts.length > 0 && (
        <div class={styles.comfort} role="group" aria-label="Comfort">
          {comfortOpts.map((m) => {
            const on = (pendingComfort ?? (byHand ? '' : comfortState)) === m;
            return (
              <button
                key={m}
                type="button"
                class={`${styles.comfortBtn}${on ? ` ${styles.comfortOn}` : ''}`}
                data-pending={pendingComfort === m ? '' : undefined}
                aria-pressed={on}
                onClick={() => pickComfort(m)}
              >
                {comfortName(m)}
              </button>
            );
          })}
        </div>
      )}
      {(clearHold || presetHold || resumed) && (
        <button
          type="button"
          class={styles.resumeWide}
          data-done={resumed ? '' : undefined}
          disabled={resumed}
          onClick={resume}
          title="End the hold (a temperature set by hand) and go back to the thermostat's own schedule"
        >
          {resumed ? '✓ Back on schedule' : 'Resume schedule'}
        </button>
      )}
      {rare.length > 0 && (
        <div class={styles.rare}>
          {rare.map((r) => (
            <button
              key={r.label}
              type="button"
              class={styles.rareTile}
              aria-expanded={open === r.label}
              onClick={() => setOpen(open === r.label ? null : r.label)}
            >
              <span>{r.label}</span>
              <strong>{r.active ? r.text(r.active) : '–'}</strong>
            </button>
          ))}
        </div>
      )}
      {opened && (
        <div class={styles.modeRow} role="group" aria-label={opened.label}>
          {opened.list.map((m) => (
            <button
              key={m}
              type="button"
              class={`${styles.modeBtn}${opened.active === m ? ` ${styles.modeActive}` : ''}`}
              aria-pressed={opened.active === m}
              onClick={() => opened.pick(m)}
            >
              {opened.text(m)}
            </button>
          ))}
        </div>
      )}
      {/* always there, blank or not, so nothing moves between taps */}
      <p
        class={`${styles.ccNote} ${styles.ccSetNote}`}
        data-pending={
          change?.stage === 'edit' || change?.stage === 'sent' || (!setNote && pendingComfort)
            ? ''
            : undefined
        }
        data-refused={change?.stage === 'refused' ? '' : undefined}
        aria-live="polite"
      >
        {note}
      </p>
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
