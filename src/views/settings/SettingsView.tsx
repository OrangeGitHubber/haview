import { Glyph } from '../../components/Glyph';
import { PinSettings } from './PinSettings';
import { HistoryView } from '../../components/HistoryView';
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { SettingsRowProps } from '../../plugins/types';
import { InfoButton, InfoText, WithInfo, useInfo } from '../../components/InfoTip';
import {
  DOOR_CAM_HOLD_CHOICES,
  settings,
  updateHeader,
  updateSettings,
} from '../../lib/settings';
import type { DoorCamOptions } from '../../lib/settings';
import { placesOf } from '../../lib/ha/areaOf';
import { PERSON_DETECTED, cameraFor, cameraName } from '../../components/DoorCam';
import { fmtTime } from '../../lib/datetime';
import { themes } from '../../lib/themes';
import { serverConfig } from '../../lib/config';
import { PagesEditor } from './PagesEditor';
import { ProfilesEditor } from './ProfilesEditor';
import { ExportImport } from './ExportImport';
import { LookRows } from './LookSettings';
import { ColourChooser, NowShowing, StyleChooser } from './LookChooser';
import { HeaderOptions } from '../../components/HeaderOptions';
import { useWaterCandidates, useWaterSensors, watchesWater } from '../../lib/ha/water';
import { EntityTokenInput } from '../../components/EntityTokenInput';
import { useEntitiesByDomain } from '../../lib/ha/entities';
import { displayName } from '../../lib/names';
import styles from './settings.module.css';
import { PluginSettings } from './PluginSettings';
import { ConnectionsSettings } from './ConnectionsSettings';
import { wantedSettingsCat } from './openSettings';
import { useKeyboardSurface } from '../../components/OnScreenKeyboard';

type CatId =
  | 'look'
  | 'background'
  | 'header'
  | 'pages'
  | 'screen'
  | 'alarms'
  | 'connections'
  | 'history'
  | 'plugins'
  | 'profiles'
  | 'system';

const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every IANA zone the browser knows, or a short fallback on older engines. */
const zoneOptions: string[] = (() => {
  const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] })
    .supportedValuesOf;
  try {
    const all = supported?.('timeZone');
    if (all?.length) return all;
  } catch {
    /* not implemented — fall through */
  }
  return [
    'Africa/Johannesburg',
    'America/New_York',
    'America/Los_Angeles',
    'Europe/London',
    'Europe/Amsterdam',
    'Asia/Dubai',
    'Australia/Sydney',
    'UTC',
    deviceZone,
  ].filter((z, i, a) => a.indexOf(z) === i);
})();

// left-nav category icons (24×24 Material path data)
const ICON: Record<CatId, string> = {
  look: 'M12 2C6.49 2 2 6.49 2 12s4.49 10 10 10c1.38 0 2.5-1.12 2.5-2.5 0-.61-.23-1.2-.64-1.67-.08-.1-.13-.21-.13-.33 0-.28.22-.5.5-.5H16c3.31 0 6-2.69 6-6 0-4.96-4.49-9-10-9zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 8 6.5 8 8 8.67 8 9.5 7.33 11 6.5 11zm3-4C8.67 7 8 6.33 8 5.5S8.67 4 9.5 4s1.5.67 1.5 1.5S10.33 7 9.5 7zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 4 14.5 4s1.5.67 1.5 1.5S15.33 7 14.5 7zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 8 17.5 8s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z',
  // cloud
  background:
    'M19.36 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.64-4.96z',
  // page-layout-header
  header: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m0 2v4h12V4H6m0 6v10h12V10H6z',
  pages: 'M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z',
  // monitor
  screen: 'M21 16H3V4h18m0-2H3c-1.11 0-2 .89-2 2v12a2 2 0 0 0 2 2h7v2H8v2h8v-2h-2v-2h7a2 2 0 0 0 2-2V4c0-1.11-.9-2-2-2z',
  // bell-alert
  alarms:
    'M21 19v1H3v-1l2-2v-6c0-3.1 2.03-5.83 5-6.71V4a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.29c2.97.88 5 3.61 5 6.71v6l2 2m-7 2a2 2 0 0 1-2 2 2 2 0 0 1-2-2',
  // connection (plug)
  connections:
    'M21.4 7.5C22.2 8.3 22.2 9.6 21.4 10.3L18.6 13.1L10.8 5.3L13.6 2.5C14.4 1.7 15.7 1.7 16.4 2.5L18.2 4.3L21.2 1.3L22.6 2.7L19.6 5.7L21.4 7.5M15.6 13.3L14.2 11.9L11.4 14.7L9.3 12.6L12.1 9.8L10.7 8.4L7.9 11.2L6.4 9.8L3.6 12.6C2.8 13.4 2.8 14.7 3.6 15.4L5.4 17.2L1.4 21.2L2.8 22.6L6.8 18.6L8.6 20.4C9.4 21.2 10.7 21.2 11.4 20.4L14.2 17.6L12.8 16.2L15.6 13.3Z',
  // history
  history:
    'M13.5,8H12V13L16.28,15.54L17,14.33L13.5,12.25V8M13,3A9,9 0 0,0 4,12H1L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3',
  // puzzle
  plugins:
    'M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-2 2v3.8h1.5a2.7 2.7 0 0 1 0 5.4H2V20a2 2 0 0 0 2 2h3.8v-1.5a2.7 2.7 0 0 1 5.4 0V22H17a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z',
  profiles:
    'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  // cog
  system:
    'M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.53c.04-.32.07-.64.07-.97s-.03-.66-.07-1l2.11-1.63c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.31-.61-.22l-2.49 1c-.52-.39-1.06-.73-1.69-.98l-.37-2.65A.506.506 0 0 0 14 2h-4c-.25 0-.46.18-.5.42l-.37 2.65c-.63.25-1.17.59-1.69.98l-2.49-1c-.22-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64L4.57 11c-.04.34-.07.67-.07 1s.03.65.07.97l-2.11 1.66c-.19.15-.25.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1.01c.52.4 1.06.74 1.69.99l.37 2.65c.04.24.25.42.5.42h4c.25 0 .46-.18.5-.42l.37-2.65c.63-.26 1.17-.59 1.69-.99l2.49 1.01c.22.08.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.66z',
};

