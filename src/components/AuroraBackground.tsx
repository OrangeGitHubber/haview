import { useEffect, useRef } from 'preact/hooks';

/**
 * The animated "aurora" page background, drawn on a small canvas that CSS
 * stretches over the screen. The blobs are soft, so a 480 px wide canvas
 * looks the same as a full-size one, and it is redrawn only ~8 times a
 * second (the drift is very slow, well under a pixel per frame at 60 fps).
 *
 * Measured on the kitchen Pi 5 at 2560×1440 (2026-12-09): the old CSS
 * version (two huge transformed gradient layers at 60 fps) used ~26–36 % of
 * the Pi and dropped glass-card pages to ~7 fps, because every frame of a
 * moving background also re-blurs every glass card.
 */

const W = 480;
const H = 270;
const FPS = 8;

/** [x, y, radius x, radius y (fractions of the canvas), colour, alpha,
    drift period s, phase] — the blobs of the original CSS version */
type Blob = [number, number, number, number, string, number, number, number];

function resolveColor(probe: HTMLElement, css: string): string {
  probe.style.color = css;
  return getComputedStyle(probe).color || '#000';
}

/** rgb()/rgba() string with a new alpha */
function withAlpha(rgb: string, a: number): string {
  const m = rgb.match(/[\d.]+/g);
  if (!m || m.length < 3) return `rgba(0,0,0,${a})`;
  return `rgba(${m[0]},${m[1]},${m[2]},${a})`;
}

export function AuroraBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const probe = document.createElement('span');
    probe.style.display = 'none';
    document.body.appendChild(probe);

    let accent = '';
    let bg = '';
    let blobs: Blob[] = [];
    const readColors = () => {
      accent = resolveColor(probe, 'var(--accent)');
      bg = resolveColor(probe, 'var(--bg)');
      // the original CSS layers were 160 % (and 198 %) of the screen; these
      // are their blobs mapped to screen fractions
      blobs = [
        [0.02, 0.084, 0.64, 0.736, accent, 0.8, 52, 0],
        [1.012, -0.012, 0.608, 0.704, 'rgb(138,108,255)', 0.62, 52, 1.3],
        [0.852, 1.044, 0.736, 0.832, 'rgb(34,184,166)', 0.52, 52, 2.1],
        [0.404, 0.724, 0.672, 0.768, 'rgb(255,95,126)', 0.38, 52, 0.7],
        [0.857, 0.103, 0.675, 0.794, 'rgb(255,180,74)', 0.44, 68, 3.3],
        [0.024, 1.016, 0.794, 0.913, accent, 0.44, 68, 4.2],
      ];
    };
    readColors();
    // the look, theme or accent can change while the page is open
    const mo = new MutationObserver(readColors);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-look', 'data-theme', 'data-mode', 'style'],
    });

    const draw = (t: number) => {
      ctx.globalCompositeOperation = 'source-over';
      // lifted base: 120 % × 110 % ellipse of the 160 % layer, fading out at 72 %
      const base = ctx.createRadialGradient(W * 0.5, H * 0.116, 0, W * 0.5, H * 0.116, W * 1.38);
      base.addColorStop(0, withAlpha(accent, 0.14));
      base.addColorStop(1, withAlpha(accent, 0));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, W, H);
      for (const [x, y, rx, ry, color, a, period, phase] of blobs) {
        const k = (2 * Math.PI * t) / period + phase;
        // slow drift and breathing, about the CSS version's ±3 % / ±5 %
        const cx = (x + 0.04 * Math.sin(k)) * W;
        const cy = (y + 0.03 * Math.cos(k * 0.8)) * H;
        const s = 1 + 0.06 * Math.sin(k * 0.6);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(rx * W * s, ry * H * s);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, withAlpha(color, a));
        g.addColorStop(0.66, withAlpha(color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
    };

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t0 = performance.now();
    draw(0);
    let timer: number | undefined;
    const start = () => {
      if (still || timer !== undefined) return;
      timer = window.setInterval(() => draw((performance.now() - t0) / 1000), 1000 / FPS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const vis = () => (document.hidden ? stop() : start());
    document.addEventListener('visibilitychange', vis);
    start();
    return () => {
      stop();
      mo.disconnect();
      probe.remove();
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  return <canvas ref={ref} class="page-aurora" width={W} height={H} aria-hidden="true" />;
}
