import { useEffect, useRef } from 'preact/hooks';
import { settings } from '../lib/settings';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { previewMood } from '../lib/looks';
import { isEmptyScene, moonAge, sceneOf, sceneOfMood, type FxScene } from '../lib/weatherFx';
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
const FADE_S = 0.9;

type Drop = { x: number; y: number; len: number; v: number };
type Flake = { x: number; y: number; r: number; v: number; sway: number; ph: number };
type Star = { x: number; y: number; r: number; ph: number; sp: number };
type Cloud = { img: HTMLCanvasElement; x: number; y: number; v: number };
type Glint = { x: number; y: number; len: number; ph: number; sp: number };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function luminance(rgb: string): number {
  const m = rgb.match(/[\d.]+/g);
  if (!m || m.length < 3) return 0;
  return (0.2126 * +m[0] + 0.7152 * +m[1] + 0.0722 * +m[2]) / 255;
}

/** a soft cloud: a few overlapping round puffs */
function makeCloud(w: number, ink: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const h = Math.round(w * 0.45);
  c.width = Math.round(w);
  c.height = h;
  const g = c.getContext('2d')!;
  const puffs = 5 + Math.floor(Math.random() * 3);
  for (let i = 0; i < puffs; i++) {
    const x = w * (0.18 + (0.64 * i) / (puffs - 1)) + rnd(-w * 0.04, w * 0.04);
    const y = h * rnd(0.48, 0.62) - (i % 2) * h * 0.08;
    const r = h * rnd(0.26, 0.42);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${ink},0.55)`);
    gr.addColorStop(0.6, `rgba(${ink},0.3)`);
    gr.addColorStop(1, `rgba(${ink},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }
  return c;
}

/** a wide, soft fog bank */
function makeFog(ink: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(256, 64);
  g.scale(256, 64);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  gr.addColorStop(0, `rgba(${ink},0.55)`);
  gr.addColorStop(0.55, `rgba(${ink},0.25)`);
  gr.addColorStop(1, `rgba(${ink},0)`);
  g.fillStyle = gr;
  g.fillRect(-1, -1, 2, 2);
  return c;
}