const CATEGORIES: { id: CatId; label: string; hint: string }[] = [
  { id: 'look', label: 'Look', hint: 'Two choices: the style (shapes and layout) and the colours (one look, or follow the weather)' },
  { id: 'background', label: 'Background & weather', hint: 'Background colour or photos, weather effects' },
  { id: 'header', label: 'Header', hint: 'The bar above the page: title, clock, pills, alerts, weather' },
  { id: 'pages', label: 'Pages & navigation', hint: 'Dashboard name, sidebar or dock, the pages and their order' },
  { id: 'screen', label: 'Screen', hint: 'Size, time zone, night dimming and screensaver' },
  { id: 'alarms', label: 'Alarms', hint: 'Takes over the screen when something is wrong' },
  { id: 'connections', label: 'Connections', hint: 'Home Assistant, Plex, UniFi, Unraid, EnvView, school: addresses and keys, for every screen at once' },
  { id: 'plugins', label: 'Plugins', hint: 'Extra pages, such as another app or a 3D model of your home. Off until you turn them on, per profile' },
  { id: 'profiles', label: 'Profiles', hint: 'Saved dashboards, shared by every screen. Each screen picks the one it shows; changes save by themselves' },
  { id: 'history', label: 'History', hint: 'Every PIN entry and what was changed with it, on every screen' },
  { id: 'system', label: 'System', hint: 'PIN, backup, updates, troubleshooting' },
];

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      class={`${styles.sw}${checked ? ` ${styles.swOn}` : ''}`}
      onClick={() => onChange(!checked)}
    />
  );
}

/** one setting: name (+ ⓘ for its explanation, + an optional visible note)
    on the left, its control on the right; the explanation opens full width */
function Row({ label, hint, note, wide, children }: SettingsRowProps) {
  const [open, toggle] = useInfo();
  const info = hint && open && <InfoText class={styles.rowFull}>{hint}</InfoText>;
  return (
    <div class={styles.row}>
      <div class={styles.rowLabel}>
        <span class={styles.rowName}>
          {label}
          {hint && <InfoButton open={open} onToggle={toggle} about={label} />}
        </span>
        {note && <small>{note}</small>}
      </div>
      {wide && info}
      <div class={wide ? styles.rowFull : styles.rowControl}>{children}</div>
      {!wide && info}
    </div>
  );
}

/** a group heading inside a section, with an optional ⓘ explanation */
function Subhead({ title, info }: { title: string; info?: ComponentChildren }) {
  return (
    <WithInfo
      class={styles.subheadWrap}
      head={<h2 class={styles.subhead}>{title}</h2>}
      about={title}
      info={info}
    />
  );
}

