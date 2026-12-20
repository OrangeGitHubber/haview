import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PointLight,
  Raycaster,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { House } from './data';

/**
 * The 3D house: a 5DPlan scan with live lights and doors. It draws only when
 * something changes (a light, a door, the viewer turning it), so an open page
 * costs a wall screen nothing while the house is quiet.
 *
 * What the scan gives (see docs/plugins.md): one node per wall, skirting,
 * opening, door leaf and piece of furniture. A wall's own +z points into the
 * room. A door leaf turns around its own origin, the hinge, and is closed when
 * it has the same direction as its opening.
 */

export type DoorState = 'open' | 'closed' | 'unknown';

export interface LightLook {
  on: boolean;
  /** 0–1 */
  level: number;
  /** what the lamp shows now, 0–255 each */
  rgb?: [number, number, number];
}

export interface HouseScene {
  setLight(entity: string, look: LightLook): void;
  setDoor(entity: string, state: DoorState): void;
  setFurniture(on: boolean): void;
  setDaylight(light: boolean): void;
  resize(width: number, height: number): void;
  resetView(): void;
  /** doors in the scan that no sensor belongs to */
  unwatchedDoors: number;
  dispose(): void;
}

export interface HouseEvents {
  onTap(entity: string): void;
  onHold(entity: string): void;
  /** the viewer turned or zoomed (true), or the view is back at its start */
  onMoved(moved: boolean): void;
}

const WARM = new Color(0xffc879);
const OPEN_ANGLE = (80 * Math.PI) / 180;
const HOLD_MS = 600;
const SLOP_PX = 8;
/** every lamp with shadows takes one of the 16 textures a phone or Pi can use at once */
const MAX_SHADOW_LAMPS = 8;
const FURNITURE_TONE: Record<string, number> = { television: 0x20252b, bed: 0x8b97a6, sofa: 0x7d8794 };

/** the scan's own name of a node (the loader numbers double names) */
const partOf = (o: Object3D): string => String(o.userData.name ?? o.name).replace(/_\d+$/, '');

const meshesOf = (o: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  o.traverse((m) => {
    if ((m as Mesh).isMesh) out.push(m as Mesh);
  });
  return out;
};

const materialsOf = (m: Mesh): Material[] => (Array.isArray(m.material) ? m.material : [m.material]);

/** own copies of the materials, so one part can fade without the others */
function ownMaterials(o: Object3D): Material[] {
  return meshesOf(o).flatMap((m) => {
    m.material = materialsOf(m).map((x) => x.clone());
    if (m.material.length === 1) m.material = m.material[0];
    return materialsOf(m);
  });
}

