import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { signal } from '@preact/signals';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { useWetSensors } from '../lib/ha/water';
import { placesOf } from '../lib/ha/areaOf';
import { settings } from '../lib/settings';
import { LiveVideo } from '../views/cameras/StreamModal';
import styles from '../views/cameras/cameras.module.css';

/** true while the door camera view is open: Shell keeps the screen awake
    (no night dim, no screensaver) meanwhile */
export const doorCamOpen = signal(false);

/** the camera's own name when it has no area: "Doorbell Pro High resolution
    channel" → "Doorbell Pro" */
export function cameraName(friendly: string | undefined, id: string): string {
  const n = friendly ?? id.replace(/^camera\./, '').replace(/_/g, ' ');
  return n.replace(/\s+(high|medium|low)\s+resolution\s+channel$/i, '').trim() || n;
}

/** UniFi Protect smart detection sensors: on while the camera sees a person */
export const PERSON_DETECTED = /^binary_sensor\.[a-z0-9_]+_person_detected$/;

/** one chosen camera: its person sensor, the camera shown, how long it stays */
interface DoorCamEntry {
  trigger: string;
  camera: string;
  holdSec: number;
}

/** the camera that belongs to a person sensor: same name start
    (binary_sensor.doorbell_pro_person_detected → camera.doorbell_pro_…),
    the medium resolution channel first (720p: quick to start and light to
    decode, where a 4K high channel stutters on a Raspberry Pi), then high,
    then low; package cameras and unavailable ones last */
export function cameraFor(
  trigger: string,
  cams: { entity_id: string; state: string }[],
): string | null {
  const stem = trigger.replace(/^binary_sensor\./, '').replace(/_person_detected$/, '');
  const score = (c: { entity_id: string; state: string }) =>
    (c.state === 'unavailable' ? 0 : 4) +
    (/medium_resolution/.test(c.entity_id) ? 3 : /high_resolution/.test(c.entity_id) ? 2 : 0) +
    (/package/.test(c.entity_id) ? 0 : 1);
  const hits = cams
    .filter((c) => c.entity_id.slice('camera.'.length).includes(stem))
    .sort((a, b) => score(b) - score(a));
  return hits[0]?.entity_id ?? null;
}

/**
 * Door camera takeover (settings.doorCam). When a camera's trigger, a UniFi
 * Protect "person detected" sensor that Home Assistant already has, turns on,
 * a big live view of that camera opens over every page, the night dim and the
 * screensaver. It stays while the person is seen and closes the camera's
 * holdSec after the sensor clears; a new detection meanwhile keeps it open.
 * Several cameras at once sit side by side (2×2 for 3 or 4), in the order
 * they saw someone. The title names the cameras' Home Assistant areas. ✕,
 * Escape or a tap beside it closes them all; each then waits for its next
 * detection. A water alarm wins: the view stays closed while anything is wet.
 */
export function DoorCam() {
  const opts = settings.value.doorCam;
  const cameras = useEntitiesByDomain('camera').value;
  const o = {
    on: opts.on,
    cams: opts.triggers
      .map((trigger) => ({ trigger, camera: cameraFor(trigger, cameras) ?? '', holdSec: opts.holdSec }))
      .filter((c) => c.camera),
  };
  const wet = useWetSensors().length > 0;
  /** open cameras (trigger ids), oldest first */
  const [open, setOpen] = useState<string[]>([]);
  const timers = useRef(new Map<string, number>());

  const start = useCallback((trigger: string) => {
    window.clearTimeout(timers.current.get(trigger));
    timers.current.delete(trigger);
    setOpen((l) => (l.includes(trigger) ? l : [...l, trigger]));
  }, []);
  const stop = useCallback((trigger: string, holdSec: number) => {
    window.clearTimeout(timers.current.get(trigger));
    timers.current.set(
      trigger,
      window.setTimeout(() => {
        timers.current.delete(trigger);
        setOpen((l) => l.filter((t) => t !== trigger));
      }, holdSec * 1000),
    );
  }, []);
  const closeAll = useCallback(() => {
    for (const t of timers.current.values()) window.clearTimeout(t);
    timers.current.clear();
    setOpen([]);
  }, []);
  useEffect(() => closeAll, []);

  const shown = o.on && !wet ? open.map((t) => o.cams.find((c) => c.trigger === t)).filter(
    (c): c is DoorCamEntry => !!c,
  ) : [];
  useEffect(() => {
    doorCamOpen.value = shown.length > 0;
  }, [shown.length]);

  return (
    <>
      {o.on &&
        o.cams.map((c) => (
          <Watch key={c.trigger} cam={c} onStart={start} onStop={stop} />
        ))}
      {shown.length > 0 && <Takeover cams={shown} onClose={closeAll} />}
    </>
  );
}

