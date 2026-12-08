import { Box3, Matrix4, Quaternion, Vector3, type BufferGeometry, type Object3D } from 'three';
import { reseed, rnd } from './brushwork';
import { CLOUDS_CLEAR_VH } from '@/content/story';
import type { InkData } from './path';

/*
 * The clouds of the torii climb (spec §8i; owner feedback, Task 4d): felt from INSIDE the climb, never
 * seen from outside it. Low wisps drift between the pillars over the steps (the tunnel's own corridor, under
 * its beams), banks lie outside its walls and below the stairs on the open (downhill) side, a sea the path
 * rises above, and solid cloud waits beyond the last gate. None reaches into a gate's pillars or beams
 * (every card keeps CLOUD_CLEAR from each, its drift included). They show only once the camera is inside
 * the tunnel and climbing (path.ts `atmosphere`), thickening toward the top.
 */

/** The clear space every cloud card keeps from every gate (m), beyond its own drift. */
export const CLOUD_CLEAR = 0.25;
/** How far a card drifts from its place (m: the vertex shader's slow sway, world.ts `cloudCards`). */
export const CLOUD_DRIFT = 0.1;

/**
 * Which torii a mesh of torii.pk.glb belongs to: the big gate at the foot (its node `torii_gate…`) or the tunnel's.
 * The name is an ancestor's: GLTFLoader puts a mesh of several primitives under an unnamed group of its own.
 */
export function toriiKind(o: Object3D): 'gate' | 'tunnel' {
  for (let p = o.parent; p; p = p.parent) if (p.name.startsWith('torii_gate')) return 'gate';
  return 'tunnel';
}

/** A tunnel gate's shape, in its own frame: its box, the pillars' inner face (|x|) and the lowest beam's underside (y). */
export interface GateShape {
  box: Box3;
  inner: number;
  beam: number;
}

/** Measures a tunnel gate from its meshes' geometries (in the gate's own frame). */
export function measureGate(geoms: readonly BufferGeometry[]): GateShape {
  const box = new Box3();
  let inner = Infinity;
  let beam = Infinity;
  const v = new Vector3();
  for (const g of geoms) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      box.expandByPoint(v);
      if (v.y > 0.3 && v.y < 1.5) inner = Math.min(inner, Math.abs(v.x));
      if (Math.abs(v.x) < 0.5) beam = Math.min(beam, v.y);
    }
  }
  return { box, inner, beam };
}

/** A gate's solid parts in its own frame: the two pillars (from the box's side to the inner face) and the beams. */
function parts({ box, inner, beam }: GateShape): Box3[] {
  const { min, max } = box;
  return [
    new Box3(new Vector3(min.x, min.y, min.z), new Vector3(-inner, max.y, max.z)),
    new Box3(new Vector3(inner, min.y, min.z), new Vector3(max.x, max.y, max.z)),
    new Box3(new Vector3(min.x, beam, min.z), new Vector3(max.x, max.y, max.z)),
  ];
}

/** A camera-facing card: x, y, z (its centre), w, h (m), and how soft (0 a cloud bank, 1 a faint wisp of mist). */
export type Card = [number, number, number, number, number, number];

/** The furthest a camera-facing card reaches from its centre, whichever way it turns. */
export const cardRadius = (w: number, h: number) => Math.hypot(w, h) / 2;

/** A torii's instance transform (its export's rotation is C·R: the C undone). */
export function toriiMatrix(t: InkData['torii'][number], out = new Matrix4()): Matrix4 {
  const qC = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2).invert();
  return out.compose(new Vector3(...t.p), new Quaternion(...t.q).multiply(qC), new Vector3(...t.s));
}

/** The tunnel's gates' solid parts as boxes in the world (pillars and beams, three a gate), in walking order. */
export function gateBoxes(data: InkData, shape: GateShape): Box3[] {
  const local = parts(shape);
  return data.torii
    .filter((t) => !t.gate)
    .sort((a, b) => b.p[2] - a.p[2])
    .flatMap((t) => {
      const m = toriiMatrix(t);
      return local.map((b) => b.clone().applyMatrix4(m));
    });
}

/** The clear space between a card and the nearest gate (m; negative: it reaches into one). */
export function clearance(c: Card, boxes: readonly Box3[]): number {
  const p = new Vector3(c[0], c[1], c[2]);
  let d = Infinity;
  for (const b of boxes) d = Math.min(d, b.distanceToPoint(p));
  return d - cardRadius(c[3], c[4]) - CLOUD_DRIFT;
}

