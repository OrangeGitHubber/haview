import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { settings } from '../../lib/settings';
import { displayName } from '../../lib/names';
import { useEntity } from '../../lib/ha/entities';
import { callSvc } from '../../lib/ha/service';
import { LIGHT_SERVICE_DOMAIN } from '../../lib/lightish';
import { useLongPress } from '../../lib/useLongPress';
import { spaceBelow } from '../../lib/spaceBelow';
import { EmptyState } from '../../components/EmptyState';
import { MdiIcon } from '../../components/MdiIcon';
import { Spinner } from '../../components/Spinner';
import { PopupFor } from '../../elements/PopupFor';
import type { HassEntity } from '../../lib/types';
import { loadHouse, type House } from './data';
import { houseOptions } from './options';
import { createHouse, type DoorState, type HouseScene, type LightLook } from './scene';
import styles from './house.module.css';

const known = (e: HassEntity | undefined) => !!e && !['unavailable', 'unknown'].includes(e.state);

function lightLook(e: HassEntity | undefined): LightLook {
  const on = known(e) && e!.state === 'on';
  const { brightness, rgb_color: rgb } = e?.attributes ?? {};
  return {
    on,
    level: typeof brightness === 'number' ? brightness / 255 : 1,
    rgb:
      Array.isArray(rgb) && rgb.length === 3 && rgb.every((v) => typeof v === 'number')
        ? (rgb as [number, number, number])
        : undefined,
  };
}

const doorState = (e: HassEntity | undefined): DoorState =>
  !known(e) ? 'unknown' : ['on', 'open', 'opening', 'closing'].includes(e!.state) ? 'open' : 'closed';

/** The House page: the scanned home in 3D with its lights and doors as they are now. */
export default function HousePage() {
  const [house, setHouse] = useState<House | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadHouse()
      .then(setHouse)
      .catch(() => setFailed(true));
  }, []);

  if (failed)
    return <EmptyState message="The house model could not be loaded. Reload the page to try again." />;
  if (house === undefined)
    return (
      <div class="view-loading">
        <Spinner />
      </div>
    );
  if (house === null)
    return (
      <EmptyState message="There is no house model on the haview server yet. The plugin guide explains how to add a scan of your home." />
    );
  return <Model house={house} />;
}

