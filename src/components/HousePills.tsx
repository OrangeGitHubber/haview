import { useEffect, useState } from 'preact/hooks';
import type { HassEntity } from '../lib/types';
import type { HeaderAlert, HeaderOptions } from '../lib/settings';
import { AlertPill } from '../elements/AlertPill';
import { useWetSensors } from '../lib/ha/water';
import { DevicePopup } from '../elements/DevicePopup';
import { HouseListDialog, type HouseList } from './HouseListDialog';
import { isLightEntity, isLightSwitch } from '../lib/lightish';
import { ensureLabels, labelName } from '../lib/ha/labels';
import { labelsOf, ensureRegFlags, isSettingEntity, regFlags } from '../lib/ha/registryFlags';
import { useEntitiesByDomain } from '../lib/ha/entities';
import { MdiIcon } from './MdiIcon';
import { PlexPopup } from './PlexPopup';
import { BatteryDialog } from './BatteryDialog';
import { useBatteryPill } from '../lib/ha/batteries';
import { UsenetDialog } from './UsenetDialog';
import { useUsenetBlock, fmtGb, type UsenetBlock } from '../lib/ha/usenet';
import { SystemAlertPill } from './SystemAlertPill';
import { BatteryReplacedDialog } from './BatteryReplacedDialog';
import { useReplacedQuestions, type ReplacedQuestion } from '../lib/ha/batteryReplaced';
import { VacuumHelpDialog } from './VacuumHelpDialog';
import { useFullBins, useStuckVacuums, type StuckVacuum } from '../lib/ha/vacuumHelp';
import { DryerDialog } from './DryerDialog';
import { fmtRun, useDryer, type Dryer } from '../lib/ha/dryer';
import { useMinuteTick } from '../lib/alertsFeed';
import { PackagesDialog } from './PackagesDialog';
import { usePackages, type Packages } from '../lib/ha/packages';
import styles from './pageHeader.module.css';

interface Chip {
  key: string;
  text: string;
  icon: string;
  tone?: 'warm' | 'warn' | 'ok' | 'media' | 'battery' | 'batteryNew' | 'packages';
  /** tooltip */
  hint?: string;
  /** tapping lists these (house pills) or opens this entity (alert pills) */
  list?: HouseList;
  entityId?: string;
  /** a Plex stream: tapping opens the now-playing popup */
  plex?: { user: string; player: string; title: string };
  /** the low-battery pill: tapping opens the battery list */
  battery?: boolean;
  /** the Usenet-block pill: tapping opens the "new block" form */
  usenet?: boolean;
  /** the "new batteries?" pill: tapping asks per device */
  batteryNew?: boolean;
  /** the stuck-vacuum pill: tapping opens the vacuums that need a hand */
  vacuums?: boolean;
  /** the full-bin pill: tapping opens the vacuums to empty */
  vacuumBin?: boolean;
  /** the dryer pill: tapping shows the times, and Clear once it is done */
  dryer?: boolean;
  /** the packages pill: tapping lists them */
  packages?: boolean;
}

const OPEN_CLASSES = new Set(['door', 'garage_door', 'opening', 'window']);

/** lights on, locks, open doors and windows, across the whole house */
/**
 * The lights the "lights on" pill counts: not light groups (they would count
 * their members twice) and not device settings such as status LEDs and
 * button backlights (HA's entity category), unless changed per light in the
 * header options (header.lightCount).
 */
export function useCountedLights(h: HeaderOptions): HassEntity[] {
  const lightEnts = useEntitiesByDomain('light').value.filter(isLightEntity);
  const switches = useEntitiesByDomain('switch').value;
  // registry flags for every light and switch: entity category (device
  // settings are left out) and labels (a switch labelled "Light" counts)
  const ids = [...lightEnts, ...switches].map((l) => l.entity_id).join(',');
  useEffect(() => ensureRegFlags(ids ? ids.split(',') : []), [ids]);
  const flags = regFlags.value;
  const lights = [
    ...lightEnts,
    // smart wall switches and lamp plugs: with the light label, or named "… light" / "… lamp"
    ...switches.filter((sw) => isLightSwitch(sw, labelsOf(sw.entity_id))),
  ];
  return lights.filter((l) => {
    const own = h.lightCount[l.entity_id];
    if (own !== undefined) return own;
    // until the registry answers, leave unknown lights out (no 3 → 0 flicker)
    return !!flags[l.entity_id] && !isSettingEntity(l.entity_id);
  });
}