/**
 * The climb's cloud cards (Task 5d: sumi-e mist, many medium and small horizontal bands at different depths
 * rather than a few giant blots): low wisps between the pillars, bands beside the walls (through the gaps
 * between the pillars) and banks of them below the stairs on the downhill side, from a few gates into the
 * tunnel to its top, more and wider further up; then the bank beyond the last gate, layered in depth. A card
 * that would come closer than CLOUD_CLEAR to a gate is moved out until it clears. Deterministic.
 */
export function climbClouds(data: InkData, shape: GateShape, boxes: readonly Box3[]): Card[] {
  reseed(71);
  const g = data.torii
    .filter((t) => !t.gate)
    .map((t) => new Vector3(...t.p))
    .sort((a, b) => b.z - a.z);
  const half = Math.max(-shape.box.min.x, shape.box.max.x);
  const height = shape.box.max.y;
  const out: Card[] = [];
  const place = (c: Card, out_: Vector3) => {
    // pushed outward (away from the path's line) until it clears every gate
    for (let k = 0; k < 40 && clearance(c, boxes) < CLOUD_CLEAR; k++) {
      c[0] += out_.x * 0.4;
      c[2] += out_.z * 0.4;
    }
    if (clearance(c, boxes) >= CLOUD_CLEAR) out.push(c);
  };
  /** A corridor wisp: kept only where it already clears the pillars and beams (it is never pushed). */
  const fits = (c: Card) => clearance(c, boxes) >= CLOUD_CLEAR && out.push(c);
  const START = 8;
  for (let i = START; i < g.length; i++) {
    const f = (i - START) / (g.length - 1 - START); // 0 .. 1 up the path
    const p = g[i];
    const ahead = g[Math.min(i + 1, g.length - 1)].clone().sub(g[Math.max(i - 1, 0)]).setY(0).normalize();
    const right = new Vector3(-ahead.z, 0, ahead.x); // across the path (+x where the path runs into -z)
    // low wisps between the pillars, drifting over the steps under the beams: the cloud felt from inside
    const low = rnd() < 0.3 + 0.7 * f ? 1 + Math.floor(rnd() * (1 + 2 * f)) : 0;
    for (let k = 0; k < low; k++) {
      const w = 0.6 + rnd() * 0.4;
      const h = w * (0.18 + rnd() * 0.1);
      const room = shape.inner - CLOUD_CLEAR - CLOUD_DRIFT - cardRadius(w, h);
      const x = (rnd() - 0.5) * 2 * Math.max(0, room);
      fits([p.x + right.x * x, p.y + 0.1 + h / 2 + rnd() * 0.45, p.z + (rnd() - 0.5) * 0.5, w, h, 1]);
    }
    // bands beside the walls, between the ground and the lintels, at a few depths out from the wall
    const wisps = rnd() < 0.55 + 0.45 * f ? 1 + Math.floor(rnd() * (1 + 2.5 * f)) : 0;
    for (let k = 0; k < wisps; k++) {
      const side = rnd() < 0.62 ? -1 : 1; // more on the open, downhill side
      const w = 1.1 + rnd() * 1.8 + f * 1.4;
      const h = w * (0.2 + rnd() * 0.12);
      const L = side * (half + CLOUD_CLEAR + CLOUD_DRIFT + cardRadius(w, h) + 1.2 + rnd() * (1.2 + 6 * f));
      const y = p.y + 0.3 + rnd() * Math.max(0.5, height - 0.4);
      place([p.x + right.x * L, y, p.z + right.z * L + (rnd() - 0.5) * 0.4, w, h, rnd() < 0.3 ? 0.5 : 0], right.clone().multiplyScalar(side));
    }
    // the floor: banks of bands below the stairs on the downhill side (-right), rising a little toward the top
    const floor = 1 + Math.floor(rnd() * (1.2 + 1.8 * f));
    for (let k = 0; k < floor; k++) {
      const w = 2.6 + rnd() * 4.5 + f * 3;
      const h = w * (0.15 + rnd() * 0.08);
      const L = -(half + CLOUD_CLEAR + CLOUD_DRIFT + cardRadius(w, h) * 0.5 + rnd() * 12);
      const y = p.y - 1.0 - rnd() * 2.8 + f * 1.2;
      place([p.x + right.x * L, y, p.z + right.z * L + (rnd() - 0.5) * 2, w, h, 0], right.clone().multiplyScalar(-1));
    }
  }
  // beyond the last gate the stairs go on into the bank: layered bands, nearer and smaller first
  const a = g[g.length - 1];
  const dir = a.clone().sub(g[g.length - 12]).normalize();
  for (let k = 0; k < 110; k++) {
    const d = rnd();
    const w = 2.2 + d * d * 9 + rnd() * 2.5;
    const h = w * (0.18 + rnd() * 0.1);
    const t = cardRadius(w, h) + CLOUD_CLEAR + CLOUD_DRIFT + 0.5 + d * 34;
    const c = a.clone().addScaledVector(dir, t);
    place([c.x + (rnd() - 0.5) * (6 + 22 * d), c.y + (rnd() - 0.3) * (3 + 8 * d), c.z + (rnd() - 0.5) * 6, w, h, 0], dir);
  }
  return out;
}

