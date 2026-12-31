import { settings } from '../lib/settings';
import { currentRoute, pageOfRoute } from '../lib/router';
import { PageHeader } from './PageHeader';
import { pillsOnCards } from '../lib/pills';
import { AuroraBackground } from './AuroraBackground';
import { haBase } from '../lib/config';
import { minuteTick } from '../lib/clock';
import { useIdle } from '../lib/useIdle';
import { useReturnHome } from '../lib/useReturnHome';
import { useFloorTabsSync } from '../lib/ha/floors';
import { settingsLoader } from '../views/registry';
import { pluginPageLoader } from '../plugins/registry';
import { PluginPageFab } from '../plugins/PluginPageFab';
import { Nav } from './Nav';
import { StatusBanner } from './StatusBanner';
import { AsyncView } from './AsyncView';
import { Screensaver } from './Screensaver';
import { WaterAlarm } from './WaterAlarm';
import { PackageAlarm } from './PackageAlarm';
import { InternetAlarm } from './InternetAlarm';
import { DryerAlarm } from './DryerAlarm';
import { DoorCam, doorCamOpen } from './DoorCam';
import { useWaterAlarmOn } from '../lib/ha/water';
import { useWaterWake } from '../lib/useWaterWake';
import { IdleDebugOverlay } from './IdleDebugOverlay';
import { ToastHost } from './Toast';
import { KeyboardHost } from './OnScreenKeyboard';
import { LookBackground } from './LookBackground';
import { WeatherLook } from './WeatherLook';
import { WeatherEffects } from './WeatherEffects';
import { PinPromptHost } from './PinPad';
import { SettingsLocked, UnlockedBadge } from './PinLock';
import { pinInfo, unlockUntil } from '../lib/pin';
import { useEffect } from 'preact/hooks';
import { signal } from '@preact/signals';

/** Settings was opened while unlocked: it stays open if the unlock runs out
    (a change then asks for the PIN again) */
const settingsPass = signal(false);

const gridPageLoader = () => import('../grid/GridPage');
const floorPageLoader = () => import('../views/floor/FloorPage');

function backgroundUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  // HA-served paths (/local/…) go through the reverse proxy
  if (raw.startsWith('/')) return haBase() + raw;
  return raw;
}

export function Shell() {
  const route = currentRoute.value;
  const pages = settings.value.pages;

  let content;
  let bg: string | null = null;
  let aurora = false;
  let glass = 50;
  let header: string | null = null;
  let skip: ReturnType<typeof pillsOnCards>;
  const known = pinInfo.value !== null;
  const locked = !known || (!!pinInfo.value?.required && unlockUntil.value === 0);
  useEffect(() => {
    if (route !== 'settings') settingsPass.value = false;
    else if (!locked) settingsPass.value = true;
  }, [route, locked]);
  if (route === 'settings') {
    content = !known && !settingsPass.value ? null : locked && !settingsPass.value ? (
        <SettingsLocked key="settings-locked" />
      ) : (
        <AsyncView key="settings" load={settingsLoader} />
      );
  } else {
    const page = pages.find((p) => p.id === pageOfRoute(route)) ?? pages[0];
    // optional header (Settings → Header); floor tabs have their own
    const hdr = settings.value.pageHeader;
    if (page.kind !== 'floor' && (hdr === 'all' || (hdr === 'main' && page.id === pages[0]?.id)))
      header = page.title;
    skip = pillsOnCards(page.elements);
    const ht = settings.value.header.pageTitle;
    if (header !== null && (ht === 'hide' || (ht === 'hideMain' && page.id === pages[0]?.id)))
      header = '';
    // 'aurora' is the reserved value for the animated gradient background
    aurora = page.background === 'aurora';
    bg = aurora ? null : backgroundUrl(page.background);
    glass = page.backgroundGlass ?? 50;
    content = (
      <AsyncView
        key={page.id}
        load={
          page.kind === 'floor'
            ? floorPageLoader
            : page.kind === 'plugin'
              ? pluginPageLoader(page.pluginId)
              : gridPageLoader
        }
        props={{ pageId: page.id }}
      />
    );
    // a plugin page has no layout to edit: its ✎ explains that instead
    if (page.kind === 'plugin')
      content = (
        <>
          {content}
          <PluginPageFab pluginId={page.pluginId} />
        </>
      );
  }

  const s = settings.value;
  const d = new Date(minuteTick.value);
  // deliberately the VIEWING device's clock, not the dashboard timezone: this
  // dims the screen in front of you because the room is dark, which has
  // nothing to do with what time it is at the house
  const cur = d.getHours() * 60 + d.getMinutes();
  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h % 24) * 60 + (m || 0);
  };
  const start = toMin(s.nightDimStart);
  const end = toMin(s.nightDimEnd);
  // window may wrap past midnight (22:00 → 07:00)
  const inWindow = start <= end ? cur >= start && cur < end : cur >= start || cur < end;
  // user activity lifts both night features; they return after the idle time
  const idle = useIdle(s.nightDimResume * 60_000);
  // kiosk: drift back to the primary (first) page when left elsewhere
  const primaryId = pages[0]?.id;
  // a room opened from a floor tab (page/room) counts as elsewhere
  const onPrimary =
    route !== 'settings' &&
    !route.includes('/') &&
    (pages.find((p) => p.id === route) ?? pages[0])?.id === primaryId;
  useReturnHome(onPrimary, primaryId, s.returnHomeMinutes);
  useFloorTabsSync();
  // water alarm: detected water jumps to the main page and keeps the screen
  // awake and bright (no night dim, no screensaver) until the alert is cleared
  // and the sensors are dry, and for the idle time after that
  const water = useWaterAlarmOn();
  const waterAwake = useWaterWake(water, onPrimary, primaryId, s.nightDimResume * 60_000);
  // the door camera view (someone at the door) also lifts both
  const nightIdle = inWindow && idle && !waterAwake && !doorCamOpen.value;
  const nightDim = s.nightDim && nightIdle;
  // the screensaver shares the night window + idle trigger but toggles on its
  // own; when active it fully covers the dashboard (its own opaque base), so
  // it supersedes the partial dim overlay above it
  const showSaver = s.screensaver && nightIdle;

  return (
    <div class={aurora ? 'shell on-aurora' : 'shell'}>
      {bg && (
        <div
          class="page-bg"
          style={{
            backgroundImage: `url(${bg})`,
            '--bg-blur': `${Math.round((glass / 100) * 28)}px`,
          }}
        />
      )}
      {aurora && <AuroraBackground />}
      {/* a page's own background wins; otherwise the look's photo/sky */}
      {!bg && !aurora && s.lookBg === 'photo' && <LookBackground />}
      <WeatherLook />
      <WeatherEffects paused={showSaver} />
      <StatusBanner />
      <Nav />
      <main class="shell-main">
        {header !== null && <PageHeader title={header} skip={skip} />}
        {content}
      </main>
      {nightDim && (
        <div
          class="night-overlay"
          style={{ background: `rgba(0, 0, 0, ${s.nightDimAmount / 100})` }}
          aria-hidden="true"
        />
      )}
      {showSaver && (
        <Screensaver
          brightness={s.screensaverBrightness}
          speed={s.screensaverSpeed}
          intensity={s.screensaverIntensity}
        />
      )}
      <DryerAlarm />
      <PackageAlarm />
      <InternetAlarm />
      <DoorCam />
      <WaterAlarm />
      {s.idleDebug && <IdleDebugOverlay nightActive={nightDim || showSaver} />}
      <ToastHost />
      <UnlockedBadge />
      <PinPromptHost />
      <KeyboardHost />
    </div>
  );
}