/** attributes of HA's Plex sensor that are not sessions */
const PLEX_SKIP = new Set([
  'unit_of_measurement',
  'friendly_name',
  'icon',
  'device_class',
  'state_class',
  'attribution',
]);

/**
 * Who is watching Plex, from HA's Plex server sensor (unit "watching"): its
 * attributes are one per stream, "<user> - <player>": "<title>". Covers
 * every player, at home or away.
 */
export function plexSessions(
  sensors: HassEntity[],
): { key: string; user: string; player: string; title: string; entityId: string }[] {
  const out = [];
  for (const s of sensors) {
    if (s.attributes.unit_of_measurement !== 'watching' || !(Number(s.state) > 0)) continue;
    for (const [k, v] of Object.entries(s.attributes)) {
      if (PLEX_SKIP.has(k) || typeof v !== 'string') continue;
      const cut = k.indexOf(' - ');
      out.push({
        key: `plex:${s.entity_id}:${k}`,
        user: cut > 0 ? k.slice(0, cut) : k,
        player: cut > 0 ? k.slice(cut + 3) : '',
        title: v,
        entityId: s.entity_id,
      });
    }
  }
  return out;
}

function useHouseChips(h: HeaderOptions): Chip[] {
  const locks = useEntitiesByDomain('lock').value;
  const sensors = useEntitiesByDomain('sensor').value;
  const binaries = useEntitiesByDomain('binary_sensor').value;
  const covers = useEntitiesByDomain('cover').value;
  const real = useCountedLights(h);
  const on = real.filter((l) => l.state === 'on');
  const live = locks.filter((l) => l.state !== 'unavailable' && l.state !== 'unknown');
  const unlocked = live.filter((l) => l.state !== 'locked');
  const open = [
    ...binaries.filter(
      (b) => b.state === 'on' && OPEN_CLASSES.has(String(b.attributes.device_class)),
    ),
    ...covers.filter((c) => {
      const dc = c.attributes.device_class;
      return (dc === 'garage' || dc === 'door' || dc === 'gate') && c.state === 'open';
    }),
  ];
  // garage doors get their own pill ("Garage door open"), so the doors pill
  // is only ordinary doors and windows. A garage door is HA's device class
  // garage_door (binary sensor, "Show as: Garage door") or garage (cover).
  const isGarage = (e: HassEntity) => {
    const dc = String(e.attributes.device_class);
    return dc === 'garage_door' || dc === 'garage';
  };
  const garage = open.filter(isGarage);
  const doors = open.filter((e) => !isGarage(e));
  const ids = (es: HassEntity[]) => es.map((e) => e.entity_id);
  const chips: Chip[] = [];
  if (h.lights)
    chips.push(
      on.length
        ? {
            key: 'lights',
            text: `${on.length} light${on.length > 1 ? 's' : ''} on`,
            icon: 'mdi:lightbulb-on',
            tone: 'warm',
            list: { kind: 'lights', title: 'Lights on', ids: ids(on) },
          }
        : { key: 'lights', text: 'Lights off', icon: 'mdi:lightbulb-outline' },
    );
  if (h.lightGroups.length) ensureLabels();
  // extra light groups by HA label ("Kids lights"): a pill while any is on
  for (const g of h.lightGroups) {
    if (!g.label) continue;
    const gOn = on.filter((l) => labelsOf(l.entity_id).includes(g.label));
    if (!gOn.length) continue;
    const name = g.name.trim() || labelName(g.label);
    chips.push({
      key: `lg-${g.id}`,
      text: `${gOn.length} ${name.toLowerCase()} on`,
      icon: 'mdi:lightbulb-group',
      tone: 'warm',
      list: { kind: 'lights', title: `${name} on`, ids: ids(gOn) },
    });
  }
  // the lock itself (bolt out or not); only while one is unlocked. Whether
  // the door is open is the door sensor's pill below.
  if (h.locks && unlocked.length)
    chips.push({
      key: 'locks',
      text: `${unlocked.length} unlocked`,
      icon: 'mdi:lock-open-variant',
      tone: 'warn',
      list: { kind: 'locks', title: 'Unlocked', ids: ids(unlocked) },
    });
  if (h.open && doors.length) {
    const kinds = new Set(
      doors.map((e) => (String(e.attributes.device_class) === 'window' ? 'window' : 'door')),
    );
    const noun = kinds.size === 1 ? [...kinds][0] : 'door';
    const text =
      kinds.size === 1
        ? `${doors.length} ${noun}${doors.length > 1 ? 's' : ''} open`
        : `${doors.length} doors/windows open`;
    chips.push({
      key: 'open',
      text,
      icon: 'mdi:door-open',
      tone: 'warn',
      list: { kind: 'open', title: 'Open', ids: ids(doors) },
    });
  }
  if (h.garage && garage.length)
    chips.push({
      key: 'garage',
      text:
        garage.length === 1 ? 'Garage door open' : `${garage.length} garage doors open`,
      hint: garage.map((e) => e.attributes.friendly_name ?? e.entity_id).join(', '),
      icon: 'mdi:garage-open-variant',
      tone: 'warn',
      list: { kind: 'open', title: 'Garage doors open', ids: ids(garage) },
    });
  if (h.plex)
    for (const p of plexSessions(sensors))
      chips.push({
        key: p.key,
        text: `${p.user} · ${p.title}`,
        hint: `${p.user} is watching ${p.title}${p.player ? ` on ${p.player}` : ''}`,
        icon: 'mdi:plex',
        tone: 'media',
        entityId: p.entityId,
        plex: { user: p.user, player: p.player, title: p.title },
      });
  return chips;
}