/*
 * The plaza's clouds (Task 8, point 4; owner: "cuando bajas por las nubes hay un momento antes de llegar a la plaza que
 * las nubes aparecen y desaparecen y se mueven de forma extraña"). With the descent cut to ~1 vh, the old cards (one
 * clump of camera-facing bands, parting on a single 0.2 vh ramp and blinking out over its last quarter) popped in and
 * out in ~100 px of scroll and swung as the camera pitched. Now they PART, once and calmly:
 * - flat sheets of mist lying in the air (world-aligned: nothing turns with the camera), in four layers between the
 *   descent's start and the plaza, each a ring of forms round the view's axis: left, centre and right, near and far;
 * - each form thins and slides away from the axis on its own long ramp tied to the scroll (never under PART_MIN_VH of
 *   it), the centre first, the outer ring last, so the sky empties gradually onto the plaza's middle;
 * - the camera's own fall through them does the rest (parallax by depth); no drift of their own;
 * - every form is out by PLAZA_CLEAR_VH after the cut, where the plaza beat starts (the plaza in view).
 * `plazaCloudAt` is the schedule; materials.ts `plazaCloudMaterial` draws the same on the GPU (keep them in step).
 */

/** Every plaza cloud is out this far (vh of scroll) after the cut: where the plaza beat starts (story.ts CLOUDS_CLEAR_VH). */
export const PLAZA_CLEAR_VH = CLOUDS_CLEAR_VH;
/** The shortest a cloud's parting may be (vh of scroll): 150 px at 900 px tall. */
export const PART_MIN_VH = 150 / 900;

/** A plaza cloud: its centre at the cut (m), its size along x and z (m), its noise seed, its parting (vh after the cut, and its slide in m). */
export interface PlazaCloud {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  k: number;
  from: number;
  to: number;
  dx: number;
  dz: number;
}

const smooth01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** A plaza cloud `d` vh of scroll after the cut: how much of it shows (0..1) and where its centre is. Pure. */
export function plazaCloudAt(c: PlazaCloud, d: number): { alpha: number; x: number; z: number } {
  const k = smooth01((d - c.from) / (c.to - c.from));
  // (held a little longer, then let go: 1 − k², still 0 slope at both ends)
  return { alpha: 1 - k * k, x: c.x + c.dx * k, z: c.z + c.dz * k };
}

/**
 * The first parting starts this far after the cut (vh): as the veil thins (path.ts VEIL_OUT_VH), so the sky is full when
 * it lifts and empties in view.
 */
const FIRST = 0.045;
/** How far the camera has sunk below the descent's start by the middle of the parting (m, path.ts: ~0.2 vh after the cut). */
const SUNK = 3.8;
/** The plaza clouds' layers: how far below the descent's start (m). */
const LAYERS = [7.5, 10, 12.5, 15] as const;
/** A cloud's least height over what is under it (the ground, a tree's top, the camphor's), m. */
const CLEAR_ABOVE = 4;

/**
 * The plaza's clouds for a descent from `start` looking at `target` (the hand-off view's target), over `floor` (the
 * highest thing under a point: the ground or a tree's top). Four layers below the start, each a grid of soft forms
 * round the point where the view's axis crosses it: seven columns, closer together toward the middle (a phone's narrow
 * view sees the middle ones), three rows along the view, each a little jittered, as wide as the view is there by the
 * middle of the parting. A form that would come within CLEAR_ABOVE of what is under it (a hill, a tall
 * tree) is left out. Their partings start
 * from the middle out (the middle's under the veil, the edges' last), each sliding straight away from the axis; all
 * end by PLAZA_CLEAR_VH. Ordered by weight: a lighter tier may draw only the first ones. Deterministic.
 */