/** follows one camera's person sensor: on (rising edge only) → start, off →
    stop after its hold. A sensor already on at page load doesn't open it. */
function Watch({
  cam,
  onStart,
  onStop,
}: {
  cam: DoorCamEntry;
  onStart: (trigger: string) => void;
  onStop: (trigger: string, holdSec: number) => void;
}) {
  const state = useEntity(cam.trigger).value?.state;
  const was = useRef<string | undefined>(undefined);
  useEffect(() => {
    const prev = was.current;
    was.current = state;
    if (state === 'on' && prev !== undefined && prev !== 'on') onStart(cam.trigger);
    else if (state !== 'on' && prev === 'on') onStop(cam.trigger, cam.holdSec);
  }, [state]);
  return null;
}

function Takeover({ cams, onClose }: { cams: DoorCamEntry[]; onClose: () => void }) {
  const pressedBackdrop = useRef(false);
  const [areas, setAreas] = useState<Record<string, string | null>>({});
  const ids = cams.map((c) => c.camera);
  useEffect(() => {
    let live = true;
    placesOf(ids)
      .then((p) => {
        if (live) setAreas(Object.fromEntries(ids.map((id) => [id, p[id]?.area ?? null])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ids.join(',')]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const cols = cams.length > 1 ? 2 : 1;
  const rows = Math.ceil(cams.length / cols);
  // one camera: its own shape (doorbell 1600×1200 = 4:3); several: 16:9 tiles
  const first = useEntity(cams[0].camera).value?.attributes;
  const w = Number(first?.width);
  const h = Number(first?.height);
  const aspect = cams.length === 1 && w > 0 && h > 0 ? Math.min(Math.max(w / h, 0.5), 2.5) : 16 / 9;
  return createPortal(
    <div
      class={`${styles.modal} ${styles.takeover}`}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        class={styles.modalInner}
        style={{ '--cols': cols, '--rows': rows, '--aspect': aspect.toFixed(4) }}
        onClick={(e) => e.stopPropagation()}
      >
        <TakeoverHeader cams={cams} areas={areas} onClose={onClose} />
        <div class={styles.takeoverGrid}>
          {cams.map((c) => (
            <Pane key={c.trigger} cam={c} area={areas[c.camera]} labelled={cams.length > 1} />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function usePlace(cam: DoorCamEntry, area: string | null | undefined) {
  const camera = useEntity(cam.camera).value;
  const seen = useEntity(cam.trigger).value?.state === 'on';
  const name =
    area || cameraName(camera?.attributes.friendly_name as string | undefined, cam.camera);
  return { camera, seen, name };
}

function TakeoverHeader({
  cams,
  areas,
  onClose,
}: {
  cams: DoorCamEntry[];
  areas: Record<string, string | null>;
  onClose: () => void;
}) {
  return (
    <header class={styles.modalHeader}>
      <span>
        {cams.map((c, i) => (
          <HeaderName key={c.trigger} cam={c} area={areas[c.camera]} first={i === 0} />
        ))}
        <span class={styles.seenTag}>person detected</span>
      </span>
      <button class={styles.closeBtn} onClick={onClose} aria-label="Close">
        ✕
      </button>
    </header>
  );
}

function HeaderName({
  cam,
  area,
  first,
}: {
  cam: DoorCamEntry;
  area: string | null | undefined;
  first: boolean;
}) {
  const { name } = usePlace(cam, area);
  return (
    <>
      {first ? '' : ' · '}
      {name}
    </>
  );
}

function Pane({
  cam,
  area,
  labelled,
}: {
  cam: DoorCamEntry;
  area: string | null | undefined;
  labelled: boolean;
}) {
  const { camera, name } = usePlace(cam, area);
  if (!camera) return <div class={styles.videoWrap} />;
  return <LiveVideo entity={camera} label={labelled ? name : undefined} />;
}