function batteryChip(pill: ReturnType<typeof useBatteryPill>): Chip | null {
  const n = pill.low.length;
  if (!n || pill.cleared) return null;
  return {
    key: 'battery',
    text: n === 1 ? `${pill.low[0].name} battery low` : `${n} batteries low`,
    hint: pill.low.map((b) => `${b.name}${b.level !== null ? ` ${Math.round(b.level)}%` : ''}`).join(', '),
    icon: 'mdi:battery-alert-variant-outline',
    tone: 'battery',
    battery: true,
  };
}

function usenetChip(b: UsenetBlock | null): Chip | null {
  if (!b?.low) return null;
  return {
    key: 'usenet',
    text: b.serverOn ? `Usenet: ${fmtGb(b.left)} left` : 'Usenet block used up',
    hint: 'The prepaid Usenet block is almost used up. Tap to add a new block.',
    icon: 'mdi:download-network-outline',
    tone: 'warn',
    usenet: true,
  };
}

function batteryNewChip(qs: ReplacedQuestion[]): Chip | null {
  if (!qs.length) return null;
  return {
    key: 'batteryNew',
    text: qs.length === 1 ? `${qs[0].name}: new batteries?` : `${qs.length} new batteries?`,
    hint: 'Battery level jumped up: tap to say whether the batteries were replaced',
    icon: 'mdi:battery-sync-outline',
    tone: 'batteryNew',
    batteryNew: true,
  };
}

/** the pill stays one line: a long story is for the dialog */
const SHORT_PROBLEM = 38;

function vacuumChip(stuck: StuckVacuum[]): Chip | null {
  if (!stuck.length) return null;
  const [v] = stuck;
  const what = v.problem && v.problem.length <= SHORT_PROBLEM ? v.problem : null;
  return {
    key: 'vacuums',
    text:
      stuck.length > 1
        ? `${stuck.length} vacuums need help`
        : what
          ? `${v.name}: ${what}`
          : `${v.name} needs help`,
    hint: stuck.map((x) => `${x.name}: ${x.problem ?? 'needs help'}`).join(', '),
    icon: 'mdi:robot-vacuum-alert',
    tone: 'warn',
    vacuums: true,
  };
}

