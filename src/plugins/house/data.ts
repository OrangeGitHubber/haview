import { at } from '../../lib/base';
/** /plugins/house/house.json: what is where in the model. Places are metres in
    the model's own directions (x, y up, z), as 5DPlan exports them. */
export interface HouseLight {
  /** light.* or switch.* */
  entity: string;
  kind: 'ceiling' | 'lamp';
  at: [number, number, number];
}

export interface HouseDoor {
  /** binary_sensor.* that is on while the door is open, or cover.* */
  entity: string;
  /** near the door's hinge */
  at: [number, number, number];
}

export interface HouseTv {
  /** the TV's "now playing" sensor (sensor.*_now_playing), or a media_player.* */
  entity: string;
  /** near the TV */
  at: [number, number, number];
}

export interface House {
  /** address of the model */
  model: string;
  /** 5DPlan exports at 1:20 */
  scale: number;
  lights: HouseLight[];
  doors: HouseDoor[];
  tvs: HouseTv[];
}

const isPlace = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && isFinite(n));

const listOf = <T>(v: unknown, ok: RegExp): T[] =>
  (Array.isArray(v) ? v : []).filter(
    (x) => x && typeof x.entity === 'string' && ok.test(x.entity) && isPlace(x.at),
  ) as T[];

/** null = no model on the server yet */
export async function loadHouse(): Promise<House | null> {
  const r = await fetch(at('/plugins/house/house.json'), { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`house.json: ${r.status}`);
  const j = (await r.json()) as Record<string, unknown>;
  return {
    model: at(String(j.model)),
    scale: typeof j.scale === 'number' && j.scale > 0 ? j.scale : 20,
    lights: listOf<HouseLight>(j.lights, /^(light|switch)\./).map((l) => ({
      ...l,
      kind: l.kind === 'lamp' ? 'lamp' : 'ceiling',
    })),
    doors: listOf<HouseDoor>(j.doors, /^(binary_sensor|cover)\./),
    tvs: listOf<HouseTv>(j.tvs, /^(sensor|media_player)\./),
  };
}
