import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Modal } from './Modal';
import { settings, type HeaderWeather } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { useForecast } from '../views/main/weather/useForecast';
import { conditionIcon, conditionLabel } from '../views/main/weather/weatherIcons';
import { useElementSize } from '../lib/useElementSize';
import { fmtDate, fmtTime } from '../lib/datetime';
import { fontScaleOf } from '../lib/fontSizePresets';
import { sceneOf, type FxScene } from '../lib/weatherFx';
import { runFx } from '../lib/fxEngine';
import type { ForecastItem } from '../lib/ha/forecast';
import { freezeText, freezingAt, freezingDays } from '../lib/freeze';
import { MdiIcon } from './MdiIcon';
import styles from './pageHeader.module.css';
import s from './weatherPopup.module.css';

const SUPPORTS_DAILY = 1;
const SUPPORTS_HOURLY = 2;

const DEFAULTS = { forecastDays: 5, fontScale: 100, liveSky: true, hourlyCurve: true };

/**
 * The weather popup's settings: its own (Settings → Header), else the first
 * weather card on any page, so it matches the card already set up.
 */
export function headerWeatherOf(): HeaderWeather {
  const st = settings.value;
  if (st.header.weather) return st.header.weather;
  for (const p of st.pages)
    for (const el of p.elements ?? []) {
      if (el.type !== 'weather') continue;
      const o = el.options ?? {};
      return {
        ...DEFAULTS,
        entityId: typeof o.entityId === 'string' ? o.entityId : '',
        forecastDays: typeof o.forecastDays === 'number' ? o.forecastDays : 5,
        fontScale: typeof o.fontScale === 'number' ? o.fontScale : 100,
      };
    }
  return { ...DEFAULTS, entityId: '' };
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const fmt = (n: number | undefined) => (n === undefined ? '–' : Math.round(n).toString());
const dateOf = (v: unknown): Date | undefined => {
  if (typeof v !== 'string') return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
};
const clockOf = (d: Date | undefined) =>
  d ? fmtTime(d, { hour: 'numeric', minute: '2-digit' }) : '–';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (deg: number | undefined) =>
  deg === undefined ? '' : COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

function uvLabel(uv: number): string {
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

type Sky = [string, string, string];

/** the hero's sky colours: condition, day or night, and a warm glow around
    sunrise and sunset when the sky is clear enough to show it */
function skyOf(condition: string, night: boolean, elevation: number | undefined): Sky {
  const clearish = ['sunny', 'clear-night', 'partlycloudy'].includes(condition);
  if (clearish && elevation !== undefined && elevation > -5 && elevation < 6)
    return ['#1e1b4b', '#9d174d', '#f59e0b'];
  switch (condition) {
    case 'sunny':
    case 'clear-night':
      return night ? ['#020617', '#0b1a3a', '#1e3a5f'] : ['#1d4ed8', '#3b82f6', '#93c5fd'];
    case 'partlycloudy':
      return night ? ['#0b1220', '#13254a', '#334155'] : ['#1e3a8a', '#2563eb', '#7dd3fc'];
    case 'windy':
    case 'windy-variant':
      return night ? ['#0b1220', '#1e293b', '#334155'] : ['#1e40af', '#3b82f6', '#a5b4fc'];
    case 'rainy':
    case 'pouring':
      return night ? ['#0b1220', '#1e293b', '#334155'] : ['#1e293b', '#334155', '#64748b'];
    case 'lightning':
    case 'lightning-rainy':
      return ['#0f172a', '#1e1b4b', '#3f3f46'];
    case 'snowy':
    case 'snowy-rainy':
    case 'hail':
      return night ? ['#0f172a', '#1e293b', '#475569'] : ['#334155', '#64748b', '#a8b8cc'];
    case 'fog':
      return night ? ['#111827', '#1f2937', '#374151'] : ['#374151', '#6b7280', '#9ca3af'];
    case 'exceptional':
      return ['#7c2d12', '#b45309', '#f59e0b'];
    default:
      return night ? ['#0f172a', '#1e293b', '#334155'] : ['#334155', '#475569', '#94a3b8'];
  }
}

/** the background effects' animation, drawn inside the hero */
function LiveSky({ scene }: { scene: FxScene }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const want = useRef<FxScene | null>(scene);
  want.current = scene;
  const kick = useRef<() => void>(() => {});
  const key = JSON.stringify(scene);
  useEffect(() => kick.current(), [key]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const fx = runFx(cv, {
      want: () => want.current,
      size: () => {
        const w = cv.clientWidth || 1;
        const k = Math.min(1, 1280 / w);
        return { w: w * k, h: (cv.clientHeight || 1) * k };
      },
      onResize: (cb) => {
        const ro = new ResizeObserver(cb);
        ro.observe(cv);
        return () => ro.disconnect();
      },
      // a wide, short box: scale the sun and drops from its width
      ref: (w, h) => Math.max(h, w * 0.6),
      sunAt: [0.6, 0.22],
      density: 2.4,
      dark: true,
    });
    kick.current = fx.kick;
    return () => {
      fx.stop();
      kick.current = () => {};
    };
  }, []);

  return <canvas ref={ref} class={s.canvas} aria-hidden="true" />;
}

/** dark at `at`? From now and the next sunrise and sunset, so good for a day ahead */
function nightAt(at: Date, dark: boolean, rising?: Date, setting?: Date): boolean {
  if (!rising || !setting) return dark;
  return dark ? at < rising || at >= setting : at >= setting && at < rising;
}

/** within half an hour of sunrise or sunset */
const nearSun = (at: Date, ...suns: (Date | undefined)[]) =>
  suns.some((x) => x && Math.abs(x.getTime() - at.getTime()) <= 30 * 60_000);

function hourText(d: Date, i: number): string {
  if (i === 0 && Math.abs(d.getTime() - Date.now()) < 3600_000) return 'Now';
  return fmtTime(d, { hour: 'numeric' });
}

/** how many hours fit the width (in ems) */
const hoursFor = (w: number, fontPx: number) => {
  const ems = w / fontPx;
  return ems < 30 ? 6 : ems < 46 ? 8 : 12;
};

/**
 * The next hours as a smooth temperature curve (now, the high and the low in
 * bold) with a lane of rain-chance boxes under it and a dashed line at
 * sunrise or sunset. Drawn in 1/16 em units so it follows the text size.
 * Sliding a finger along it (or the arrow keys) picks an hour, which the top
 * of the popup then shows; the first hour is now.
 */
function HourlyCurve({
  items,
  marks,
  picked,
  onPick,
}: {
  items: ForecastItem[];
  marks: { at: Date; label: string; color: string }[];
  /** datetime of the picked hour, '' = now */
  picked: string;
  onPick: (datetime: string) => void;
}) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const [fontPx, setFontPx] = useState(16);
  const box = useRef<HTMLDivElement | null>(null);
  // every render: the popup's fit-to-screen scale changes the font size too
  useLayoutEffect(() => {
    if (box.current) setFontPx(parseFloat(getComputedStyle(box.current).fontSize) || 16);
  });

  const n = Math.min(items.length, hoursFor(size.width || 900, fontPx));
  const hrs = items.slice(0, n);
  const temps = hrs.map((h) => num(h.temperature));
  const known = temps.filter((t): t is number => t !== undefined);
  const hasRain = hrs.some((h) => h.precipitation_probability !== undefined);

  const k = fontPx / 16;
  const W = Math.max(1, (size.width || 900) / k);
  const top = 34;
  const bot = 96;
  const rb = hasRain ? 146 : bot + 6;
  const H = rb + 4;
  const cw = W / Math.max(1, n);
  const X = (i: number) => cw * i + cw / 2;
  const lo = Math.min(...known) - 2;
  const hi = Math.max(...known) + 2;
  const Y = (v: number) => bot - ((v - lo) / Math.max(1, hi - lo)) * (bot - top);
  const pts = temps.map((t, i) => (t === undefined ? null : ([X(i), Y(t)] as const)));
  const line = pts.filter((p): p is readonly [number, number] => !!p);
  let d = '';
  line.forEach(([x, y], i) => {
    if (i === 0) {
      d = `M${x},${y}`;
      return;
    }
    const [x0, y0] = line[i - 1];
    const m = (x0 + x) / 2;
    d += ` C${m},${y0} ${m},${y} ${x},${y}`;
  });
  const hiI = known.length ? temps.indexOf(Math.max(...known)) : -1;
  const loI = known.length ? temps.lastIndexOf(Math.min(...known)) : -1;
  const t0 = dateOf(hrs[0]?.datetime)?.getTime() ?? Date.now();
  const markX = (at: Date) => X(0) + ((at.getTime() - t0) / 3600_000) * cw;
  const boxW = Math.min(32, cw * 0.62);

  // the picked hour can scroll out of the forecast: then it is now again
  const sel = Math.max(0, picked ? hrs.findIndex((h) => h.datetime === picked) : 0);
  const pick = (i: number) => {
    const at = Math.max(0, Math.min(n - 1, i));
    onPick(at === 0 ? '' : hrs[at].datetime);
  };
  const slide = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (r.width > 0) pick(Math.floor(((e.clientX - r.left) / r.width) * n));
  };
  const keys = (e: KeyboardEvent) => {
    const to = { ArrowRight: sel + 1, ArrowUp: sel + 1, ArrowLeft: sel - 1, ArrowDown: sel - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(to);
  };
  const selAt = dateOf(hrs[sel]?.datetime);

  return (
    <div
      ref={(el) => {
        box.current = el;
        (ref as (el: HTMLDivElement | null) => void)(el);
      }}
      class={s.curve}
      role="slider"
      tabIndex={0}
      aria-label="Hour shown at the top"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, n - 1)}
      aria-valuenow={sel}
      aria-valuetext={`${selAt ? hourText(selAt, sel) : ''}, ${fmt(temps[sel])} degrees`}
      onKeyDown={keys}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        slide(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) slide(e);
      }}
    >
      {line.length > 1 && (
        <svg viewBox={`0 0 ${W} ${H}`} class={s.curveSvg} aria-hidden="true">
          <defs>
            <linearGradient id="wxCurveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#f59e0b" stop-opacity="0.38" />
              <stop offset="1" stop-color="#f59e0b" stop-opacity="0" />
            </linearGradient>
          </defs>
          {hasRain &&
            hrs.map((h, i) => {
              const r = Math.max(0, Math.min(100, num(h.precipitation_probability) ?? 0));
              return (
                <g key={h.datetime}>
                  <rect
                    class={s.rainBg}
                    x={X(i) - boxW / 2}
                    y={rb - 28}
                    width={boxW}
                    height={28}
                    rx={4}
                  />
                  {r > 0 && (
                    <rect
                      class={s.rainFill}
                      x={X(i) - boxW / 2}
                      y={rb - r * 0.28}
                      width={boxW}
                      height={r * 0.28}
                      rx={4}
                    />
                  )}
                  {r >= 20 && (
                    <text class={s.rainText} x={X(i)} y={rb - 9} text-anchor="middle">
                      {Math.round(r)}%
                    </text>
                  )}
                </g>
              );
            })}
          <path
            d={`${d} L${line[line.length - 1][0]},${bot + 2} L${line[0][0]},${bot + 2}Z`}
            fill="url(#wxCurveFill)"
          />
          <path d={d} class={s.curveLine} />
          {marks.map((m) => {
            const x = markX(m.at);
            if (x < X(0) || x > X(n - 1)) return null;
            const flip = x > W - 120;
            return (
              <g key={m.label}>
                <line x1={x} y1={14} x2={x} y2={rb} stroke={m.color} stroke-dasharray="4 4" />
                <text
                  x={flip ? x - 6 : x + 6}
                  y={11}
                  class={s.markText}
                  fill={m.color}
                  text-anchor={flip ? 'end' : 'start'}
                >
                  {m.label}
                </text>
              </g>
            );
          })}
          {sel > 0 && <line x1={X(sel)} y1={14} x2={X(sel)} y2={rb} class={s.pickLine} />}
          {pts[sel] && <circle cx={pts[sel]![0]} cy={pts[sel]![1]} r={sel > 0 ? 8 : 6} class={s.nowDot} />}
          {pts.map((p, i) =>
            p ? (
              <text
                key={i}
                x={p[0]}
                y={p[1] - 12}
                text-anchor="middle"
                class={i === sel || i === hiI || i === loI ? s.tempStrong : s.tempText}
              >
                {fmt(temps[i])}°
              </text>
            ) : null,
          )}
        </svg>
      )}
      <div class={s.hourGrid} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
        {hrs.map((h, i) => {
          const at = dateOf(h.datetime);
          return (
            <div key={h.datetime} class={s.hourCell}>
              <span class={s.hourIcon}>{conditionIcon(h.condition, 24)}</span>
              <span class={i === sel ? s.hourNow : s.hourLabel}>{at ? hourText(at, i) : ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** curve off: the hours as a plain row */
function HourlyRow({ items }: { items: ForecastItem[] }) {
  const { ref, size } = useElementSize<HTMLDivElement>();
  const n = Math.min(items.length, hoursFor(size.width || 900, 16));
  return (
    <div ref={ref} class={s.hourGrid} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
      {items.slice(0, n).map((h, i) => {
        const at = dateOf(h.datetime);
        const r = num(h.precipitation_probability) ?? 0;
        return (
          <div key={h.datetime} class={s.hourCell}>
            <span class={i === 0 ? s.hourNow : s.hourLabel}>{at ? hourText(at, i) : ''}</span>
            <span class={s.hourIcon}>{conditionIcon(h.condition, 24)}</span>
            <span class={s.hourTemp}>{fmt(num(h.temperature))}°</span>
            <span class={s.rainPct}>{r >= 20 ? `💧${Math.round(r)}%` : ' '}</span>
          </div>
        );
      })}
    </div>
  );
}

/** each day's low → high as a bar on one scale for the week; a dot marks now */
function DailyRanges({
  days,
  now,
  freezing,
}: {
  days: ForecastItem[];
  now: number | undefined;
  /** at or below this the day's low is marked as a freeze */
  freezing: number;
}) {
  const lows = days.map((d) => num(d.templow) ?? num(d.temperature));
  const highs = days.map((d) => num(d.temperature));
  const all = [...lows, ...highs].filter((v): v is number => v !== undefined);
  if (!all.length) return null;
  const mn = Math.min(...all);
  const mx = Math.max(...all);
  const pct = (v: number) => ((v - mn) / Math.max(1, mx - mn)) * 100;
  return (
    <div class={s.days}>
      {days.map((d, i) => {
        const l = lows[i];
        const h = highs[i];
        const r = num(d.precipitation_probability) ?? 0;
        const at = dateOf(d.datetime);
        return (
          <div key={d.datetime} class={s.day}>
            <span class={s.dayName}>
              {i === 0 ? 'Today' : at ? fmtDate(at, { weekday: 'short' }) : ''}
            </span>
            <span class={s.dayIcon}>{conditionIcon(d.condition, 24)}</span>
            <span class={s.rainPct}>{r > 0 ? `💧${Math.round(r)}%` : ''}</span>
            <span class={s.dayLo} data-freeze={l !== undefined && l <= freezing ? '' : undefined}>
              {fmt(l)}°
            </span>
            <div class={s.track}>
              {l !== undefined && h !== undefined && (
                <i style={{ left: `${pct(l)}%`, right: `${100 - pct(h)}%` }} />
              )}
              {i === 0 && now !== undefined && (
                <em style={{ left: `${pct(Math.min(mx, Math.max(mn, now)))}%` }} />
              )}
            </div>
            <span class={s.dayHi}>{fmt(h)}°</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Tapping the page header's clock or weather: a sky-coloured hero (with the
 * weather animation playing in it when Live sky is on), the next hours as a
 * temperature curve or a plain row, and the week as range bars. It closes by
 * itself after header.weatherClose seconds (0 = never); any tap restarts the
 * countdown, shown as a thin bar along the bottom.
 */
export function WeatherPopup({ onClose }: { onClose: () => void }) {
  const w = headerWeatherOf();
  const st = settings.value;
  const secs = st.header.weatherClose;
  const round = useAutoClose(secs, onClose);
  // an hour picked on the curve, '' = now
  const [pickedHour, setPickedHour] = useState('');

  // the popup's own entity, else the profile's, else the first one HA has
  const all = useEntitiesByDomain('weather').value;
  const entityId = w.entityId || st.weather.entityId || all[0]?.entity_id || '';
  const entity = useEntity(entityId || '__none__').value;
  const sun = useEntity('sun.sun').value;
  const features = num(entity?.attributes.supported_features) ?? 0;
  const ok = !!entity && entity.state !== 'unavailable';

  // Fit to the screen: everything in the popup is sized in em, so when it is
  // taller than the room the dialog gets, the whole popup is scaled down (to
  // half size at most) instead of scrolling. Re-checked as content and window change.
  const popRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [winH, setWinH] = useState(window.innerHeight);
  useEffect(() => {
    const on = () => setWinH(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useLayoutEffect(() => {
    const pop = popRef.current;
    const panel = pop?.closest('.modal-panel') as HTMLElement | null;
    if (!pop || !panel) return;
    const cs = getComputedStyle(panel);
    const room =
      (parseFloat(cs.maxHeight) || winH * 0.92) -
      (parseFloat(cs.borderTopWidth) || 0) -
      (parseFloat(cs.borderBottomWidth) || 0);
    const need = pop.scrollHeight;
    if (!(room > 0 && need > 0)) return;
    // height follows the font size, so one ratio step lands close; small
    // misses settle on the next pass, and a 1% band stops it hunting
    // (aimed a few px short: borders and gaps don't scale with the text)
    const want = Math.min(1, Math.max(0.5, (fit * (room - 6)) / need));
    if (Math.abs(want - fit) > 0.01 && (need > room + 1 || want > fit)) setFit(want);
  });
  const { forecast: daily } = useForecast(
    entityId,
    'daily',
    ok && (features & SUPPORTS_DAILY) !== 0,
  );
  const { forecast: hourly } = useForecast(
    entityId,
    'hourly',
    ok && (features & SUPPORTS_HOURLY) !== 0,
  );

  const a = entity?.attributes ?? {};
  const rising = dateOf(sun?.attributes.next_rising);
  const setting = dateOf(sun?.attributes.next_setting);
  const hour = pickedHour && w.hourlyCurve ? hourly.find((h) => h.datetime === pickedHour) : undefined;
  const hourAt = dateOf(hour?.datetime);
  const cond = (hour ? hour.condition : entity?.state) ?? '';
  const dark = sun ? sun.state === 'below_horizon' : entity?.state === 'clear-night';
  const night = hourAt ? nightAt(hourAt, dark, rising, setting) : dark;
  const sky = skyOf(
    cond,
    night,
    hourAt ? (nearSun(hourAt, rising, setting) ? 0 : undefined) : num(sun?.attributes.elevation),
  );
  const nowTemp = num(a.temperature);
  const temp = hour ? num(hour.temperature) : nowTemp;
  const unit = typeof a.temperature_unit === 'string' ? a.temperature_unit : '°';
  const feels = num(a.apparent_temperature);
  const today = daily[0];
  const freeze = freezeText(freezingDays(daily, hourly, unit));
  const uv = num(a.uv_index);
  const windSpeed = num(a.wind_speed);
  const humidity = num(a.humidity);
  const rain = num(hour?.precipitation_probability);
  const pressure = num(a.pressure);
  const look = st.weatherLook;
  const scene = sceneOf(cond, night, temp, look.coldBelow, look.hotAbove);

  const chips: { k: string; label: string; value: string; uv?: number }[] = [];
  if (humidity !== undefined)
    chips.push({ k: 'hum', label: 'Humidity', value: hour && num(hour.humidity) === undefined ? '–' : `${fmt(hour ? num(hour.humidity) : humidity)}%` });
  if (windSpeed !== undefined)
    chips.push({
      k: 'wind',
      label: 'Wind',
      value: hour
        ? num(hour.wind_speed) === undefined
          ? '–'
          : `${fmt(num(hour.wind_speed))} ${a.wind_speed_unit ?? ''}`.trim()
        : `${fmt(windSpeed)} ${a.wind_speed_unit ?? ''} ${compass(num(a.wind_bearing))}`.trim(),
    });
  // the hourly forecast has no UV or pressure: those stay as they are now
  if (uv !== undefined && !hour)
    chips.push({ k: 'uv', label: 'UV index', value: `${fmt(uv)} · ${uvLabel(uv)}`, uv });
  if (rising) chips.push({ k: 'rise', label: 'Sunrise', value: clockOf(rising) });
  if (setting) chips.push({ k: 'set', label: 'Sunset', value: clockOf(setting) });
  if (pressure !== undefined && !hour)
    chips.push({
      k: 'pres',
      label: 'Pressure',
      value: `${pressure >= 100 ? fmt(pressure) : pressure.toFixed(2)} ${a.pressure_unit ?? ''}`,
    });

  const marks = [
    ...(setting ? [{ at: setting, label: `Sunset ${clockOf(setting)}`, color: '#fb923c' }] : []),
    ...(rising ? [{ at: rising, label: `Sunrise ${clockOf(rising)}`, color: '#fbbf24' }] : []),
  ];

  return (
    <Modal onClose={onClose} maxWidth={980} label="Weather">
      <div
        ref={popRef}
        class={s.pop}
        style={{ fontSize: `${fontScaleOf(w.fontScale) * fit}rem` }}
      >
        <div
          class={s.sky}
          style={{
            background: `linear-gradient(165deg, ${sky[0]} 0%, ${sky[1]} 55%, ${sky[2]} 130%)`,
          }}
        >
          {w.liveSky && ok && <LiveSky scene={scene} />}
          <header class={s.bar}>
            <span>Weather</span>
            <button class={s.close} onClick={onClose} aria-label="Close">
              ✕
            </button>
          </header>
          {!entityId ? (
            <p class={s.msg}>
              No weather entity yet — pick one in Settings → Header → Weather popup.
            </p>
          ) : !entity ? (
            <p class={s.msg}>
              Weather entity <code>{entityId}</code> was not found in Home Assistant.
            </p>
          ) : (
            <div class={s.hero}>
              <span class={s.heroIcon}>{conditionIcon(cond, 96)}</span>
              <div class={s.heroMain}>
                <div class={s.temp}>
                  {fmt(temp)}
                  <small>{unit}</small>
                </div>
                <div class={s.cond}>{conditionLabel(cond)}</div>
                <div class={s.sub} hidden={!hour}>
                  <b>{hourAt ? fmtTime(hourAt, { weekday: 'short', hour: 'numeric' }) : ''}</b>
                  {rain !== undefined && ` · ${Math.round(rain)}% chance of rain`}
                </div>
                <div class={s.sub} hidden={!!hour}>
                  {today?.temperature !== undefined && (
                    <>
                      H <b>{fmt(num(today.temperature))}°</b>
                      {today.templow !== undefined && (
                        <>
                          {' '}
                          · L <b>{fmt(num(today.templow))}°</b>
                        </>
                      )}
                      {feels !== undefined && ' · '}
                    </>
                  )}
                  {feels !== undefined && `Feels like ${fmt(feels)}°`}
                </div>
              </div>
              {chips.length > 0 && (
                <div class={s.chips}>
                  {chips.map((c) => (
                    <div key={c.k} class={s.chip}>
                      <span>{c.label}</span>
                      <strong>{c.value}</strong>
                      {c.uv !== undefined && (
                        <div class={s.uvBar}>
                          <i style={{ left: `${Math.min(100, (c.uv / 11) * 100)}%` }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {ok && freeze && (
          <p class={s.freeze}>
            <MdiIcon names={['mdi:snowflake-alert']} class={s.freezeIcon} />
            {freeze}
          </p>
        )}

        {ok && hourly.length > 0 && (
          <section class={s.hourly}>
            <div class={s.hourHead}>
              <span>
                Next hours
                {hour && (
                  <button type="button" class={s.backNow} onClick={() => setPickedHour('')}>
                    Back to now
                  </button>
                )}
              </span>
              {w.hourlyCurve && (
                <span class={s.legend}>
                  <i class={s.legTemp} />
                  Temperature
                  <i class={s.legRain} />
                  Chance of rain
                </span>
              )}
            </div>
            {w.hourlyCurve ? (
              <HourlyCurve items={hourly} marks={marks} picked={pickedHour} onPick={setPickedHour} />
            ) : (
              <HourlyRow items={hourly} />
            )}
          </section>
        )}

        {ok && daily.length > 0 && (
          <DailyRanges
            days={daily.slice(0, Math.max(1, w.forecastDays))}
            now={nowTemp}
            freezing={freezingAt(unit)}
          />
        )}

        {secs > 0 && (
          <div
            key={round}
            class={styles.wxTimer}
            style={{ animationDuration: `${secs}s` }}
            aria-hidden="true"
          />
        )}
      </div>
    </Modal>
  );
}