export function plazaClouds(start: readonly number[], target: readonly number[], floor: (x: number, z: number) => number): PlazaCloud[] {
  reseed(83);
  const [sx, sy, sz] = start;
  const [tx, ty, tz] = target;
  // the view's ground directions: ahead (toward the target) and across
  const fl = Math.hypot(tx - sx, tz - sz) || 1;
  const ahead = [(tx - sx) / fl, (tz - sz) / fl], across = [-ahead[1], ahead[0]];
  const out: (PlazaCloud & { weight: number })[] = [];
  const cols = [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1].map((t) => Math.sign(t) * Math.abs(t) ** 1.6 * 0.95);
  for (const below of LAYERS) {
    const y0 = sy - below;
    const f = (sy - y0) / (sy - ty);
    const ax = sx + (tx - sx) * f, az = sz + (tz - sz) * f;
    const depth = below - SUNK;
    for (const col of cols)
      for (const row of [-0.75, 0, 0.75]) {
        const u = (col + (rnd() - 0.5) * 0.12) * depth;
        const v = (row + (rnd() - 0.5) * 0.3) * depth * 1.15;
        let x = ax + across[0] * u + ahead[0] * v, z = az + across[1] * u + ahead[1] * v;
        const radial = Math.hypot(col, row / 0.75 * 0.6);
        const w = (0.34 + 0.22 * Math.abs(col) + rnd() * 0.18) * depth;
        const d = w * (0.5 + rnd() * 0.3);
        // straight away from the axis (from the middle: to one side)
        let ox = x - ax, oz = z - az;
        if (Math.hypot(ox, oz) < 0.3) {
          const side = rnd() < 0.5 ? -1 : 1;
          ox = across[0] * side * 0.3;
          oz = across[1] * side * 0.3;
          x = ax + ox;
          z = az + oz;
        }
        const ol = Math.hypot(ox, oz);
        const slide = (0.4 + 0.3 * rnd()) * depth;
        const dx = (ox / ol) * slide, dz = (oz / ol) * slide;
        // clear of what is under it, wherever it slides
        let under = -Infinity;
        for (const k of [0, 0.5, 1])
          for (const fx of [-0.5, 0, 0.5]) for (const fz of [-0.5, 0, 0.5]) under = Math.max(under, floor(x + dx * k + fx * w, z + dz * k + fz * d));
        const k = rnd();
        if (under + CLEAR_ABOVE > y0) continue;
        out.push({ x, y: y0, z, w, d, k, from: radial + rnd() * 0.25, to: 0, dx, dz, weight: w * d * (2 - Math.min(1, radial)) });
      }
  }
  // the partings, in order from the middle out (with a little play), spread evenly over the descent's first stretch so
  // the sky empties steadily: never shorter than PART_MIN_VH, all out by PLAZA_CLEAR_VH
  const last = PLAZA_CLEAR_VH - PART_MIN_VH - 0.01;
  [...out].sort((a, b) => a.from - b.from).forEach((c, i, all) => {
    c.from = FIRST + (last - FIRST) * (i / (all.length - 1));
    c.to = Math.min(PLAZA_CLEAR_VH, c.from + PART_MIN_VH + 0.004 + rnd() * 0.012);
  });
  out.sort((a, b) => b.weight - a.weight);
  for (const c of out) delete (c as Partial<typeof c>).weight;
  return out;
}

/**
 * The highest thing under a point (m): the ground there, or the top of a tree (x, z, top, crown radius) or the camphor
 * whose crown reaches within a few metres of it. For plazaClouds' `floor`. Pure.
 */
export function floorOf(groundAt: (x: number, z: number) => number, tops: readonly (readonly [number, number, number, number])[]): (x: number, z: number) => number {
  return (x, z) => {
    let h = groundAt(x, z);
    for (const [tx, tz, top, r] of tops) if (top > h && Math.hypot(tx - x, tz - z) < r + 3) h = top;
    return h;
  };
}

/**
 * The plaza clouds' floor as the world stands (review 8, I1: world.ts gave them none): the shipped ground, every tree
 * sprite as drawn (x, y, z, its height and half-width: the grove's and the camphor's blots) and the camphor's own body.
 * world.ts and the tests build the clouds over it with the same inputs. Pure.
 */
export function plazaCloudFloor(groundAt: (x: number, z: number) => number, sprites: readonly (readonly number[])[], camphor?: { p: readonly number[]; h: number; r: number }): (x: number, z: number) => number {
  const tops: [number, number, number, number][] = sprites.map(([x, y, z, h, r]) => [x, z, y + h, r]);
  if (camphor) tops.push([camphor.p[0], camphor.p[2], camphor.p[1] + camphor.h * 1.05, camphor.r * 1.15]);
  return floorOf(groundAt, tops);
}
