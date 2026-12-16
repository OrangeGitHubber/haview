import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { useEntity } from '../lib/ha/entities';
import { useWetSensors } from '../lib/ha/water';
import { settings } from '../lib/settings';
import { StreamModal } from '../views/cameras/StreamModal';

/** true while the door camera view is open: Shell keeps the screen awake
    (no night dim, no screensaver) meanwhile */
export const doorCamOpen = signal(false);

/**
 * Door camera takeover (settings.doorCam). When the trigger, a UniFi Protect
 * "person detected" sensor that Home Assistant already has, turns on, a big
 * live view of the chosen camera opens over every page, the night dim and the
 * screensaver. It stays while the person is seen and closes holdSec after the
 * sensor clears; a new detection meanwhile keeps it open. ✕, Escape or a tap
 * beside it closes it early, and it then waits for the next detection. A water
 * alarm wins: the view stays closed while anything is wet.
 */
export function DoorCam() {
  const opts = settings.value.doorCam;
  const trigger = useEntity(opts.trigger).value;
  const camera = useEntity(opts.camera).value;
  const wet = useWetSensors().length > 0;
  const [open, setOpen] = useState(false);
  const was = useRef<string | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const seen = trigger?.state === 'on';

  useEffect(() => {
    const prev = was.current;
    was.current = trigger?.state;
    if (!opts.on) return;
    // a rising edge only: a sensor that is already on when the page loads,
    // or after the view was closed by hand, doesn't open it again
    if (seen && prev !== undefined && prev !== 'on') {
      window.clearTimeout(timer.current);
      setOpen(true);
    } else if (!seen && prev === 'on') {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setOpen(false), opts.holdSec * 1000);
    }
  }, [trigger?.state, opts.on]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = open && opts.on && !wet && !!camera;
  useEffect(() => {
    doorCamOpen.value = show;
  }, [show]);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);

  if (!show || !camera) return null;
  return (
    <StreamModal
      entity={camera}
      onClose={close}
      takeover
      title={seen ? 'Someone is at the door' : 'Front door'}
    />
  );
}