export default function SettingsView() {
  const [cat, setCat] = useState<CatId>(() => {
    const w = wantedSettingsCat.peek();
    return CATEGORIES.some((c) => c.id === w) ? (w as CatId) : 'look';
  });
  // another page asked for a section (openSettings): show it, once
  const wanted = wantedSettingsCat.value;
  useEffect(() => {
    if (wanted && CATEGORIES.some((c) => c.id === wanted)) setCat(wanted as CatId);
    wantedSettingsCat.value = null;
  }, [wanted]);
  useKeyboardSurface();
  const s = settings.value;
  const cfg = serverConfig.value;

  // night dimming and the screensaver are mutually exclusive (a screensaver
  // fully covers the dashboard, so a dim layer under it would do nothing)
  const nightMode: 'off' | 'dim' | 'saver' = s.screensaver ? 'saver' : s.nightDim ? 'dim' : 'off';
  const setNightMode = (m: 'off' | 'dim' | 'saver') =>
    updateSettings({ nightDim: m === 'dim', screensaver: m === 'saver' });

  const current = CATEGORIES.find((c) => c.id === cat) ?? CATEGORIES[0];

  return (
    <div class={styles.shell}>
      <nav class={styles.nav} aria-label="Settings sections">
        <div class={styles.navTitle}>Settings</div>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            class={`${styles.navItem}${c.id === cat ? ` ${styles.navActive}` : ''}`}
            onClick={(e) => {
              setCat(c.id);
              // phone tab row scrolls sideways: bring a half-hidden tab fully in
              (e.currentTarget as HTMLElement).scrollIntoView({
                block: 'nearest',
                inline: 'nearest',
                behavior: 'smooth',
              });
            }}
            aria-current={c.id === cat ? 'page' : undefined}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <Glyph name={c.id} d={ICON[c.id]} />
            </svg>
            {c.label}
          </button>
        ))}
      </nav>

      <div class={styles.panel}>
        <h1 class={`view-title ${styles.panelTitle}`}>{current.label}</h1>

        {current.hint && <p class={styles.panelHint}>{current.hint}</p>}

        {cat === 'look' && (
          <div class={styles.rows}>
            <NowShowing />
            <StyleChooser Row={Row} />
            <ColourChooser Row={Row} />
            <Subhead title="Fine colours" info="Small changes on top of the look: light or dark (Classic), your own accent and title colours." />
            {s.look === 'classic' && (
              <Row label="Mode" hint="Auto follows the device's own light or dark setting.">
                <div class={styles.modeRow}>
                  {(['auto', 'dark', 'light'] as const).map((m) => (
                    <button
                      key={m}
                      class={`${styles.modeBtn}${s.colorMode === m ? ` ${styles.modeActive}` : ''}`}
                      onClick={() => updateSettings({ colorMode: m })}
                    >
                      {m === 'auto' ? 'Auto' : m === 'dark' ? 'Dark' : 'Light'}
                    </button>
                  ))}
                </div>
              </Row>
            )}
            <Row
              label="Accent color"
              hint="The highlight colour: buttons, switches that are on, card titles. With a look other than Classic, the first chip keeps the look's own colour; + picks any colour."
            >
              <div class={styles.swatchRow}>
                {s.look !== 'classic' && (
                  <button
                    class={`${styles.swatchChip} ${styles.swatchPreset}${
                      !s.accentColor ? ` ${styles.swatchActive}` : ''
                    }`}
                    onClick={() => updateSettings({ accentColor: '' })}
                    aria-label="Accent: the look's own"
                    aria-pressed={!s.accentColor}
                    title="The look's own accent"
                  />
                )}
                {themes.map((t) => {
                  const active =
                    s.look === 'classic'
                      ? !s.accentColor && s.theme === t.id
                      : s.accentColor.toLowerCase() === t.swatch;
                  return (
                    <button
                      key={t.id}
                      class={`${styles.swatchChip}${active ? ` ${styles.swatchActive}` : ''}`}
                      style={{ background: t.swatch }}
                      onClick={() =>
                        updateSettings(
                          s.look === 'classic'
                            ? { theme: t.id, accentColor: '' }
                            : { accentColor: t.swatch },
                        )
                      }
                      aria-label={`Accent: ${t.name}`}
                      aria-pressed={active}
                      title={t.name}
                    />
                  );
                })}
                <label
                  class={`${styles.swatchChip} ${styles.swatchCustom}${
                    s.accentColor && !themes.some((t) => t.swatch === s.accentColor.toLowerCase())
                      ? ` ${styles.swatchActive}`
                      : ''
                  }`}
                  style={s.accentColor ? { background: s.accentColor } : undefined}
                  title="Custom color"
                >
                  {!s.accentColor && (
                    <span class={styles.swatchPlus} aria-hidden="true">
                      +
                    </span>
                  )}
                  <input
                    type="color"
                    value={s.accentColor || '#f28c28'}
                    onInput={(e) =>
                      updateSettings({ accentColor: (e.target as HTMLInputElement).value })
                    }
                    aria-label="Custom accent color"
                  />
                </label>
              </div>
            </Row>
            <Subhead title="Cards" />
            <LookRows Row={Row} part="cards" />
            <Row
              label="Card opacity"
              note={`${s.cardOpacity}%`}
              hint="How solid the cards are. Lower lets the page background show through."
            >
              <input
                type="range"
                class={styles.slider}
                min={0}
                max={100}
                value={s.cardOpacity}
                onInput={(e) =>
                  updateSettings({ cardOpacity: Number((e.target as HTMLInputElement).value) })
                }
              />
            </Row>
            {s.cardStyle === 'glass' && (
              <Row
                label="Glass frost"
                note={`${s.glassBlur}%`}
                hint="From clear glass (0 %) to milky frost (100 %). Frost costs graphics power: keep it low on a Raspberry Pi."

              >
                <input
                  type="range"
                  class={styles.slider}
                  min={0}
                  max={100}
                  step={5}
                  value={s.glassBlur}
                  onInput={(e) =>
                    updateSettings({ glassBlur: Number((e.target as HTMLInputElement).value) })
                  }
                />
              </Row>
            )}
            <Row
              label="Card titles"
              hint="The default for every page. One page can change it (✎ on the page, then Page…), and so can one card."
            >
              <Toggle
                label="Show card titles"
                checked={s.showTitles}
                onChange={(v) => updateSettings({ showTitles: v })}
              />
            </Row>
            <Row
              label="Title color"
              hint="Colour of the card titles. The button next to the colour goes back to the accent (or the look's) colour."
            >
              <div class={styles.inline}>
                <input
                  type="color"
                  class={styles.colorInput}
                  value={s.titleColor || '#f28c28'}
                  onChange={(e) => updateSettings({ titleColor: (e.target as HTMLInputElement).value })}
                  aria-label="Title color"
                />
                <button
                  class={`${styles.modeBtn}${!s.titleColor ? ` ${styles.modeActive}` : ''}`}
                  onClick={() => updateSettings({ titleColor: '' })}
                >
                  {s.look === 'classic' ? 'Accent' : 'Look'}
                </button>
              </div>
            </Row>
          </div>
        )}

        {cat === 'background' && (
          <div class={styles.rows}>
            <LookRows Row={Row} part="background" />
          </div>
        )}

        {cat === 'header' && (
          <div class={styles.rows}>
            <Row
              label="Page header"
              hint="A bar above the page with a greeting, the page title, a big clock, the date, the weather and house status pills. On the dashboard, tap a pill for the list behind it, or the clock for the weather."
            >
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
              </div>
            </Row>
            {s.pageHeader !== 'off' && (
              <Row
                label="Alerts show as"
                hint="Pills: each alert rule that holds is a pill beside the house pills. Attention bar (EnvView): one bar under the header, '2 need a look', with a button that puts each right (Lock, Close, Turn off). Also under Look → EnvView style."
              >
                <div class={styles.modeRow}>
                  {(
                    [
                      ['pills', 'Pills'],
                      ['bar', 'Attention bar'],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      class={`${styles.modeBtn}${s.header.alertStyle === v ? ` ${styles.modeActive}` : ''}`}
                      onClick={() => updateHeader({ alertStyle: v })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Row>
            )}
            {s.pageHeader !== 'off' && <HeaderOptions />}
          </div>
        )}

        {cat === 'pages' && (
          <div class={styles.rows}>
            <Row label="Dashboard name" hint="Shown at the top of the sidebar.">
              <input
                type="text"
                class={`${styles.select} ${styles.textInput}`}
                value={s.title}
                aria-label="Dashboard name"
                onInput={(e) => updateSettings({ title: (e.target as HTMLInputElement).value })}
              />
            </Row>
            <Row label="Subtitle" hint="The small line under the dashboard name in the sidebar.">
              <input
                type="text"
                class={`${styles.select} ${styles.textInput}`}
                value={s.subtitle}
                aria-label="Subtitle"
                onInput={(e) => updateSettings({ subtitle: (e.target as HTMLInputElement).value })}
              />
            </Row>
            <Row
              label="Navigation"
              hint="Sidebar: the page list down the left side. Floating dock: a bar of page buttons at the bottom of the screen."
            >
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
            <Row
              label="Status under page names"
              hint="A small live line under each page name: lights on for a floor, the temperature for a page with thermostats, what the vacuums do, the weather, or who is home. Pages with nothing to say show only their name. Not shown on phones."
            >
              <div class={styles.modeRow}>
                {(
                  [
                    [false, 'Off'],
                    [true, 'On'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={label}
                    class={`${styles.modeBtn}${s.navStatus === v ? ` ${styles.modeActive}` : ''}`}
                    onClick={() => updateSettings({ navStatus: v })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Row>
            <Row
              label="Return to main page"
              note={s.returnHomeMinutes > 0 ? `After ${s.returnHomeMinutes} min` : 'Off'}
              hint={`Minutes without a touch, on any other page or here in Settings, before the screen goes back to ${s.pages[0]?.title ?? 'the first page'}. 0 = stay on whatever page was last opened.`}
            >
              <input
                type="number"
                min={0}
                max={120}
                class={styles.select}
                style={{ width: '5.5rem' }}
                value={s.returnHomeMinutes}
                aria-label="Minutes before returning to the main page"
                onChange={(e) => {
                  const n = Math.round(Number((e.target as HTMLInputElement).value));
                  updateSettings({
                    returnHomeMinutes: Number.isFinite(n) ? Math.min(Math.max(n, 0), 120) : 1,
                  });
                }}
              />
            </Row>
            <Subhead
              title="Pages"
              info={
                <>
                  <p>
                    Add, order, rename and hide the pages in the navigation here. Everything about one
                    page (its cards, background, card titles, icon) is on the page itself: ✎, then
                    Page….
                  </p>
                  <p>
                    Floor tabs are ordered here too but can't be deleted (tick Hidden instead); their
                    areas and cards are set with the ⚙ button on the floor tab.
                  </p>
                </>
              }
            />
            <Row
              label="Floor tabs from Home Assistant"
              hint="A tab for every Home Assistant floor, with a panel per area and its devices. Built live: floors, areas and devices added in Home Assistant show up by themselves."
            >
              <Toggle
                label="Floor tabs from Home Assistant"
                checked={s.floorTabs}
                onChange={(v) => updateSettings({ floorTabs: v })}
              />
            </Row>
            <PagesEditor />
          </div>
        )}

        {cat === 'screen' && (
          <div class={styles.rows}>
            <Row
              label="Display scale"
              note={`${s.uiScale}%`}
              hint="Makes all text and controls bigger or smaller, on this screen only."
            >
              <input
                type="range"
                class={styles.slider}
                min={70}
                max={200}
                step={5}
                value={s.uiScale}
                onInput={(e) =>
                  updateSettings({ uiScale: Number((e.target as HTMLInputElement).value) })
                }
              />
            </Row>
            <Row
              label="Timezone"
              note={
                s.timeZone
                  ? `Now ${fmtTime(new Date(), { hour: '2-digit', minute: '2-digit' })} there`
                  : undefined
              }
              hint={`The clock, event times and "today" follow this zone. Auto uses the device's own zone (${deviceZone}); pick the house's zone to see its day while you're away.`}
            >
              <select
                class={styles.select}
                value={s.timeZone}
                onChange={(e) => updateSettings({ timeZone: (e.target as HTMLSelectElement).value })}
              >
                <option value="">Auto — this device ({deviceZone})</option>
                {zoneOptions.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="Refresh button" hint="A reload button in the lower-left corner of the dashboard.">
              <Toggle
                label="Show refresh button"
                checked={s.showRefresh}
                onChange={(v) => updateSettings({ showRefresh: v })}
              />
            </Row>
            <Subhead
              title="Night: dim or screensaver"
              info={
                <>
                  <p>
                    <strong>Dim</strong> darkens the dashboard but keeps it readable.{' '}
                    <strong>Screensaver</strong> covers it with a slow moving pattern, to protect an
                    always-on screen from burn-in. One or the other, not both.
                  </p>
                  <p>
                    It runs between From and Until, clears on any touch, mouse or key, and comes back
                    after Resume after minutes without one.
                  </p>
                </>
              }
            />
            <Row label="When idle at night">
              <div class={styles.modeRow}>
                {(
                  [
                    ['off', 'Off'],
                    ['dim', 'Dim'],
                    ['saver', 'Screensaver'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    class={`${styles.modeBtn}${nightMode === m ? ` ${styles.modeActive}` : ''}`}
                    onClick={() => setNightMode(m)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Row>
            {nightMode !== 'off' && (
              <>
                <div class={styles.fieldRow}>
                  <label class={styles.stackField}>
                    From
                    <input
                      type="time"
                      value={s.nightDimStart}
                      onChange={(e) =>
                        updateSettings({ nightDimStart: (e.target as HTMLInputElement).value })
                      }
                    />
                  </label>
                  <label class={styles.stackField}>
                    Until
                    <input
                      type="time"
                      value={s.nightDimEnd}
                      onChange={(e) =>
                        updateSettings({ nightDimEnd: (e.target as HTMLInputElement).value })
                      }
                    />
                  </label>
                  <label class={styles.stackField}>
                    Resume after (min)
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={s.nightDimResume}
                      onChange={(e) => {
                        const n = Math.round(Number((e.target as HTMLInputElement).value));
                        updateSettings({
                          nightDimResume: Number.isFinite(n) ? Math.min(Math.max(n, 1), 60) : 2,
                        });
                      }}
                    />
                  </label>
                </div>
                {nightMode === 'dim' && (
                  <div class={styles.fieldRow}>
                    <label class={styles.stackField}>
                      Dim %
                      <input
                        type="number"
                        min={10}
                        max={90}
                        value={s.nightDimAmount}
                        onChange={(e) => {
                          const n = Math.round(Number((e.target as HTMLInputElement).value));
                          updateSettings({
                            nightDimAmount: Number.isFinite(n) ? Math.min(Math.max(n, 10), 90) : 40,
                          });
                        }}
                      />
                    </label>
                  </div>
                )}
                {nightMode === 'saver' && (
                  <>
                    <div class={styles.fieldRow}>
                      <label class={styles.stackField}>
                        Brightness %
                        <input
                          type="number"
                          min={5}
                          max={80}
                          value={s.screensaverBrightness}
                          onChange={(e) => {
                            const n = Math.round(Number((e.target as HTMLInputElement).value));
                            updateSettings({
                              screensaverBrightness: Number.isFinite(n)
                                ? Math.min(Math.max(n, 5), 80)
                                : 35,
                            });
                          }}
                        />
                      </label>
                      <label class={styles.stackField}>
                        Speed (1–10)
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={s.screensaverSpeed}
                          onChange={(e) => {
                            const n = Math.round(Number((e.target as HTMLInputElement).value));
                            updateSettings({
                              screensaverSpeed: Number.isFinite(n) ? Math.min(Math.max(n, 1), 10) : 3,
                            });
                          }}
                        />
                      </label>
                    </div>
                    <Row
                      label="Intensity"
                      hint="How busy the pattern is. Use Low on a Raspberry Pi or other weak graphics."
                    >
                      <div class={styles.modeRow}>
                        {(
                          [
                            ['low', 'Low'],
                            ['medium', 'Medium'],
                            ['high', 'High'],
                          ] as const
                        ).map(([v, label]) => (
                          <button
                            key={v}
                            class={`${styles.modeBtn}${
                              s.screensaverIntensity === v ? ` ${styles.modeActive}` : ''
                            }`}
                            onClick={() => updateSettings({ screensaverIntensity: v })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </Row>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {cat === 'alarms' && (
          <div class={styles.rows}>
            <Row
              label="Water leak alarm"
              hint="When water is detected, a big red alert covers every screen (over night dimming and the screensaver too) until someone taps Clear alert twice. That needs the water alert entity below. While a water sensor reads wet without it, the screen glows red with a banner that stops by itself when the sensor is dry. The header shows a pill for a wet sensor."
            >
              <Toggle
                label="Water leak alarm"
                checked={s.waterAlarm}
                onChange={(v) => updateSettings({ waterAlarm: v })}
              />
            </Row>
            {s.waterAlarm && <WaterSensorRows />}
            {s.waterAlarm && <WaterAlertEntityRow />}
            <Row
              label="Package alarm"
              hint="While the package entity is on, the screen glows brown with a banner (over night dimming and the screensaver too). Tap Picked up twice on the banner to clear it."
            >
              <Toggle
                label="Package alarm"
                checked={s.packageAlarm}
                onChange={(v) => updateSettings({ packageAlarm: v })}
              />
            </Row>
            {s.packageAlarm && <PackageEntityRow />}
            <Row
              label="Internet alarm"
              hint="While the house is on its backup internet connection, the screen glows purple with a banner (over night dimming and the screensaver too). It stops by itself when the normal connection is back. Tap Got it twice to clear it sooner on every screen."
            >
              <Toggle
                label="Internet alarm"
                checked={s.internetAlarm}
                onChange={(v) => updateSettings({ internetAlarm: v })}
              />
            </Row>
            {s.internetAlarm && <InternetEntityRow />}
            <Row
              label="Dryer alarm"
              hint="When the clothes dryer is done, the screen glows teal with a banner (over night dimming and the screensaver too) until someone taps Clear twice or the dryer starts again. Clearing also stops Home Assistant's reminders."
            >
              <Toggle
                label="Dryer alarm"
                checked={s.dryerAlarm}
                onChange={(v) => updateSettings({ dryerAlarm: v })}
              />
            </Row>
            {s.dryerAlarm && <DryerEntityRow />}
            <DoorCamRows />
          </div>
        )}

        {cat === 'connections' && (
          <div class={styles.rows}>
            <ConnectionsSettings Subhead={Subhead} />
          </div>
        )}

        {cat === 'history' && (
          <div class={styles.rows}>
            <HistoryView />
          </div>
        )}

        {cat === 'plugins' && (
          <div class={styles.rows}>
            <PluginSettings Row={Row} Toggle={Toggle} />
          </div>
        )}

        {cat === 'profiles' && (
          <div class={styles.rows}>
            <ProfilesEditor />
          </div>
        )}

        {cat === 'system' && (
          <div class={styles.rows}>
            <Subhead title="Home Assistant connection" />
            <p class={styles.dim}>
              Connected to <code>{cfg?.hassUrl ?? 'not configured'}</code>. It is in{' '}
              <button type="button" class={styles.linkBtn} onClick={() => setCat('connections')}>
                Connections
              </button>{' '}
              now, with the other services.
            </p>
            <Subhead
              title="PIN for changes"
              info="With a PIN, every screen asks for it before Settings, page editing, card settings or a firewall block. One PIN unlocks that screen until 5 minutes after the last change. Looking at the dashboard never needs it."
            />
            <PinSettings />
            <Subhead
              title="Backup"
              info={
                <p>
                  Copies the whole dashboard setup (pages, cards, entities, calendars, title) to
                  another device or household. Your Home Assistant address and token are{' '}
                  <strong>not</strong> included: each device connects with its own.
                </p>
              }
            />
            <ExportImport />
            <Subhead title="Updates & troubleshooting" />
            <Row
              label="Update banner"
              hint="Shows a banner asking to refresh when a new version of haview is deployed."
            >
              <Toggle
                label="Show update banner"
                checked={s.checkUpdates}
                onChange={(v) => updateSettings({ checkUpdates: v })}
              />
            </Row>
            <Row
              label="Debug overlay"
              hint="A small on-screen log of the touch, mouse and key events that wake the screen from night dimming. If the screen won't stay dimmed, turn it on and see which event appears the moment the dim clears. Turn it off when done."
            >
              <Toggle
                label="Show input-activity debug overlay"
                checked={s.idleDebug}
                onChange={(v) => updateSettings({ idleDebug: v })}
              />
            </Row>
          </div>
        )}
      </div>
    </div>
  );
}

/** which helper means "water was detected and nobody cleared it yet". Only
    input_booleans: clearing turns it off, which must never reach a valve */
function WaterAlertEntityRow() {
  const s = settings.value;
  const opts = [...useEntitiesByDomain('input_boolean').value].sort((a, b) =>
    displayName(a, a.entity_id).localeCompare(displayName(b, b.entity_id)),
  );
  const missing = !opts.some((e) => e.entity_id === s.waterAlertEntity);
  if (missing) {
    opts.unshift({ entity_id: s.waterAlertEntity, state: 'unknown', attributes: {} } as (typeof opts)[0]);
  }
  return (
    <Row
      label="Water alert entity"
      note={missing ? 'Not in Home Assistant' : undefined}
      hint="The on/off helper that Home Assistant turns on when it detects water. The big alert shows until someone clears it, which turns this helper off on every screen at once, and never touches the water valve. A text helper with the same name and _info behind it fills the sentence on the alert."
    >
      <select
        class={styles.select}
        value={s.waterAlertEntity}
        onChange={(e) => updateSettings({ waterAlertEntity: (e.target as HTMLSelectElement).value })}
      >
        {opts.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {displayName(e, e.entity_id)} ({e.entity_id})
          </option>
        ))}
      </select>
    </Row>
  );
}

/** which on/off entity means "a package is waiting" (input_boolean,
    binary_sensor or switch) */
function PackageEntityRow() {
  const s = settings.value;
  const all = [
    ...useEntitiesByDomain('input_boolean').value,
    ...useEntitiesByDomain('binary_sensor').value,
    ...useEntitiesByDomain('switch').value,
  ];
  const opts = [...all].sort((a, b) =>
    displayName(a, a.entity_id).localeCompare(displayName(b, b.entity_id)),
  );
  if (!opts.some((e) => e.entity_id === s.packageEntity)) {
    opts.unshift({ entity_id: s.packageEntity, state: 'unknown', attributes: {} } as (typeof opts)[0]);
  }
  return (
    <Row
      label="Package entity"
      hint="The on/off entity that Home Assistant turns on when a package is delivered."
    >
      <select
        class={styles.select}
        value={s.packageEntity}
        onChange={(e) => updateSettings({ packageEntity: (e.target as HTMLSelectElement).value })}
      >
        {opts.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {displayName(e, e.entity_id)} ({e.entity_id})
          </option>
        ))}
      </select>
    </Row>
  );
}

function InternetEntityRow() {
  const s = settings.value;
  const opts = [...useEntitiesByDomain('input_boolean').value].sort((a, b) =>
    displayName(a, a.entity_id).localeCompare(displayName(b, b.entity_id)),
  );
  if (!opts.some((e) => e.entity_id === s.internetEntity)) {
    opts.unshift({ entity_id: s.internetEntity, state: 'unknown', attributes: {} } as (typeof opts)[0]);
  }
  return (
    <Row
      label="Internet entity"
      hint="The toggle helper that Home Assistant turns on while the backup internet is in use. Its name is the text on the banner."
    >
      <select
        class={styles.select}
        value={s.internetEntity}
        onChange={(e) => updateSettings({ internetEntity: (e.target as HTMLSelectElement).value })}
      >
        {opts.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {displayName(e, e.entity_id)} ({e.entity_id})
          </option>
        ))}
      </select>
    </Row>
  );
}

function DryerEntityRow() {
  const s = settings.value;
  const opts = [...useEntitiesByDomain('input_boolean').value].sort((a, b) =>
    displayName(a, a.entity_id).localeCompare(displayName(b, b.entity_id)),
  );
  if (!opts.some((e) => e.entity_id === s.dryerEntity)) {
    opts.unshift({ entity_id: s.dryerEntity, state: 'unknown', attributes: {} } as (typeof opts)[0]);
  }
  return (
    <Row
      label="Dryer entity"
      hint="The toggle helper that Home Assistant turns on when a load is done. Its name is the text on the banner."
    >
      <select
        class={styles.select}
        value={s.dryerEntity}
        onChange={(e) => updateSettings({ dryerEntity: (e.target as HTMLSelectElement).value })}
      >
        {opts.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {displayName(e, e.entity_id)} ({e.entity_id})
          </option>
        ))}
      </select>
    </Row>
  );
}

/**
 * The sensors the leak alarm watches, as pills (✕ stops watching one) with a
 * text field that suggests binary sensors as you type (water sensors first);
 * Enter adds the highlighted one. Water sensors are watched unless removed;
 * rain sensors (irrigation controllers) start out removed.
 */
function WaterSensorRows() {
  const sensors = useWaterSensors();
  const candidates = useWaterCandidates();
  const watched = sensors
    .filter(watchesWater)
    .sort((x, y) => displayName(x, x.entity_id).localeCompare(displayName(y, y.entity_id)));
  const set = (id: string, v: boolean) =>
    updateSettings({ waterSensors: { ...settings.peek().waterSensors, [id]: v } });
  return (
    // wide: the pills wrap across the full width, not as a right-hand control
    <Row
      label="Water sensors"
      wide
      note={watched.length ? undefined : 'Nothing watched yet'}
      hint="Type a sensor name and press Enter to add it; ✕ on a pill stops watching it. Moisture sensors from Home Assistant are added by themselves."
    >
        <EntityTokenInput
          selected={watched}
          candidates={candidates.filter((e) => !watched.includes(e))}
          onAdd={(id) => set(id, true)}
          onRemove={(id) => set(id, false)}
          placeholder="Add a water sensor…"
          pillLabel={(e) =>
            e.state === 'on' ? 'Wet now' : e.state === 'off' ? undefined : 'Unavailable'
          }
          pillTone={(e) => (e.state === 'on' ? 'alert' : e.state === 'off' ? undefined : 'dim')}
        />
    </Row>
  );
}

/** Camera pop-ups (src/components/DoorCam.tsx): on/off, the cameras as pills
    (every camera Home Assistant has a UniFi Protect person sensor for; tap
    to choose), and one Keep open time. Each camera's medium resolution
    channel (else high) is picked by itself (cameraFor). Only offered when such sensors exist. */
function DoorCamRows() {
  const o = settings.value.doorCam;
  const sensors = useEntitiesByDomain('binary_sensor').value.filter((e) =>
    PERSON_DETECTED.test(e.entity_id),
  );
  const cams = useEntitiesByDomain('camera').value;
  const choices = sensors
    .map((e) => {
      const camera = cameraFor(e.entity_id, cams);
      const cam = cams.find((c) => c.entity_id === camera);
      return {
        trigger: e.entity_id,
        camera,
        name: cameraName(cam?.attributes.friendly_name as string | undefined, camera ?? e.entity_id),
        offline: e.state === 'unavailable' || !cam || cam.state === 'unavailable',
      };
    })
    .filter((c): c is typeof c & { camera: string } => !!c.camera)
    .sort((a, b) => a.name.localeCompare(b.name));
  const [areas, setAreas] = useState<Record<string, string | null>>({});
  const camIds = choices.map((c) => c.camera).join(',');
  useEffect(() => {
    let live = true;
    const ids = camIds ? camIds.split(',') : [];
    placesOf(ids)
      .then((p) => live && setAreas(Object.fromEntries(ids.map((id) => [id, p[id]?.area ?? null]))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [camIds]);
  const set = (patch: Partial<DoorCamOptions>) =>
    updateSettings({ doorCam: { ...settings.peek().doorCam, ...patch } });
  const toggle = (trigger: string) => {
    const cur = settings.peek().doorCam.triggers;
    set({
      triggers: cur.includes(trigger) ? cur.filter((t) => t !== trigger) : [...cur, trigger],
    });
  };

  if (!choices.length) {
    return (
      <Row
        label="Camera pop-ups"
        note="Needs UniFi Protect in Home Assistant"
        hint="When a UniFi Protect camera sees a person, the screen can show its live view in big. This needs the UniFi Protect integration in Home Assistant (its Person detected sensors); none were found."
      >
        <span />
      </Row>
    );
  }
  const picked = choices.filter((c) => o.triggers.includes(c.trigger)).length;
  return (
    <>
      <Row
        label="Camera pop-ups"
        hint="When a chosen camera sees a person (its UniFi Protect Person detected sensor in Home Assistant turns on), a big live view of it opens over any page, the night dimming and the screensaver, so you can see who is there. Two at once sit side by side. The title is the camera's area in Home Assistant (change it there). It closes by itself after Keep open once the person is gone; ✕ closes it earlier."
      >
        <Toggle label="Camera pop-ups" checked={o.on} onChange={(v) => set({ on: v })} />
      </Row>
      {o.on && (
        <>
          <Row
            label="Cameras"
            note={picked ? `${picked} of ${choices.length} chosen` : 'None chosen yet'}
            hint="Every camera that can tell a person is there. Tap one to choose it or to drop it. The grey part is its area in Home Assistant, which is the title on screen."
            wide
          >
            <div class={styles.camPills}>
              {choices.map((c) => {
                const on = o.triggers.includes(c.trigger);
                return (
                  <button
                    key={c.trigger}
                    type="button"
                    aria-pressed={on}
                    class={on ? `${styles.camPill} ${styles.camPillOn}` : styles.camPill}
                    onClick={() => toggle(c.trigger)}
                  >
                    {on ? '✓ ' : '+ '}
                    {c.name}
                    {areas[c.camera] && (
                      <span class={styles.camPillDim}>{'\u00a0'}· {areas[c.camera]}</span>
                    )}
                    {c.offline && <span class={styles.camPillDim}>{'\u00a0'}· offline</span>}
                  </button>
                );
              })}
            </div>
          </Row>
          <Row label="Keep open" hint="How long a camera stays on screen after it stops seeing a person.">
            <select
              class={styles.select}
              value={String(o.holdSec)}
              onChange={(e) => set({ holdSec: Number((e.target as HTMLSelectElement).value) })}
            >
              {[...new Set([...DOOR_CAM_HOLD_CHOICES, o.holdSec])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={String(n)}>
                    {n < 60 ? `${n} seconds` : n === 60 ? '1 minute' : `${n / 60} minutes`}
                  </option>
                ))}
            </select>
          </Row>
        </>
      )}
    </>
  );
}
