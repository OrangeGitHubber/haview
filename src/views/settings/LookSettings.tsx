import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren, FunctionComponent } from 'preact';
import { settings, updateSettings } from '../../lib/settings';
import { LOOKS, SUN_PHASES, previewPhase, type LookId, type SunPhase } from '../../lib/looks';
import { deleteMedia, preparePhoto, uploadMedia } from '../../lib/lookPhotos';
import { useSunPhase } from '../../components/LookBackground';
import { showToast } from '../../components/Toast';
import { HeaderOptionsDialog } from '../../components/HeaderOptionsDialog';
import { WeatherLookRows } from './WeatherLookSettings';
import styles from './settings.module.css';

type RowProps = { label: string; hint?: string; children: ComponentChildren };

/** Blur as one choice: the background copy (upload-time) plus live glass cards */
type BlurLevel = 'off' | 'bg' | 'cards';

/**
 * Appearance → Look, Background, Photos and Blur (look refresh, phase 1).
 * All of it is part of the profile, so the kiosk and a phone can differ.
 */
export function LookRows({ Row }: { Row: FunctionComponent<RowProps> }) {
  const s = settings.value;
  const now = useSunPhase();
  const [busy, setBusy] = useState<SunPhase | null>(null);
  const [headerOpts, setHeaderOpts] = useState(false);
  // a preview is only for while you are here
  useEffect(() => () => void (previewPhase.value = null), []);
  const blur: BlurLevel = s.cardStyle === 'glass' ? 'cards' : s.lookBlur === 'off' ? 'off' : 'bg';

  const pickLook = (id: LookId) => {
    const def = LOOKS.find((l) => l.id === id)!;
    // the preset's own accent and titles; the background follows its suggestion
    updateSettings({ look: id, lookBg: def.suggestBg, accentColor: '', titleColor: '' });
  };

  const setBlur = (v: BlurLevel) =>
    updateSettings({ lookBlur: v === 'off' ? 'off' : 'bg', cardStyle: v === 'cards' ? 'glass' : 'solid' });

  const upload = async (phase: SunPhase, file: File) => {
    setBusy(phase);
    try {
      const { sharp, blur: blurred } = await preparePhoto(file);
      const src = await uploadMedia(sharp);
      const blurUrl = await uploadMedia(blurred);
      const old = settings.value.lookPhotos[phase];
      updateSettings({ lookPhotos: { ...settings.value.lookPhotos, [phase]: { src, blur: blurUrl } } });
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

  return (
    <>
      <Row
        label="Look"
        hint={
          s.weatherLook.on
            ? 'Following the weather (below); this look is used while the weather is unknown'
            : 'Classic is the original look'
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
      <WeatherLookRows Row={Row} />
      <Row label="Background" hint="Pages with their own background keep it">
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
          hint="Follows Home Assistant's blue hour, the same as the outside lights. A phase without a photo shows a sky."
        >
          <div class={styles.photoRow}>
            {SUN_PHASES.map(({ id, label }) => {
              const p = s.lookPhotos[id];
              const previewing = previewPhase.value === id;
              return (
                <div key={id} class={`${styles.photoSlot}${previewing ? ` ${styles.photoPreviewing}` : ''}`}>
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
      <Row
        label="Blur"
        hint={
          blur === 'cards'
            ? 'Live frosted cards use the GPU: check it stays smooth on a Raspberry Pi'
            : 'Background only is free: the photo is blurred once, when uploaded'
        }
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
        hint="Cards tint by state: accent colour on, green locked, red open, orange heating, blue cooling, purple playing, yellow motion"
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
      <Row label="Navigation" hint="Sidebar on the left, or a floating dock at the bottom of the screen">
        <div class={styles.modeRow}>
          {(
            [
              ['sidebar', 'Sidebar'],
              ['dock', 'Floating dock'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${styles.modeBtn}${s.navStyle === v ? ` ${styles.modeActive}` : ''}`}
              onClick={() => updateSettings({ navStyle: v })}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Page header" hint="Greeting, big clock, date, weather and house status above the page. Tap a pill for the list behind it, tap the clock for the weather. The alert ribbon's rules can move here too.">
        <div class={styles.modeRow}>
          {(
            [
              ['off', 'Off'],
              ['main', 'Main page'],
              ['all', 'All pages'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              class={`${styles.modeBtn}${s.pageHeader === v ? ` ${styles.modeActive}` : ''}`}
              onClick={() => updateSettings({ pageHeader: v })}
            >
              {label}
            </button>
          ))}
          <button class={styles.modeBtn} onClick={() => setHeaderOpts(true)}>
            Pills, alerts & weather…
          </button>
        </div>
        {headerOpts && <HeaderOptionsDialog onClose={() => setHeaderOpts(false)} />}
      </Row>
    </>
  );
}
