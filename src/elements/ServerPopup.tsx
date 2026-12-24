import { useEffect, useMemo, useState } from 'preact/hooks';
import { Modal } from '../components/Modal';
import { fontScaleOf } from '../lib/fontSizePresets';
import { useEntity } from '../lib/ha/entities';
import { deviceName, devices, ensureRegistries, entityEntries, registriesLoaded, type DeviceEntry } from '../lib/ha/registries';
import { settings } from '../lib/settings';
import { useAutoClose } from '../lib/useAutoClose';
import { PopupFor } from './PopupFor';
import { RANGES } from './useServerTrend';
import { Head, Zone, type Ctx } from './serverParts';
import { CloseTimer } from './ThermostatPopup';
import {
  autoDetail,
  cleanMetrics,
  serverName,
  suggest,
  ZONE_OF,
  type DeviceLike,
  type ServerMetric,
  type ServerOptions,
} from './serverModel';
import el from './elements.module.css';
import s from './serverCard.module.css';

export const likeOf = (d: DeviceEntry): DeviceLike => ({
  id: d.id,
  name: deviceName(d),
  manufacturer: d.manufacturer,
  model: d.model,
  sw_version: d.sw_version,
});

/**
 * What the big view shows: its own list when one was picked, otherwise the
 * card's metrics plus the rest of what the machine has (autoDetail). That
 * needs Home Assistant's device list, loaded the first time it is asked for.
 */
export function useDetailMetrics(o: ServerOptions): { metrics: ServerMetric[]; auto: boolean; loading: boolean } {
  const own = o.detail?.metrics;
  const auto = !Array.isArray(own);
  const wants = auto && !!o.deviceId;
  useEffect(() => {
    if (wants) ensureRegistries();
  }, [wants]);
  const device = wants ? devices.value.find((d) => d.id === o.deviceId) : undefined;
  const entries = wants ? entityEntries.value : null;
  // the suggestions look at the entities' states: again once those are in
  // (they come all at once, so one entity tells)
  const probe =
    cleanMetrics(o.metrics).find((m) => m.entity)?.entity ??
    entries?.find((en) => en.device_id === o.deviceId && en.disabled_by === null)?.entity_id;
  const live = wants && !!probe && !!useEntity(probe).value;
  const metrics = useMemo(() => {
    if (!auto) return cleanMetrics(own);
    const card = cleanMetrics(o.metrics);
    if (!device || !entries) return card;
    return autoDetail(card, suggest(likeOf(device), entries, (id) => useEntity(id).peek()).metrics);
  }, [own, o.metrics, device, entries, live]);
  return { metrics, auto, loading: wants && !registriesLoaded.value };
}

/**
 * A machine's big view: the Server card's parts with room to spare. Dials get
 * a trend with its peak (last hour, 24 hours or 7 days), containers and VMs
 * their names. Tap a reading for its
 * details; closing those comes back here. Closes by itself like the other
 * popups (header.weatherClose), except when opened from the card's settings.
 */
export function ServerPopup({
  options: o,
  onClose,
  preview = false,
}: {
  options: ServerOptions;
  onClose: () => void;
  preview?: boolean;
}) {
  const { metrics, loading } = useDetailMetrics(o);
  const [popup, setPopup] = useState<string | null>(null);
  const [hours, setHours] = useState<number>(24);
  // Home Assistant slow or gone: after a moment, show what the card has
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(t);
  }, []);
  const secs = preview ? 0 : settings.value.header.weatherClose;
  const round = useAutoClose(secs, onClose);

  const ctx: Ctx = { deviceName: o.deviceName ?? '', open: (id) => setPopup(id), big: true, hours };
  const inZone = (z: string) => metrics.filter((m) => ZONE_OF[m.show] === z);
  const trends = metrics.some((m) => ZONE_OF[m.show] === 'top' || m.show === 'meter');
  // a machine with only a few readings gets a smaller window
  const few = inZone('top').length <= 3 && !metrics.some((m) => m.show === 'dots' || m.show === 'bays');
  const style = { '--card-scale': String(fontScaleOf(o.detail?.fontScale)) } as Record<string, string>;

  return (
    <Modal onClose={onClose} maxWidth={few ? 720 : 1180} label={serverName(o)}>
      <div class={`${s.server} ${s.big}`} style={style}>
        <Head o={o} metrics={metrics}>
          <button type="button" class={`${el.closeBtn} ${s.bigClose}`} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </Head>
        {loading && !waited ? (
          <p class={s.note}>Reading the machine…</p>
        ) : metrics.length === 0 ? (
          <p class={s.note}>Nothing to show yet. Add readings to the big view in this card's settings.</p>
        ) : (
          <div class={s.bigBody}>
            {trends && (
              <span class={`${el.seg} ${s.range}`} role="group" aria-label="Period of the trends">
                {RANGES.map(([h, label]) => (
                  <button
                    key={h}
                    type="button"
                    class={`${el.segBtn}${hours === h ? ` ${el.segOn}` : ''}`}
                    aria-pressed={hours === h}
                    onClick={() => setHours(h)}
                  >
                    {label}
                  </button>
                ))}
              </span>
            )}
            <Zone metrics={inZone('top')} ctx={ctx} cls={s.top} />
            <Zone metrics={inZone('middle')} ctx={ctx} cls={s.middle} />
            <Zone metrics={inZone('bottom')} ctx={ctx} cls={s.bottom} />
          </div>
        )}
      </div>
      <CloseTimer secs={secs} round={round} />
      {popup && <PopupFor entityId={popup} onClose={() => setPopup(null)} />}
    </Modal>
  );
}