function binChip(full: StuckVacuum[]): Chip | null {
  if (!full.length) return null;
  return {
    key: 'vacuumBin',
    text: full.length > 1 ? `${full.length} vacuum bins are full` : `${full[0].name}: empty the bin`,
    hint: full.map((x) => `${x.name}: ${x.problem}`).join(', '),
    icon: 'mdi:delete-alert-outline',
    tone: 'battery',
    vacuumBin: true,
  };
}

/** "Dryer · 42 min" while it runs, then "Dryer is done" until it was cleared */
function dryerChip(d: Dryer | null, now: number): Chip | null {
  if (!d) return null;
  const running = d.state === 'running';
  return {
    key: 'dryer',
    text: !running
      ? 'Dryer is done'
      : d.since
        ? `Dryer · ${fmtRun((now - d.since.getTime()) / 60_000)}`
        : 'Dryer running',
    hint: running ? 'The dryer is running' : 'The dryer is done: tap to clear',
    icon: 'mdi:tumble-dryer',
    tone: running ? 'packages' : 'ok',
    dryer: true,
  };
}

/** "1 today · 4 on the way"; late ones first, delivered ones only when nothing else is left */
function packagesChip({ items }: Packages): Chip | null {
  const n = (g: string) => items.filter((p) => p.group === g).length;
  const [late, today, coming, done] = [n('late'), n('today'), n('coming'), n('delivered')];
  const parts = [
    late && `${late} late`,
    today && `${today} today`,
    coming && `${coming} on the way`,
  ].filter(Boolean);
  if (!parts.length && !done) return null;
  const some = (k: number) => (k === 1 ? '1 package' : `${k} packages`);
  return {
    key: 'packages',
    text: !parts.length
      ? `${some(done)} delivered`
      : parts.length === 1
        ? (parts[0] as string).replace(/^\d+/, some(late || today || coming))
        : parts.join(' · '),
    hint: items.map((p) => [p.shop, p.what].filter(Boolean).join(': ')).join('\n'),
    icon: today ? 'mdi:truck-delivery-outline' : 'mdi:package-variant-closed',
    tone: late ? 'battery' : parts.length ? 'packages' : 'ok',
    packages: true,
  };
}

/** the wet water sensors a rule of the profile's own doesn't already show */
export function useWetItems(rules: HeaderAlert[]) {
  return useWetSensors()
    .filter((id) => !rules.some((a) => a.entityId === id && a.op === 'on'))
    .map((id) => ({ id: `water:${id}`, entityId: id, op: 'on' as const }));
}

/**
 * The pills themselves and the popups behind them, in one fragment: the page
 * header and the Heads-up card show the same ones. `h` says which house pills
 * are wanted, `rules` which "show while…" pills. Renders nothing at all while
 * there is nothing to show.
 */
