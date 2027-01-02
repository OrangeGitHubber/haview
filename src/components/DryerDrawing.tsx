/*
 * The dryer in the dryer popup, with a drum that turns.
 *
 * Drawing and motion adapted from "Appliance Électroménager Cards for Home
 * Assistant" by skyrotter and contributors,
 * https://github.com/skyrotter/ha-appliance-electromenager-cards
 * (src/core/svg/dryer.js, illustrations.js, style/washer-dryer.css, v1.308.0).
 * MIT License, Copyright (c) 2026 Nicolas; the full text is in
 * public/licenses/appliance-electromenager-cards.txt.
 * Changed for haview: one Preact component with only the closed door, the glow
 * follows the last heat, and the screen reads DRY, COOL or DONE.
 */
import styles from './dryerDrawing.module.css';

/** the middle of the window, and its radius */
const CX = 60;
const CY = 80;
const R = 29;

const circle = (r: number) => `M${CX - r} ${CY}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
/** a ring around the window, from its edge out to radius r */
const ring = (r: number) => circle(r) + circle(R);

const SCREEN = { dry: 'DRY', cool: 'COOL', done: 'DONE' };

/**
 * dry: the drum turns and glows. cool: it turns without the glow, because the
 * heater has been off for a while. done: everything stands still.
 * Only a picture: the words next to it say the same.
 */
export function DryerDrawing({ state, class: cls = '' }: { state: keyof typeof SCREEN; class?: string }) {
  return (
    <svg class={`${styles.dryer} ${cls}`} data-state={state} viewBox="8 4 104 135" aria-hidden="true">
      <defs>
        <linearGradient id="dryer-body" x1="0" x2="1">
          <stop offset="0" stop-color="#eef1f4" />
          <stop offset=".5" stop-color="#ffffff" />
          <stop offset="1" stop-color="#d4d9df" />
        </linearGradient>
        <linearGradient id="dryer-panel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#f3f5f7" />
          <stop offset="1" stop-color="#d9dee3" />
        </linearGradient>
        <linearGradient id="dryer-chrome" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fbfcfd" />
          <stop offset=".3" stop-color="#a3abb4" />
          <stop offset=".55" stop-color="#eef1f4" />
          <stop offset=".8" stop-color="#8d959f" />
          <stop offset="1" stop-color="#c9ced4" />
        </linearGradient>
        <radialGradient id="dryer-steel" cx=".42" cy=".38" r=".8">
          <stop offset="0" stop-color="#eef1f3" />
          <stop offset=".55" stop-color="#aab2ba" />
          <stop offset="1" stop-color="#5f6770" />
        </radialGradient>
        <linearGradient id="dryer-gloss" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".55" />
          <stop offset=".45" stop-color="#fff" stop-opacity="0" />
        </linearGradient>
        <radialGradient id="dryer-shadow">
          <stop offset="0" stop-color="#000" stop-opacity=".38" />
          <stop offset="1" stop-color="#000" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="dryer-heat" cx=".5" cy=".6" r=".6">
          <stop offset="0" stop-color="#ffb347" stop-opacity=".55" />
          <stop offset="1" stop-color="#ff7b2e" stop-opacity="0" />
        </radialGradient>
        <pattern id="dryer-holes" width="4.5" height="4.5" patternUnits="userSpaceOnUse">
          <circle cx="2.25" cy="2.25" r=".75" fill="#4f5760" opacity=".55" />
        </pattern>
        <clipPath id="dryer-window">
          <circle cx={CX} cy={CY} r={R} />
        </clipPath>
      </defs>

      <ellipse cx="60" cy="133" rx="50" ry="5" fill="url(#dryer-shadow)" />
      <rect x="20" y="124" width="10" height="7" rx="1.5" fill="#3a3f45" />
      <rect x="90" y="124" width="10" height="7" rx="1.5" fill="#3a3f45" />
      <rect x="14" y="8" width="92" height="120" rx="8" fill="url(#dryer-body)" stroke="#bfc6ce" stroke-width=".8" />

      {/* the panel: knob, screen, lights, buttons */}
      <path d="M14 16a8 8 0 0 1 8-8h76a8 8 0 0 1 8 8v17H14z" fill="url(#dryer-panel)" />
      <path d="M14 33h92" stroke="#bfc6ce" stroke-width=".8" />
      <circle cx="27" cy="21" r="8.2" fill="url(#dryer-chrome)" stroke="#88919a" stroke-width=".6" />
      <circle cx="27" cy="21" r="5.8" fill="#eff2f5" stroke="#b2b9c1" stroke-width=".6" />
      <path class={styles.knob} d="M27 21v-4.8" stroke="#4f5964" stroke-width="1.5" stroke-linecap="round" />
      <rect x="43" y="13" width="30" height="11" rx="1.5" fill="#0c1720" stroke="#8f98a2" stroke-width=".6" />
      <text class={styles.screen} x="58" y="18.8" text-anchor="middle" dominant-baseline="central">
        {SCREEN[state]}
      </text>
      {[49, 55, 61, 67].map((x) => (
        <circle key={x} class={styles.led} cx={x} cy="29" r="1.4" />
      ))}
      <rect x="80" y="15" width="8" height="5" rx="1.5" fill="#e7eaee" stroke="#aeb5bd" stroke-width=".6" />
      <rect x="91" y="15" width="8" height="5" rx="1.5" fill="#e7eaee" stroke="#aeb5bd" stroke-width=".6" />
      <rect x="80" y="23" width="19" height="5" rx="1.5" fill="#dfe3e8" stroke="#aeb5bd" stroke-width=".6" />

      {/* the opening, with the drum and the laundry */}
      <circle cx={CX} cy={CY} r={R + 6} fill="#c9cfd5" stroke="#8d959f" stroke-width=".6" />
      <circle cx={CX} cy={CY} r={R} fill="url(#dryer-steel)" />
      <g clip-path="url(#dryer-window)">
        <rect x="20" y="40" width="80" height="80" fill="#3a4148" opacity=".25" />
        <g class={styles.drum}>
          <circle cx={CX} cy={CY} r={R} fill="url(#dryer-holes)" />
          <circle cx={CX} cy={CY} r={R * 0.35} fill="none" stroke="#8b939c" stroke-opacity=".5" />
          <path
            d="M60 51l-3 7h6zM34.9 94.5l6.5-1-3-5.5zM85.1 94.5l-6.5-1 3-5.5z"
            fill="#c9cfd5"
            stroke="#7d858e"
            stroke-width=".5"
          />
          <path d="M38 92q8-7 17-2q4 6-3 9q-8 3-14-7z" fill="#e5484d" />
          <path d="M52 95q9-9 19-3q3 7-6 9q-9 2-13-6z" fill="#3e8ed0" />
          <path d="M66 90q8-4 13 3q-1 7-9 6q-6-2-4-9z" fill="#f2c94c" />
          <path d="M44 99q10-3 18 3q-4 6-12 5q-6-2-6-8z" fill="#9b6ad6" />
          <path d="M60 101q8-5 15 1q-3 6-10 5z" fill="#3fbf7f" />
          <path d="M41 86q5-4 10 0q-2 4-6 4z" fill="#ff8fab" />
        </g>
        <circle class={styles.heat} cx={CX} cy={CY} r={R} fill="url(#dryer-heat)" />
      </g>

      {/* the closed door: hinge, chrome ring, glass, handle */}
      <rect x="20" y="72" width="5" height="16" rx="2" fill="url(#dryer-chrome)" stroke="#8d959f" stroke-width=".4" />
      <path d={ring(R + 9)} fill-rule="evenodd" opacity=".08" />
      <path d={ring(R + 7)} fill-rule="evenodd" fill="url(#dryer-chrome)" />
      <path d={ring(R + 3)} fill-rule="evenodd" fill="#2a2f35" />
      <circle cx={CX} cy={CY} r={R} fill="url(#dryer-gloss)" stroke="#000" stroke-opacity=".25" />
      <path
        d="M39.1 67.8a24.7 24.7 0 0 1 18-13.9"
        stroke="#fff"
        stroke-opacity=".75"
        stroke-width="2.4"
        fill="none"
        stroke-linecap="round"
      />
      <rect x="95.5" y="74" width="4" height="12" rx="1.5" fill="#9aa3ad" />

      <rect x="22" y="114" width="76" height="9" rx="2" fill="#e3e7eb" stroke="#c3c9d0" stroke-width=".6" />
      <path d="M28 116.5h64M28 118.5h64M28 120.5h64" stroke="#b7bec6" stroke-width=".6" />
    </svg>
  );
}