/** the moon in today's phase, with a faint earthshine on the dark part */
function makeMoon(r: number): HTMLCanvasElement {
  const size = Math.ceil(r * 2 + 4);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const cx = size / 2;
  const disk = (ctx: CanvasRenderingContext2D, x: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.arc(x, cx, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  disk(g, cx, 'rgba(200,210,235,0.13)');
  const lit = document.createElement('canvas');
  lit.width = lit.height = size;
  const l = lit.getContext('2d')!;
  const face = l.createRadialGradient(cx - r * 0.3, cx - r * 0.3, 0, cx, cx, r);
  face.addColorStop(0, '#fbfcff');
  face.addColorStop(1, '#d9e0ee');
  disk(l, cx, face);
  l.fillStyle = 'rgba(120,130,160,0.16)';
  for (const [dx, dy, cr] of [
    [-0.3, -0.2, 0.18],
    [0.25, 0.3, 0.14],
    [0.1, -0.4, 0.1],
    [-0.15, 0.35, 0.09],
  ]) {
    l.beginPath();
    l.arc(cx + dx * r, cx + dy * r, cr * r, 0, Math.PI * 2);
    l.fill();
  }
  // shadow: a dark disk sliding across (waxing: lit on the right)
  const k = moonAge();
  const off = k < 0.5 ? -4 * r * k : 4 * r * (1 - k);
  l.globalCompositeOperation = 'destination-out';
  l.fillStyle = '#000';
  l.beginPath();
  l.arc(cx + off, cx, r * 1.02, 0, Math.PI * 2);
  l.fill();
  g.drawImage(lit, 0, 0);
  return c;
}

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
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const probe = document.createElement('span');
    probe.style.display = 'none';
    document.body.appendChild(probe);

    let W = 0;
    let H = 0;
    let light = false;
    let ink = '210,225,245'; // rain, snow, clouds on dark looks
    let cur: FxScene | null = null;
    let curKey = '';
    let fade = 0;
    let drops: Drop[] = [];
    let flakes: Flake[] = [];
    let stars: Star[] = [];
    let clouds: Cloud[] = [];
    let glints: Glint[] = [];
    let fog: HTMLCanvasElement | null = null;
    let moon: HTMLCanvasElement | null = null;
    let moonDay = '';
    let flashAt = 0;

    const readColors = () => {
      probe.style.color = 'var(--bg)';
      light = luminance(getComputedStyle(probe).color) > 0.55;
      ink = light ? '70,95,130' : '210,225,245';
    };

    const build = () => {
      const s = cur;
      drops = [];
      flakes = [];
      stars = [];
      clouds = [];
      glints = [];
      fog = null;
      if (!s) return;
      const area = (W * H) / (1280 * 720);
      for (let i = 0; i < Math.round(110 * s.rain * area); i++)
        drops.push({
          x: rnd(-0.1, 1.05) * W,
          y: rnd(0, H),
          len: rnd(0.018, 0.034) * H,
          v: rnd(1.1, 1.5) * H,
        });
      for (let i = 0; i < Math.round(90 * s.snow * area); i++)
        flakes.push({
          x: rnd(0, W),
          y: rnd(0, H),
          r: Math.max(0.8, rnd(0.0016, 0.0042) * H),
          v: rnd(0.04, 0.09) * H,
          sway: rnd(0.3, 0.9),
          ph: rnd(0, 6.28),
        });
      if (!light)
        for (let i = 0; i < Math.round(70 * s.stars * area); i++)
          stars.push({
            x: rnd(0, W),
            y: rnd(0, 0.62) * H,
            r: rnd(0.6, 1.5),
            ph: rnd(0, 6.28),
            sp: rnd(0.6, 1.8),
          });
      for (let i = 0; i < s.clouds; i++) {
        const cw = rnd(0.22, 0.36) * W;
        clouds.push({
          img: makeCloud(cw, ink),
          x: rnd(-0.2, 1) * W,
          y: rnd(0.02, 0.4) * H,
          v: rnd(0.006, 0.012) * W * s.wind,
        });
      }
      for (let i = 0; i < Math.round(28 * s.sparkle * area); i++)
        glints.push({ x: rnd(0, W), y: rnd(0, H), len: rnd(3, 7), ph: rnd(0, 6.28), sp: rnd(0.4, 1) });
      if (s.fog) fog = makeFog(ink);
      flashAt = performance.now() / 1000 + rnd(4, 10);
    };

    const resize = () => {
      const k = Math.min(1, MAX_W / window.innerWidth);
      W = Math.max(1, Math.round(window.innerWidth * k));
      H = Math.max(1, Math.round(window.innerHeight * k));
      cv.width = W;
      cv.height = H;
      moon = null;
      build();
    };

    const sunAt = () => [W * 0.88, H * 0.14] as const;

    const drawSun = (t: number, amt: number) => {
      const [cx, cy] = sunAt();
      const R = Math.min(W, H) * 0.055 * Math.sqrt(amt);
      const hot = amt > 1;
      const p = 0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / (hot ? 4 : 6));
      const glowC = hot ? '255,130,60' : '255,196,90';
      const glow = ctx.createRadialGradient(cx, cy, R * 0.5, cx, cy, R * (4.2 + 0.8 * p));
      glow.addColorStop(0, `rgba(${glowC},${0.26 + 0.12 * p})`);
      glow.addColorStop(1, `rgba(${glowC},0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(cx - R * 6, cy - R * 6, R * 12, R * 12);
      // slow-turning soft rays
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * 0.025);
      ctx.fillStyle = `rgba(${glowC},${0.06 + 0.04 * p})`;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const L = R * (i % 2 ? 2.6 : 3.4) * (1 + 0.08 * p);
        ctx.moveTo(Math.cos(a - 0.07) * R * 1.15, Math.sin(a - 0.07) * R * 1.15);
        ctx.lineTo(Math.cos(a) * L, Math.sin(a) * L);
        ctx.lineTo(Math.cos(a + 0.07) * R * 1.15, Math.sin(a + 0.07) * R * 1.15);
      }
      ctx.fill();
      ctx.restore();
      const core = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.2, 0, cx, cy, R);
      core.addColorStop(0, 'rgba(255,252,236,0.62)');
      core.addColorStop(0.7, hot ? 'rgba(255,170,70,0.55)' : 'rgba(255,214,120,0.55)');
      core.addColorStop(1, hot ? 'rgba(255,120,50,0.3)' : 'rgba(255,190,80,0.3)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawMoon = (t: number) => {
      const [cx, cy] = sunAt();
      const R = Math.min(W, H) * 0.045;
      const day = new Date().toDateString();
      if (!moon || moonDay !== day) {
        moon = makeMoon(R);
        moonDay = day;
      }
      const p = 0.5 + 0.5 * Math.sin((t * 2 * Math.PI) / 9);
      const halo = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * (3.6 + 0.5 * p));
      halo.addColorStop(0, `rgba(190,210,255,${0.13 + 0.05 * p})`);
      halo.addColorStop(1, 'rgba(190,210,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(cx - R * 5, cy - R * 5, R * 10, R * 10);
      ctx.globalAlpha = 0.72;
      ctx.drawImage(moon, cx - moon.width / 2, cy - moon.height / 2);
      ctx.globalAlpha = 1;
    };

    let last = 0;
    let prev = 0;
    let raf = 0;
    const frame = (now: number) => {
      raf = 0;
      const t = now / 1000;
      const falling = drops.length + flakes.length > 0;
      const minDt = 1 / (falling ? 30 : 15);
      if (t - last < minDt * 0.92 && !still) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = Math.min(0.1, prev ? t - prev : 0);
      prev = t;
      last = t;

      // cross-fade between scenes via the canvas opacity
      const w = want.current;
      const key = w ? JSON.stringify(w) : '';
      if (key !== curKey) {
        fade = Math.max(0, fade - dt / FADE_S);
        if (fade === 0 || !cur || still) {
          cur = w;
          curKey = key;
          build();
        }
      } else if (cur) fade = still ? 1 : Math.min(1, fade + dt / FADE_S);
      cv.style.opacity = String(fade);

      ctx.clearRect(0, 0, W, H);
      const s = cur;
      if (s) {
        for (const st of stars) {
          ctx.fillStyle = `rgba(235,240,255,${0.25 + 0.4 * (0.5 + 0.5 * Math.sin(t * st.sp + st.ph))})`;
          ctx.fillRect(st.x, st.y, st.r, st.r);
        }
        if (s.sun) drawSun(t, s.sun);
        if (s.moon) drawMoon(t);
        for (const c of clouds) {
          c.x += c.v * dt;
          if (c.x > W) c.x = -c.img.width;
          ctx.globalAlpha = light ? 0.32 : 0.42;
          ctx.drawImage(c.img, c.x, c.y);
        }
        ctx.globalAlpha = 1;
        if (fog) {
          for (let i = 0; i < 3; i++) {
            const y = H * (0.45 + i * 0.18);
            const x = Math.sin(t * 0.05 + i * 2) * W * 0.12 - W * 0.3;
            ctx.globalAlpha = (light ? 0.45 : 0.32) * s.fog;
            ctx.drawImage(fog, x, y - H * 0.18, W * 1.6, H * 0.36);
          }
          ctx.globalAlpha = 1;
        }
        if (drops.length) {
          const slant = 0.16;
          ctx.strokeStyle = `rgba(${ink},${light ? 0.34 : 0.3})`;
          ctx.lineWidth = s.hail ? 1.6 : 1;
          ctx.lineCap = 'round';
          ctx.beginPath();
          for (const d of drops) {
            d.y += d.v * dt;
            d.x += d.v * dt * slant;
            if (d.y - d.len > H) {
              d.y = -rnd(0, H * 0.2);
              d.x = rnd(-0.1, 1.05) * W;
            }
            const len = s.hail ? d.len * 0.25 : d.len;
            ctx.moveTo(d.x, d.y);
            ctx.lineTo(d.x - len * slant, d.y - len);
          }
          ctx.stroke();
        }
        if (flakes.length) {
          ctx.fillStyle = light ? 'rgba(90,125,170,0.5)' : 'rgba(245,248,255,0.72)';
          ctx.beginPath();
          for (const f of flakes) {
            f.y += f.v * dt;
            f.x += Math.sin(t * f.sway + f.ph) * f.r * 6 * dt;
            if (f.y - f.r > H) {
              f.y = -f.r;
              f.x = rnd(0, W);
            }
            ctx.moveTo(f.x + f.r, f.y);
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        if (glints.length) {
          ctx.lineWidth = 1;
          for (const g of glints) {
            const a = Math.pow(Math.max(0, Math.sin(t * g.sp + g.ph)), 8);
            if (a < 0.02) continue;
            ctx.strokeStyle = light ? `rgba(60,130,210,${a * 0.7})` : `rgba(220,245,255,${a * 0.85})`;
            ctx.beginPath();
            ctx.moveTo(g.x - g.len, g.y);
            ctx.lineTo(g.x + g.len, g.y);
            ctx.moveTo(g.x, g.y - g.len);
            ctx.lineTo(g.x, g.y + g.len);
            ctx.stroke();
          }
        }
        if (s.lightning && !still) {
          // a distant flash, sometimes with a flicker after it
          const since = t - flashAt;
          let a = 0;
          if (since >= 0) a = Math.max(0, 0.16 - since * 0.5);
          if (since >= 0.22) a = Math.max(a, 0.11 - (since - 0.22) * 0.4);
          if (since > 1) flashAt = t + rnd(7, 18);
          if (a > 0) {
            ctx.fillStyle = `rgba(225,230,255,${a})`;
            ctx.fillRect(0, 0, W, H);
          }
        }
      }
      // keep going while something shows or a fade is running
      if (!still && (cur || want.current)) raf = requestAnimationFrame(frame);
      else if (still && key !== curKey) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    };
    kick.current = () => {
      prev = 0;
      start();
    };
    const vis = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else kick.current();
    };
    const mo = new MutationObserver(() => {
      readColors();
      build();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-look', 'data-theme', 'data-mode'],
    });
    readColors();
    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', vis);
    start();
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      probe.remove();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', vis);
      kick.current = () => {};
    };
  }, []);

  return <canvas ref={ref} class="weather-fx" aria-hidden="true" />;
}