export function HousePills({
  h,
  rules,
  wet,
  quiet = true,
}: {
  h: HeaderOptions;
  rules: HeaderAlert[];
  /** wet sensors to show first (useWetItems) */
  wet: ReturnType<typeof useWetItems>;
  /** also the grey "Lights off" pill, which only says that nothing is on */
  quiet?: boolean;
}) {
  const battery = useBatteryPill();
  const batChip = h.battery ? batteryChip(battery) : null;
  const usenet = useUsenetBlock();
  const netChip = h.usenet ? usenetChip(usenet) : null;
  const questions = useReplacedQuestions();
  const newChip = h.batteryNew ? batteryNewChip(questions) : null;
  const stuck = useStuckVacuums();
  const vacChip = h.vacuums ? vacuumChip(stuck) : null;
  const bins = useFullBins();
  const fullChip = h.vacuumBin ? binChip(bins) : null;
  const dryer = useDryer();
  const dryTick = useMinuteTick();
  const dryChip = h.dryer ? dryerChip(dryer, Math.max(dryTick, Date.now())) : null;
  const packs = usePackages();
  const packChip = h.packages ? packagesChip(packs) : null;
  const house = useHouseChips(h);
  const chips = [
    ...(vacChip ? [vacChip] : []),
    ...house.filter((c) => quiet || c.list || c.entityId),
    ...(dryChip ? [dryChip] : []),
    ...(fullChip ? [fullChip] : []),
    ...(batChip ? [batChip] : []),
    ...(newChip ? [newChip] : []),
    ...(netChip ? [netChip] : []),
    ...(packChip ? [packChip] : []),
  ];
  // titles of the blue Plex pills: a TV's own pill showing the same stream hides
  const plexTitles = chips.filter((c) => c.plex).map((c) => c.plex!.title);
  const [list, setList] = useState<HouseList | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [plex, setPlex] = useState<{
    user: string;
    player: string;
    title: string;
    entityId: string;
  } | null>(null);
  const [batOpen, setBatOpen] = useState(false);
  const [netOpen, setNetOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [vacOpen, setVacOpen] = useState(false);
  const [binOpen, setBinOpen] = useState(false);
  const [dryOpen, setDryOpen] = useState(false);
  const [packOpen, setPackOpen] = useState(false);
  return (
    <>
      {/* wet water sensors first (water alarm), unless a rule already shows them */}
      {wet.map((it) => (
        <AlertPill key={it.id} item={it} />
      ))}
      {rules.map((it) => (
        <AlertPill key={it.id} item={it} plexTitles={plexTitles} />
      ))}
      {/* unread System alerts (Slack, Discord, webhooks): the bell */}
      {h.systemAlerts && <SystemAlertPill />}
      {chips.map((c) => {
        const cls = `${styles.chip}${c.tone ? ` ${styles[c.tone]}` : ''}`;
        const inner = (
          <>
            <MdiIcon names={[c.icon]} class={styles.chipIcon} />
            {c.text}
          </>
        );
        const onTap = c.battery
          ? () => setBatOpen(true)
          : c.usenet
          ? () => setNetOpen(true)
          : c.batteryNew
          ? () => setNewOpen(true)
          : c.vacuums
          ? () => setVacOpen(true)
          : c.vacuumBin
          ? () => setBinOpen(true)
          : c.dryer
          ? () => setDryOpen(true)
          : c.packages
          ? () => setPackOpen(true)
          : c.list
          ? () => setList(c.list ?? null)
          : c.plex && c.entityId
            ? () => setPlex({ ...c.plex!, entityId: c.entityId! })
          : c.entityId
            ? () => setDetails(c.entityId ?? null)
            : null;
        return onTap ? (
          <button
            key={c.key}
            type="button"
            class={`${cls} ${styles.tap}`}
            onClick={onTap}
            title={c.hint}
          >
            {inner}
          </button>
        ) : (
          <span key={c.key} class={cls} title={c.hint}>
            {inner}
          </span>
        );
      })}
      {list && <HouseListDialog list={list} onClose={() => setList(null)} />}
      {details && <DevicePopup entityId={details} onClose={() => setDetails(null)} />}
      {batOpen && battery.low.length > 0 && (
        <BatteryDialog pill={battery} onClose={() => setBatOpen(false)} />
      )}
      {netOpen && usenet && <UsenetDialog block={usenet} onClose={() => setNetOpen(false)} />}
      {newOpen && questions.length > 0 && (
        <BatteryReplacedDialog questions={questions} onClose={() => setNewOpen(false)} />
      )}
      {vacOpen && <VacuumHelpDialog stuck={stuck} onClose={() => setVacOpen(false)} />}
      {binOpen && <VacuumHelpDialog stuck={bins} bin onClose={() => setBinOpen(false)} />}
      {dryOpen && <DryerDialog dryer={dryer} onClose={() => setDryOpen(false)} />}
      {packOpen && <PackagesDialog packages={packs} onClose={() => setPackOpen(false)} />}
      {plex && (
        <PlexPopup
          user={plex.user}
          player={plex.player}
          title={plex.title}
          entityId={plex.entityId}
          onClose={() => setPlex(null)}
        />
      )}
    </>
  );
}