export async function createHouse(
  canvas: HTMLCanvasElement,
  house: House,
  events: HouseEvents,
): Promise<HouseScene> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const { scene: model } = await new GLTFLoader().loadAsync(house.model).catch((err) => {
    renderer.dispose();
    throw err;
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(38, 1, 0.1, 400);
  const sky = new HemisphereLight(0xb4c4da, 0x4a4540, 1.5);
  const moon = new DirectionalLight(0xa8c0e0, 0.5);
  moon.position.set(5, 12, 7);
  scene.add(sky, moon, model);

  /* ---------- size and place: metres, floor at 0, middle at 0 ---------- */

  model.scale.setScalar(house.scale);
  const parts: Object3D[] = [];
  model.traverse((o) => {
    if (o.userData.room !== undefined || partOf(o) === 'Overlay') parts.push(o);
  });
  const of = (...kinds: string[]) => parts.filter((o) => kinds.includes(partOf(o)));
  for (const o of of('Overlay', 'RoomName')) o.visible = false;

  model.updateMatrixWorld(true);
  const bounds = new Box3();
  for (const o of of('Floor', 'Wall')) bounds.expandByObject(o);
  const middle = bounds.getCenter(new Vector3());
  model.position.set(-middle.x, -bounds.min.y, -middle.z);
  model.updateMatrixWorld(true);
  bounds.translate(model.position);

  /** a place from house.json → where that is now */
  const place = (at: [number, number, number]) => new Vector3(...at).add(model.position);

  /* ---------- how the parts look ---------- */

  const paint = (o: Object3D, color: number) => {
    const material = new MeshStandardMaterial({ color, roughness: 0.85 });
    for (const m of meshesOf(o)) m.material = material;
  };
  const shadows = (o: Object3D, cast: boolean) => {
    for (const m of meshesOf(o)) {
      m.castShadow = cast;
      m.receiveShadow = true;
    }
  };
  const shell = ['Wall', 'Skirting', 'Opening', 'DoorLeaf'];
  const furniture = parts.filter((o) => ![...shell, 'Floor', 'Overlay', 'RoomName'].includes(partOf(o)));
  for (const o of of('Wall')) paint(o, 0xcfd6de);
  for (const o of of('Skirting')) paint(o, 0xe6eaee);
  for (const o of furniture) paint(o, FURNITURE_TONE[partOf(o)] ?? 0x75604a);
  // the scan's door wood and window frames are nearly black
  for (const o of of('Opening', 'DoorLeaf'))
    for (const m of meshesOf(o)) {
      const name = materialsOf(m)[0].name;
      const color = /^Wood/.test(name) ? 0xa98560 : name === 'Lead' ? 0x596270 : null;
      if (color !== null) m.material = new MeshStandardMaterial({ name, color, roughness: 0.8 });
    }
  for (const o of parts) shadows(o, partOf(o) !== 'Floor');
  for (const o of of('Opening'))
    for (const m of meshesOf(o)) {
      const names = materialsOf(m).map((x) => x.name);
      // a doorway without a door; glass lets light through
      if (names.includes('Invisible')) m.visible = false;
      if (names.includes('Window')) m.castShadow = false;
    }

  // a wall between the viewer and the room turns see-through
  const up = new Vector3(0, 1, 0);
  const walls = of('Wall', 'Skirting', 'Opening').map((o) => {
    const solid = partOf(o) !== 'Opening';
    return {
      outside: new Vector3(0, 0, -1).transformDirection(o.matrixWorld),
      at: new Box3().setFromObject(o).getCenter(new Vector3()),
      materials: ownMaterials(o).map((m) => ({ m, opacity: m.opacity, transparent: m.transparent })),
      faded: solid ? 0.1 : 0.35,
      front: false,
    };
  });
  const toViewer = new Vector3();
  const fadeWalls = () => {
    for (const w of walls) {
      toViewer.copy(camera.position).sub(w.at).setY(0).normalize();
      const front = w.outside.dot(toViewer) > 0.12;
      if (front === w.front) continue;
      w.front = front;
      for (const { m, opacity, transparent } of w.materials) {
        m.opacity = opacity * (front ? w.faded : 1);
        m.depthWrite = !front;
        if (m.transparent !== (front || transparent)) {
          m.transparent = front || transparent;
          m.needsUpdate = true;
        }
      }
    }
  };

  /* ---------- drawing ---------- */

  let wanted = 0;
  let gone = false;
  /** running movements: return false when done */
  const moves = new Map<object, (now: number) => boolean>();
  const frame = (now: number) => {
    wanted = 0;
    for (const [key, step] of moves) if (!step(now)) moves.delete(key);
    fadeWalls();
    renderer.render(scene, camera);
    if (moves.size) draw();
  };
  const draw = (withShadows = false) => {
    if (gone) return;
    if (withShadows) renderer.shadowMap.needsUpdate = true;
    if (!wanted) wanted = requestAnimationFrame(frame);
  };
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const glide = (key: object, from: number, to: number, ms: number, set: (v: number) => void) => {
    if (still.matches || from === to) {
      set(to);
      moves.delete(key);
      return draw(true);
    }
    const start = performance.now();
    moves.set(key, (now) => {
      const k = Math.min(1, Math.max(0, (now - start) / ms));
      set(from + (to - from) * k * k * (3 - 2 * k));
      renderer.shadowMap.needsUpdate = true;
      return k < 1;
    });
    draw(true);
  };

  /* ---------- lamps ---------- */

  const touch: { hit: Object3D; entity: string }[] = [];
  interface Lamp {
    shade: Mesh<CylinderGeometry, MeshStandardMaterial>;
    light: PointLight;
    /** intensity at full brightness */
    full: number;
    /** 0–1: as drawn now */
    now: number;
  }
  const lamps = new Map(
    house.lights.map((l, i): [string, Lamp] => {
      const ceiling = l.kind === 'ceiling';
      const at = place(l.at);
      const shade = new Mesh(
        ceiling ? new CylinderGeometry(0.22, 0.22, 0.07, 32) : new CylinderGeometry(0.1, 0.15, 0.22, 24),
        new MeshStandardMaterial({ color: 0xf4ead8, emissive: WARM, emissiveIntensity: 0 }),
      );
      shade.position.copy(at);
      const light = new PointLight(WARM, 0, ceiling ? 14 : 7, 1.6);
      light.position.copy(at).y += ceiling ? -0.15 : 0.2;
      light.castShadow = i < MAX_SHADOW_LAMPS;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.004;
      light.shadow.radius = 5;
      // a lamp is small: what you can tap around it is bigger, and not drawn
      const hit = new Mesh(new SphereGeometry(0.4, 8, 6));
      hit.position.copy(at);
      hit.visible = false;
      scene.add(shade, light, hit);
      touch.push({ hit, entity: l.entity });
      return [l.entity, { shade, light, full: ceiling ? 16 : 3.2, now: 0 }];
    }),
  );

  /* ---------- doors ---------- */

  const openings = of('Opening');
  const doors = of('DoorLeaf').map((leaf) => {
    const at = leaf.getWorldPosition(new Vector3());
    const near = (list: { at: Vector3; i: number }[]) =>
      list.map((x) => ({ ...x, d: x.at.distanceTo(at) })).sort((a, b) => a.d - b.d)[0];
    const watched = near(house.doors.map((d, i) => ({ at: place(d.at).setY(at.y), i })));
    const around = near(
      openings.map((o, i) => ({ at: o.getWorldPosition(new Vector3()).setY(at.y), i })),
    );
    const closed = (around ? openings[around.i] : leaf).quaternion.clone();
    // the leaf lies to one side of its hinge: it swings from there into the room
    const box = new Box3();
    for (const m of meshesOf(leaf)) {
      m.geometry.computeBoundingBox();
      if (m.geometry.boundingBox) box.union(m.geometry.boundingBox);
    }
    const side = box.min.x + box.max.x > 0 ? -1 : 1;
    return {
      leaf,
      closed,
      side,
      entity: watched && watched.d < 1.2 ? house.doors[watched.i].entity : null,
      materials: ownMaterials(leaf).map((m) => ({ m, opacity: m.opacity, transparent: m.transparent })),
      now: 0,
    };
  });
  const turn = (d: (typeof doors)[number], angle: number) => {
    d.now = angle;
    d.leaf.quaternion.setFromAxisAngle(up, d.side * angle).premultiply(d.closed);
  };
  /** a door nobody knows the state of is drawn closed, but see-through */
  const ghost = (d: (typeof doors)[number], on: boolean) => {
    for (const { m, opacity, transparent } of d.materials) {
      m.opacity = opacity * (on ? 0.3 : 1);
      m.transparent = on || transparent;
      m.depthWrite = !on;
      m.needsUpdate = true;
    }
    for (const m of meshesOf(d.leaf)) m.castShadow = !on;
  };
  for (const d of doors) {
    turn(d, 0);
    ghost(d, true);
    if (d.entity) touch.push({ hit: d.leaf, entity: d.entity });
  }

  /* ---------- the viewer ---------- */

  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = 1.45;
  controls.enableDamping = false;
  let moved = false;
  let placing = false;
  /** the corners of every wall: what must be in view (an L-shaped home has an empty corner) */
  const outline = of('Wall', 'Floor').flatMap((o) => {
    const { min, max } = new Box3().setFromObject(o);
    return [0, 1, 2, 3, 4, 5, 6, 7].map(
      (n) => new Vector3(n & 1 ? max.x : min.x, n & 2 ? max.y : min.y, n & 4 ? max.z : min.z),
    );
  });
  /** as close as possible with the whole house in view, in the middle of the picture */
  const fit = () => {
    placing = true;
    const back = new Vector3(0.5, 0.72, -0.5).normalize();
    const right = new Vector3().crossVectors(up, back).normalize();
    const top = new Vector3().crossVectors(back, right);
    const tall = Math.tan((camera.fov * Math.PI) / 360) * 0.94;
    /** how far back the camera must be for one direction of the picture, and how far to the side */
    const span = (side: Vector3, slope: number) => {
      const hi = Math.max(...outline.map((p) => p.dot(side) + slope * p.dot(back)));
      const lo = Math.min(...outline.map((p) => p.dot(side) - slope * p.dot(back)));
      return { distance: (hi - lo) / (2 * slope), middle: (hi + lo) / 2 };
    };
    const x = span(right, tall * camera.aspect);
    const y = span(top, tall);
    const far = Math.max(x.distance, y.distance);
    camera.position
      .copy(right)
      .multiplyScalar(x.middle)
      .addScaledVector(top, y.middle)
      .addScaledVector(back, far);
    const distance = far - bounds.getCenter(new Vector3()).dot(back);
    controls.target.copy(camera.position).addScaledVector(back, -distance);
    controls.minDistance = Math.min(3, distance / 4);
    controls.maxDistance = distance * 2;
    controls.update();
    placing = false;
    draw();
  };
  const setMoved = (v: boolean) => {
    if (v !== moved) events.onMoved((moved = v));
  };
  controls.addEventListener('change', () => {
    if (!placing) setMoved(true);
    draw();
  });

  /* ---------- tap and hold ---------- */

  const ray = new Raycaster();
  const entityAt = (e: PointerEvent): string | null => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      camera,
    );
    let best: { d: number; entity: string } | null = null;
    for (const t of touch) {
      const d = ray.intersectObject(t.hit, true)[0]?.distance;
      if (d !== undefined && (!best || d < best.d)) best = { d, entity: t.entity };
    }
    return best?.entity ?? null;
  };
  let press: { id: number; x: number; y: number; entity: string; timer: number } | null = null;
  const letGo = () => {
    if (press) clearTimeout(press.timer);
    press = null;
  };
  const listeners: [string, (e: PointerEvent) => void][] = [
    [
      'pointerdown',
      (e) => {
        const second = press !== null;
        letGo();
        // a second finger is a zoom, not a tap
        const entity = second || !e.isPrimary || e.button !== 0 ? null : entityAt(e);
        if (!entity) return;
        const timer = window.setTimeout(() => {
          letGo();
          events.onHold(entity);
        }, HOLD_MS);
        press = { id: e.pointerId, x: e.clientX, y: e.clientY, entity, timer };
      },
    ],
    [
      'pointermove',
      (e) => {
        if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX)
          letGo();
      },
    ],
    [
      'pointerup',
      (e) => {
        if (press?.id !== e.pointerId) return;
        const { entity } = press;
        letGo();
        events.onTap(entity);
      },
    ],
    ['pointercancel', letGo],
  ];
  for (const [type, fn] of listeners) canvas.addEventListener(type, fn as EventListener);
  const noMenu = (e: Event) => e.preventDefault();
  canvas.addEventListener('contextmenu', noMenu);
  // the browser may take the graphics away for a while (a phone in the background)
  const back = () => draw(true);
  canvas.addEventListener('webglcontextrestored', back);

  draw(true);

  return {
    setLight(entity, look) {
      const l = lamps.get(entity);
      if (!l) return;
      const color = look.rgb
        ? new Color().setRGB(look.rgb[0] / 255, look.rgb[1] / 255, look.rgb[2] / 255, SRGBColorSpace)
        : WARM;
      if (look.on) {
        l.light.color.copy(color);
        l.shade.material.emissive.copy(color);
      }
      // even a lamp at 1 % must be seen to be on
      const want = look.on ? 0.25 + 0.75 * Math.min(1, Math.max(0, look.level)) : 0;
      glide(l, l.now, want, 250, (v) => {
        l.now = v;
        l.light.intensity = l.full * v;
        l.shade.material.emissiveIntensity = 2.2 * v;
      });
    },
    setDoor(entity, state) {
      for (const d of doors) {
        if (d.entity !== entity) continue;
        ghost(d, state === 'unknown');
        glide(d, d.now, state === 'open' ? OPEN_ANGLE : 0, 600, (v) => turn(d, v));
      }
    },
    setFurniture(on) {
      for (const o of furniture) o.visible = on;
      draw(true);
    },
    setDaylight(light) {
      sky.intensity = light ? 2.6 : 1.5;
      moon.intensity = light ? 1.4 : 0.5;
      draw();
    },
    resize(width, height) {
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      if (moved) draw();
      else fit();
    },
    resetView() {
      fit();
      setMoved(false);
    },
    unwatchedDoors: doors.filter((d) => !d.entity).length,
    dispose() {
      gone = true;
      cancelAnimationFrame(wanted);
      letGo();
      for (const [type, fn] of listeners) canvas.removeEventListener(type, fn as EventListener);
      canvas.removeEventListener('contextmenu', noMenu);
      canvas.removeEventListener('webglcontextrestored', back);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const x of materialsOf(m)) {
          for (const v of Object.values(x)) if (v?.isTexture) v.dispose();
          x.dispose();
        }
      });
      for (const l of lamps.values()) l.light.dispose();
      renderer.dispose();
    },
  };
}