function Model({ house }: { house: House }) {
  const o = houseOptions();
  const page = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [scene, setScene] = useState<HouseScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [moved, setMoved] = useState(false);
  const [height, setHeight] = useState(0);
  const [popup, setPopup] = useState<string | null>(null);

  const tap = (entity: string) => {
    if (o.tap === 'switch' && house.lights.some((l) => l.entity === entity))
      void callSvc(LIGHT_SERVICE_DOMAIN, 'toggle', undefined, { entity_id: entity });
    else setPopup(entity);
  };
  // the scene is made once; it always calls the newest tap
  const tapNow = useRef(tap);
  tapNow.current = tap;

  useEffect(() => {
    if (!canvas.current) return;
    let made: HouseScene | null = null;
    let left = false;
    createHouse(canvas.current, house, {
      onTap: (e) => tapNow.current(e),
      onHold: setPopup,
      onMoved: setMoved,
    })
      .then((s) => {
        if (left) return s.dispose();
        made = s;
        setScene(s);
      })
      .catch((err) => {
        console.error('house model', err);
        if (!left) setFailed(true);
      });
    return () => {
      left = true;
      made?.dispose();
    };
  }, [house]);

  // the page is exactly as high as the screen leaves it
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(window.innerHeight - top - spaceBelow(el), 320));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (el.parentElement) ro.observe(el.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el || !scene) return;
    const ro = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    scene.resize(el.clientWidth, el.clientHeight);
    return () => ro.disconnect();
  }, [scene]);

  const lights = house.lights.map((l) => ({ ...l, e: useEntity(l.entity).value }));
  const doors = house.doors.map((d) => ({ ...d, e: useEntity(d.entity).value }));
  const looks = lights.map((l) => lightLook(l.e));
  const states = doors.map((d) => doorState(d.e));
  useEffect(() => {
    lights.forEach((l, i) => scene?.setLight(l.entity, looks[i]));
  }, [scene, JSON.stringify(looks)]);
  useEffect(() => {
    doors.forEach((d, i) => scene?.setDoor(d.entity, states[i]));
  }, [scene, states.join()]);
  useEffect(() => scene?.setFurniture(o.furniture), [scene, o.furniture]);

  const mode = settings.value.colorMode;
  useEffect(() => {
    // looks set the colours of the page, not only light or dark: ask the page
    scene?.setDaylight(getComputedStyle(document.documentElement).colorScheme.includes('light'));
  }, [scene, mode]);

  const on = looks.filter((l) => l.on).length;
  const open = states.filter((s) => s === 'open').length;
  // a door whose sensor is gone is never counted as closed
  const lost = states.filter((s) => s === 'unknown').length;

  return (
    <div class={styles.page} ref={page} style={height ? { height: `${height}px` } : undefined}>
      <p class={styles.sum} role="status">
        <strong>{on === 0 ? 'All lights are off' : on === 1 ? '1 light is on' : `${on} lights are on`}</strong>
        {doors.length > lost && (
          <span data-open={open > 0 || undefined}>
            {open > 0
              ? `${open} ${open === 1 ? 'door is' : 'doors are'} open`
              : lost === 0
                ? states.length === 1
                  ? 'Door closed'
                  : 'All doors closed'
                : 'Other doors closed'}
          </span>
        )}
        {lost > 0 && (
          <span>{lost === 1 ? '1 door sensor is offline' : `${lost} door sensors are offline`}</span>
        )}
      </p>
      <div class={styles.stage} ref={stage}>
        <canvas ref={canvas} role="img" aria-label="3D model of the home. The same lights are in the list below it" />
        {!scene && !failed && (
          <div class={styles.over}>
            <Spinner />
          </div>
        )}
        {failed && (
          <div class={styles.over}>
            <p>This screen can't show the 3D model. The lights below still work.</p>
          </div>
        )}
        {scene && moved && (
          <button class={styles.reset} onClick={() => scene.resetView()}>
            Reset view
          </button>
        )}
      </div>
      {scene && scene.unwatchedDoors > 0 && (
        <p class={styles.note}>
          {scene.unwatchedDoors === 1 ? 'A see-through door has' : 'See-through doors have'} no
          open/closed sensor.
        </p>
      )}
      <ul class={styles.list}>
        {lights.map((l) => (
          <Item key={l.entity} entity={l.entity} e={l.e} onTap={tap} onHold={setPopup} />
        ))}
        {doors.map((d, i) => (
          <Item key={d.entity} entity={d.entity} e={d.e} door={states[i]} onTap={tap} onHold={setPopup} />
        ))}
      </ul>
      {popup && <PopupFor entityId={popup} onClose={() => setPopup(null)} />}
    </div>
  );
}

const DOOR_TEXT: Record<DoorState, string> = { open: 'Open', closed: 'Closed', unknown: 'Offline' };

function Item({
  entity,
  e,
  door,
  onTap,
  onHold,
}: {
  entity: string;
  e: HassEntity | undefined;
  door?: DoorState;
  onTap: (entity: string) => void;
  onHold: (entity: string) => void;
}) {
  const press = useLongPress(() => onHold(entity));
  const look = lightLook(e);
  const dim = typeof e?.attributes.brightness === 'number';
  const active = door ? door === 'open' : look.on;
  const text = door
    ? DOOR_TEXT[door]
    : !known(e)
      ? 'Offline'
      : look.on
        ? dim
          ? `On · ${Math.max(1, Math.round(look.level * 100))}%`
          : 'On'
        : 'Off';
  return (
    <li>
      <button
        class={styles.item}
        data-on={active || undefined}
        data-door={door ? '' : undefined}
        aria-pressed={door ? undefined : active}
        {...press}
        onClick={() => onTap(entity)}
      >
        <MdiIcon names={door ? [active ? 'mdi:door-open' : 'mdi:door-closed'] : [active ? 'mdi:lightbulb-on' : 'mdi:lightbulb-outline']} />
        <span class={styles.name}>{displayName(e, entity)}</span>
        <span class={styles.state}>{text}</span>
      </button>
    </li>
  );
}
