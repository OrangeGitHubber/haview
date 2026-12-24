import { at } from '../lib/base';
import { useEffect, useState } from 'preact/hooks';
import { settings } from '../lib/settings';
import { useEntity } from '../lib/ha/entities';
import { previewPhase, sunPhaseOf, type SunPhase } from '../lib/looks';

/** how long the old phase stays underneath while the new one fades in */
const FADE_MS = 2600;

/** The current sun phase (HA's sun.sun elevation), or the Settings preview;
    null until HA has sent the sun. */
export function useSunPhase(): SunPhase | null {
  const sun = useEntity('sun.sun').value;
  if (previewPhase.value) return previewPhase.value;
  return sun ? sunPhaseOf(sun.attributes.elevation as number | undefined) : null;
}

/**
 * The "Photo" page background: the photo uploaded for the current sun phase
 * (the copy blurred at upload time unless Blur is Off, so the device never
 * blurs anything), or a built-in sky for phases without one. A phase change
 * fades the new layer in over the old; a preset-tinted shade sits on top.
 */
export function LookBackground() {
  const s = settings.value;
  const phase = useSunPhase();
  // empty until the sun is known, so a page load shows the right phase at
  // once instead of fading in from "day"
  const [layers, setLayers] = useState<SunPhase[]>(phase ? [phase] : []);

  useEffect(() => {
    if (!phase) return;
    setLayers((l) =>
      l.length === 0 ? [phase] : l[l.length - 1] === phase ? l : [...l.slice(-1), phase],
    );
    const t = setTimeout(() => setLayers([phase]), FADE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <div class="look-bg" aria-hidden="true">
      {layers.map((p, i) => {
        const photo = s.lookPhotos[p];
        const url = photo ? (s.lookBlur === 'off' ? photo.src : photo.blur) : null;
        return (
          <div
            key={p}
            class={`look-bg-layer look-sky-${p}`}
            data-fade={i > 0 ? '' : undefined}
            style={url ? { backgroundImage: `url(${at(url)})` } : undefined}
          />
        );
      })}
      <div class="look-bg-shade" />
    </div>
  );
}
