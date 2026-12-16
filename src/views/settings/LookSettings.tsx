import { useEffect, useState } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { settings, updateSettings } from '../../lib/settings';
import { LOOKS, SUN_PHASES, previewPhase, type LookId, type SunPhase } from '../../lib/looks';
import { deleteMedia, preparePhoto, uploadMedia } from '../../lib/lookPhotos';
import { useSunPhase } from '../../components/LookBackground';
import { showToast } from '../../components/Toast';
import { WeatherLookRows } from './WeatherLookSettings';
import styles from './settings.module.css';

import type { SettingsRowProps as RowProps } from '../../plugins/types';

/** Blur as one choice: the background copy (upload-time) plus live glass cards */
type BlurLevel = 'off' | 'bg' | 'cards';

/**
 * Settings → Look (part 'look': preset, blur, state colours) and
 * Settings → Background & weather (part 'background': background, photos,
 * follow the weather, effects). All of it is part of the profile, so the
 * kiosk and a phone can differ.
 */
export function LookRows({
  Row,
  part,
}: {
  Row: FunctionComponent<RowProps>;
  part: 'look' | 'cards' | 'background';
}) {
  const s = settings.value;
  const now = useSunPhase();
  const [busy, setBusy] = useState<SunPhase | null>(null);
  // a preview is only for while you are here
  useEffect(() => () => void (previewPhase.value = null), []);
  const blur: BlurLevel = s.cardStyle === 'glass' ? 'cards' : s.lookBlur === 'off' ? 'off' : 'bg';

  const pickLook = (id: LookId) => {
    const def = LOOKS.find((l) => l.id === id)!;
    // the preset's own accent and titles; the background follows its suggestion
    updateSettings({
      look: id,
      lookBg: def.suggestBg,
      accentColor: '',
      titleColor: '',
    });
  };

  const setBlur = (v: BlurLevel) =>
    updateSettings({
      lookBlur: v === 'off' ? 'off' : 'bg',
      cardStyle: v === 'cards' ? 'glass' : 'solid',
    });

  const upload = async (phase: SunPhase, file: File) => {
    setBusy(phase);
    try {
      const { sharp, blur: blurred } = await preparePhoto(file);
      const src = await uploadMedia(sharp);
      const blurUrl = await uploadMedia(blurred);
      const old = settings.value.lookPhotos[phase];
      updateSettings({
        lookPhotos: {
          ...settings.value.lookPhotos,
          [phase]: { src, blur: blurUrl },
        },
      });
      if (old) {
        void deleteMedia(old.src);
        void deleteMedia(old.blur);
      }
      previewPhase.value = phase;
    } catch (e) {
      showToast({ message: (e as Error).message, duration: 8000 });
    } finally {
      setBusy(null);
    }
  };

  const remove = (phase: SunPhase) => {
    const old = s.lookPhotos[phase];
    const next = { ...s.lookPhotos };
    delete next[phase];
    updateSettings({ lookPhotos: next });
    if (old) {
      void deleteMedia(old.src);
      void deleteMedia(old.blur);
    }
  };

  if (part === 'look')
    return (
      <>
        <Row
          label="Look"
          note={s.weatherLook.on ? 'Following the weather' : undefined}
          hint={
            s.weatherLook.on
              ? 'The colours of the whole dashboard. Follow the weather is on (Background & weather), so the look changes with the weather; the one picked here is used while the weather is unknown.'
              : 'The colours of the whole dashboard. Classic is the original look. To change the look with the weather, see Background & weather.'
          }
        >
          <div class={styles.lookRow}>
            {LOOKS.map((l) => (
              <button
                key={l.id}
                class={`${styles.lookBtn}${s.look === l.id ? ` ${styles.lookActive}` : ''}`}
                onClick={() => pickLook(l.id)}
                aria-pressed={s.look === l.id}
              >
                <span class={styles.lookPreview} style={{ background: l.bg }} aria-hidden="true">
                  <span class={styles.lookCard} style={{ background: l.card }} />
                  <span class={styles.lookDot} style={{ background: l.accent }} />
                </span>
                {l.name}
              </button>
            ))}
          </div>
        </Row>
      </>
    );
  if (part === 'cards')
    return (
      <>
        <Row
          label="Blur"
          hint="Background only: the background photo is blurred once, when it is uploaded, so it costs nothing. Background + cards: the cards are frosted glass too, which keeps the graphics chip busy; check it stays smooth on a Raspberry Pi."

        >
          <div class={styles.modeRow}>
            {(
              [
                ['off', 'Off'],
                ['bg', 'Background only'],
                ['cards', 'Background + cards'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                class={`${styles.modeBtn}${blur === v ? ` ${styles.modeActive}` : ''}`}
                onClick={() => setBlur(v)}
              >
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row
          label="State colours"
          hint="Cards take a tint from their state: the accent colour when on, green when locked, red when open, orange heating, blue cooling, purple playing, yellow motion. Soft is a light wash, Strong a full colour."
        >
          <div class={styles.modeRow}>
            {(
              [
                ['off', 'Off'],
                ['soft', 'Soft'],
                ['strong', 'Strong'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                class={`${styles.modeBtn}${s.stateCards === v ? ` ${styles.modeActive}` : ''}`}
                onClick={() => updateSettings({ stateCards: v })}
              >
                {label}
              </button>
            ))}
          </div>
        </Row>
      </>
    );
  return (
    <>
      <Row
        label="Background"
        hint="The background behind every page: a flat colour from the look, or your own photo for each part of the day. A page with its own background (✎ → Page…) keeps it."
      >
        <div class={styles.modeRow}>
          {(
            [
              ['flat', 'Flat colour'],
              ['photo', 'Photo by sun phase'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${styles.modeBtn}${s.lookBg === v ? ` ${styles.modeActive}` : ''}`}
              onClick={() => updateSettings({ lookBg: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>
      {s.lookBg === 'photo' && (
        <Row
          label="Photos"
          hint="One photo per part of the day, switched by Home Assistant's blue hour, the same as the outside lights. Tap a photo to preview it. A part of the day without a photo shows a painted sky."
        >
          <div class={styles.photoRow}>
            {SUN_PHASES.map(({ id, label }) => {
              const p = s.lookPhotos[id];
              const previewing = previewPhase.value === id;
              return (
                <div
                  key={id}
                  class={`${styles.photoSlot}${previewing ? ` ${styles.photoPreviewing}` : ''}`}
                >
                  <button
                    class={`${styles.photoThumb} look-sky-${id}`}
                    style={p ? { backgroundImage: `url(${p.src})` } : undefined}
                    onClick={() => (previewPhase.value = previewing ? null : id)}
                    title={previewing ? 'Stop previewing' : `Preview ${label.toLowerCase()}`}
                  >
                    <span class={styles.photoLabel}>
                      {label}
                      {now === id && !previewPhase.value ? ' · now' : ''}
                      {previewing ? ' · preview' : ''}
                    </span>
                  </button>
                  <div class={styles.photoBtns}>
                    <label class={styles.modeBtn}>
                      {busy === id ? 'Uploading…' : p ? 'Replace' : 'Upload'}
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        disabled={busy !== null}
                        onChange={(e) => {
                          const input = e.target as HTMLInputElement;
                          const f = input.files?.[0];
                          input.value = '';
                          if (f) void upload(id, f);
                        }}
                      />
                    </label>
                    {p && (
                      <button class={styles.modeBtn} onClick={() => remove(id)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Row>
      )}
      <WeatherLookRows Row={Row} />
    </>
  );
}
