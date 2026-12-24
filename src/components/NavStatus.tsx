import { useEffect, useState } from 'preact/hooks';
import { settings, type PageDef } from '../lib/settings';
import type { GridElement } from '../grid/types';
import { useEntitiesByDomain, useEntity } from '../lib/ha/entities';
import { placesOf, type EntityPlace } from '../lib/ha/areaOf';
import { helpOf } from '../lib/ha/vacuumHelp';
import { conditionLabel } from '../views/main/weather/weatherIcons';
import { ACTION_LABEL, actionOf, currentOf, deg } from '../elements/thermostatModel';
import { useCountedLights } from './HousePills';

/**
 * The live line under a page name in the navigation: what you would open the
 * page to see. A floor says how many of its lights are on; any other page
 * takes it from its first card that has something to say.
 */
interface Line {
  text: string;
  warn?: boolean;
}

const idsOf = (el: GridElement): string[] => {
  const v = el.options?.entityIds;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};

function thermostats(el: GridElement): Line | null {
  const all = useEntitiesByDomain('climate').value;
  const ids = idsOf(el);
  const list = (ids.length ? all.filter((e) => ids.includes(e.entity_id)) : all).filter(
    (e) => currentOf(e) !== null && actionOf(e) !== 'unknown',
  );
  if (!list.length) return null;
  // the one that is working says more than the first one
  const e =
    list.find((x) => actionOf(x) === 'heat' || actionOf(x) === 'cool') ??
    list.find((x) => x.entity_id === ids[0]) ??
    list[0];
  return { text: `${deg(currentOf(e))} · ${ACTION_LABEL[actionOf(e)]}` };
}

function vacuums(el: GridElement): Line | null {
  const all = useEntitiesByDomain('vacuum').value;
  const ids = idsOf(el);
  const list = ids.length ? all.filter((e) => ids.includes(e.entity_id)) : all;
  if (!list.length) return null;
  const stuck = list.filter((e) => helpOf(e)).length;
  if (stuck) return { text: `${stuck} need${stuck === 1 ? 's' : ''} help`, warn: true };
  const busy = list.filter((e) => e.state === 'cleaning').length;
  if (busy) return { text: `${busy} cleaning` };
  const docked = list.filter((e) => e.state === 'docked').length;
  return docked === list.length
    ? { text: docked === 1 ? 'Docked' : 'All docked' }
    : { text: `${docked} of ${list.length} docked` };
}

function weather(el: GridElement): Line | null {
  const own = el.options?.entityId;
  const id = (typeof own === 'string' && own) || settings.value.weather.entityId || '__none__';
  const w = useEntity(id).value;
  if (!w || w.state === 'unavailable') return null;
  const t = w.attributes.temperature;
  return { text: `${typeof t === 'number' ? `${Math.round(t)}° · ` : ''}${conditionLabel(w.state)}` };
}

function people(): Line | null {
  const ids = settings.value.presence.personIds;
  const list = useEntitiesByDomain('person').value.filter((p) =>
    ids ? ids.includes(p.entity_id) : p.state !== 'unknown',
  );
  if (!list.length) return null;
  const home = list.filter((p) => p.state === 'home').length;
  return { text: home === 0 ? 'Nobody home' : home === list.length ? 'All home' : `${home} home` };
}

function lineOf(el: GridElement): Line | null {
  switch (el.type) {
    case 'thermostat':
      return thermostats(el);
    case 'vacuums':
      return vacuums(el);
    case 'weather':
      return weather(el);
    case 'presence':
      return people();
    default:
      return null;
  }
}

function Text({ line }: { line: Line | null }) {
  if (!line) return null;
  return (
    <span class="nav-status" data-tone={line.warn ? 'warn' : undefined}>
      {line.text}
    </span>
  );
}

function FloorStatus({ page }: { page: PageDef }) {
  const lights = useCountedLights(settings.value.header);
  const ids = lights.map((l) => l.entity_id).join(',');
  const [places, setPlaces] = useState<Record<string, EntityPlace>>({});
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    placesOf(ids.split(','))
      .then((p) => alive && setPlaces(p))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [ids]);
  const mine = lights.filter((l) => places[l.entity_id]?.floor === page.floorName);
  if (!page.floorName || !mine.length) return null;
  const on = mine.filter((l) => l.state === 'on').length;
  return <Text line={{ text: on ? `${on} light${on > 1 ? 's' : ''} on` : 'Lights off' }} />;
}

export function NavStatus({ page }: { page: PageDef }) {
  if (page.kind === 'floor') return <FloorStatus page={page} />;
  if (page.kind !== 'grid') return null;
  for (const el of page.elements) {
    const line = lineOf(el);
    if (line) return <Text line={line} />;
  }
  return null;
}
