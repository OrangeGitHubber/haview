import { useEffect, useRef } from 'preact/hooks';
import { settings } from '../lib/settings';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { previewMood } from '../lib/looks';
import { isEmptyScene, sceneOf, sceneOfMood, type FxScene } from '../lib/weatherFx';
import { runFx } from '../lib/fxEngine';
import { weatherLookEntity } from './WeatherLook';

/**
 * Settings → Background & weather → Weather effects: a quiet animated layer behind the
 * cards that shows the current weather — falling rain or snow, a glowing,
 * pulsing sun by day, the moon (in its real phase) and twinkling stars at
 * night, drifting clouds, fog banks, far-off lightning, frost glints.
 *
 * Kept cheap for the kitchen Pi: one canvas at most 1280 px wide that CSS
 * stretches over the screen, 30 fps only while something falls (15 fps
 * otherwise), paused when the tab is hidden or the screensaver covers it,
 * cloud and fog shapes pre-drawn once, and glass cards drop their live blur
 * while it runs (html[data-fx], like the aurora background).
 */

/** the scene to draw now, or null when effects are off or nothing to show */
export function useFxScene(): FxScene | null {
  const s = settings.value;
  const w = s.weatherLook;
  const all = useEntitiesByDomain('weather').value;
  const ent = useEntity(weatherLookEntity() || all[0]?.entity_id || '').value;
  const sun = useEntity('sun.sun').value;
  if (!w.effects) return null;
  const pm = previewMood.value;
  if (pm) return sceneOfMood(pm);
  if (!ent) return null;
  const temp = Number(ent.attributes.temperature);
  const scene = sceneOf(
    ent.state,
    sun ? sun.state === 'below_horizon' : false,
    Number.isFinite(temp) ? temp : undefined,
    w.coldBelow,
    w.hotAbove,
  );
  return isEmptyScene(scene) ? null : scene;
}

const MAX_W = 1280;

export function WeatherEffects({ paused }: { paused: boolean }) {
  const scene = useFxScene();
  const ref = useRef<HTMLCanvasElement>(null);
  const want = useRef<FxScene | null>(scene);
  want.current = paused ? null : scene;
  const kick = useRef<() => void>(() => {});

  // glass cards skip their live blur while the layer runs (Pi)
  const on = !!scene && !paused;
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.dataset.fx = '';
    else delete root.dataset.fx;
    kick.current();
    return () => void delete root.dataset.fx;
  }, [on, scene && JSON.stringify(scene)]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const fx = runFx(cv, {
      want: () => want.current,
      size: () => {
        const k = Math.min(1, MAX_W / window.innerWidth);
        return { w: window.innerWidth * k, h: window.innerHeight * k };
      },
      onResize: (cb) => {
        window.addEventListener('resize', cb);
        return () => window.removeEventListener('resize', cb);
      },
    });
    kick.current = fx.kick;
    return () => {
      fx.stop();
      kick.current = () => {};
    };
  }, []);

  return <canvas ref={ref} class="weather-fx" aria-hidden="true" />;
}
