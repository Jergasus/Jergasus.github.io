import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BufferAttribute, BufferGeometry as BufferGeometryC, type Box3, type BufferGeometry, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { JOURNEY_MARKS, JOURNEY_VH } from '@/content/story';
import { coverFov } from '../hub';
import { flat } from './flat';
import { camphorBlots, groveRows, heightField, sinkPond } from './grove';
import { CLOUD_CLEAR, PART_MIN_VH, plazaCloudFloor, PLAZA_CLEAR_VH, toriiKind, clearance, climbClouds, gateBoxes, measureGate, plazaCloudAt, plazaClouds, type Card, type GateShape, type PlazaCloud } from './clouds';
import { CUT, SEA, SWAP, atmosphere, createInkPath, toPlaza, type InkData } from './path';

/*
 * The climb's clouds are felt from inside the torii climb (owner feedback, Task 4d): beside the walls and
 * below the stairs, never through or in front of a gate, and only once the camera is inside the tunnel.
 */
const data = toPlaza(JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData);
const path = createInkPath(data);
const stairs = data.torii.filter((t) => !t.gate).map((t) => t.p).sort((a, b) => b[2] - a[2]);
let shape: GateShape;
let boxes: Box3[] = [];
let cards: Card[] = [];
const kinds: string[] = [];
beforeAll(async () => {
  const buf = readFileSync(resolve(process.cwd(), 'public/film/ink/torii.pk.glb'));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  // The tunnel gate's own shape (its red and black parts together), as world.ts measures it.
  const geoms: BufferGeometry[] = [];
  gltf.scene.traverse((o) => {
    if ((o as Mesh).isMesh) kinds.push(toriiKind(o));
  });
  gltf.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || toriiKind(m) === 'gate') return;
    // as world.ts `flat` does: the quantized positions read out as floats first, then moved
    const p = m.geometry.attributes.position;
    const f = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) f.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3);
    const g = new BufferGeometryC();
    g.setAttribute('position', new BufferAttribute(f, 3));
    geoms.push(g.applyMatrix4(m.matrixWorld));
  });
  shape = measureGate(geoms);
  boxes = gateBoxes(data, shape);
  cards = climbClouds(data, shape, boxes);
});

/** The u at which the camera passes a gate (walking into -z). */
const passes = (gate: number) => {
  for (let u = SWAP; u < CUT; u += 1e-4) if (path.pose(u, 'mobile').position[2] < stairs[gate][2]) return u;
  return CUT;
};

describe('the climb\'s clouds', () => {
  it('never reach into a gate: every card keeps its clear space from every gate, its drift included', () => {
    expect(cards.length).toBeGreaterThan(150);
    for (const c of cards) expect(clearance(c, boxes)).toBeGreaterThanOrEqual(CLOUD_CLEAR - 1e-9);
  });

  it('live between the pillars under the beams, beside the walls and below the stairs', () => {
    let below = 0;
    let corridor = 0;
    for (const c of cards) {
      const i = stairs.reduce((best, p, k) => (Math.abs(p[2] - c[2]) < Math.abs(stairs[best][2] - c[2]) ? k : best), 0);
      if (i === stairs.length - 1) continue; // the solid cloud beyond the last gate
      const s = stairs[i];
      if (c[1] < s[1]) below++;
      if (Math.abs(c[0] - s[0]) < shape.inner) {
        corridor++;
        // a corridor wisp stays low over the steps, under the beams
        expect(c[1] + c[4] / 2, `card ${c.map((v) => v.toFixed(2))}`).toBeLessThan(s[1] + shape.beam - CLOUD_CLEAR);
        expect(c[1] - c[4] / 2).toBeGreaterThan(s[1]);
      }
    }
    expect(below).toBeGreaterThan(30);
    expect(corridor).toBeGreaterThan(20); // Task 5d: a 44-gate tunnel (it was 106)
  });

  // Task 5d: the big gate at the foot was never drawn (its meshes sit under an unnamed group, the name is an ancestor's)
  it('tells the big gate\'s meshes from the tunnel gate\'s', () => {
    expect(kinds.filter((k) => k === 'gate')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'tunnel')).toHaveLength(2);
  });

  // Owner feedback (Task 5d): sumi-e mist, many medium and small horizontal bands, never a few giant blots
  it('are bands of mist: every card wide and low, none giant, most of them small', () => {
    for (const c of cards) expect(c[3] / c[4], `card ${c.map((v) => v.toFixed(2))}`).toBeGreaterThanOrEqual(3);
    expect(Math.max(...cards.map((c) => c[3]))).toBeLessThanOrEqual(15);
    const widths = cards.map((c) => c[3]).sort((a, b) => a - b);
    expect(widths[Math.floor(widths.length / 2)]).toBeLessThan(5);
  });

  it('thicken toward the top: more cloud in the upper half of the climb than the lower', () => {
    const mid = stairs[Math.floor(stairs.length / 2)][2];
    const area = (cs: Card[]) => cs.reduce((s, c) => s + c[3] * c[4], 0);
    const upper = cards.filter((c) => c[2] < mid && c[2] > stairs.at(-1)![2]);
    const lower = cards.filter((c) => c[2] >= mid);
    expect(area(upper)).toBeGreaterThan(1.5 * area(lower));
  });

  it('show only once the camera is inside the tunnel and climbing: none at the foot, none in the painting', () => {
    const inside = passes(0);
    expect(atmosphere(0).climbClouds).toBe(0);
    expect(atmosphere(SWAP).climbClouds).toBe(0);
    for (let u = SWAP; u <= inside; u += 1e-3) expect(atmosphere(u).climbClouds, `u ${u}`).toBe(0);
    // in by a few gates in, and full well before the cloud sea closes
    expect(atmosphere(passes(16)).climbClouds).toBeGreaterThan(0.9);
    expect(atmosphere(SEA).climbClouds).toBe(1);
    expect(atmosphere(CUT).climbClouds).toBe(0);
  });
});

/*
 * Task 8, point 4 (owner: "cuando bajas por las nubes hay un momento antes de llegar a la plaza que las nubes aparecen
 * y desaparecen y se mueven de forma extraña"): the plaza's clouds part once, calmly. Each form thins and slides away
 * on its own long ramp of the scroll (never a pop), they lie across the whole view in several layers (never one
 * clump), they never turn with the camera (flat in the world, materials.ts), and every one is out where the plaza beat
 * starts.
 */
describe('the plaza\'s clouds, parting over the descent', () => {
  const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData;
  const layouts = [
    { layout: 'desktop', w: 1440, h: 900 },
    { layout: 'mobile', w: 390, h: 844 },
  ] as const;
  let sets: { layout: 'desktop' | 'mobile'; w: number; h: number; clouds: PlazaCloud[] }[] = [];
  let groundAt: (x: number, z: number) => number = () => 0;
  /** What stands on the ground as world.ts draws it: every tree sprite (the grove's and the camphor's blots). */
  let sprites: number[][] = [];
  /** One pixel of scroll at 1440 × 900 (900 px a viewport height), in vh. */
  const PX = 1 / 900;
  beforeAll(async () => {
    const b = readFileSync(resolve(process.cwd(), 'public/film/ink/world.pk.glb'));
    const glb = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
    let terrain: Mesh | undefined;
    glb.scene.traverse((o) => {
      if ((o as Mesh).isMesh && /^terrain/.test(o.parent?.name || o.name)) terrain = o as Mesh;
    });
    // the shipped ground, as world.ts builds it: the terrain in the plaza's coordinates, sunk under the pond
    const [ox, oy, oz] = raw.plazaCentre;
    const ground = flat(terrain!, [-ox, -oy, -oz]);
    sinkPond(ground.attributes.position as BufferAttribute, data.pond.c);
    groundAt = heightField(ground.attributes.position as BufferAttribute);
    // what stands on it, and the clouds over it: the same calls, with the same inputs, as world.ts and FilmScene.tsx
    sprites = [...groveRows(data.trees, groundAt).rows, ...(data.camphor ? camphorBlots(data.camphor) : [])];
    const floor = plazaCloudFloor(groundAt, sprites, data.camphor);
    sets = layouts.map(({ layout, w, h }) => ({ layout, w, h, clouds: plazaClouds(path.above(layout), path.pose(1, layout).target, floor) }));
  });
  it('are dense at the cut (under the whole veil) and all out where the plaza beat starts, and after', () => {
    expect(PLAZA_CLEAR_VH).toBeCloseTo((JOURNEY_MARKS.plaza - CUT) * JOURNEY_VH, 9);
    expect(atmosphere(CUT).veil).toBe(1);
    for (const { clouds } of sets) {
      expect(clouds.length).toBeGreaterThanOrEqual(40);
      for (const c of clouds) {
        expect(plazaCloudAt(c, 0).alpha).toBe(1);
        for (const d of [PLAZA_CLEAR_VH, PLAZA_CLEAR_VH + 0.01, 0.6, 1.1]) expect(plazaCloudAt(c, d).alpha, `d ${d}`).toBe(0);
      }
    }
    expect(atmosphere(JOURNEY_MARKS.plaza).plazaClouds).toBe(0);
  });

  it('never pop: each takes at least 150 px of scroll at 900 px tall to part, its opacity and place changing a little each pixel', () => {
    // the steepest its opacity (1 − smoothstep², plazaCloudAt) falls over PART_MIN_VH, per pixel of scroll (at most ~2 / 150)
    const maxStep = 2 / (PART_MIN_VH * 900) + 1e-9;
    for (const { clouds } of sets)
      for (const c of clouds) {
        expect(c.to - c.from, 'its parting\'s length').toBeGreaterThanOrEqual(PART_MIN_VH - 1e-12);
        let prev = plazaCloudAt(c, 0);
        for (let d = PX; d <= 1.01; d += PX) {
          const now = plazaCloudAt(c, d);
          expect(Math.abs(now.alpha - prev.alpha)).toBeLessThanOrEqual(maxStep);
          // its place: a slide of a few metres over its parting, never a jump (< 0.15 m a pixel)
          expect(Math.hypot(now.x - prev.x, now.z - prev.z)).toBeLessThan(0.15);
          prev = now;
        }
      }
    // (a dense sweep: 1-2 s alone, longer with every worker busy)
  }, 20_000);

  it('empty the sky gradually: the forms part one after another, not all at once', () => {
    for (const { clouds } of sets) {
      const shown = (d: number) => clouds.reduce((s, c) => s + plazaCloudAt(c, d).alpha, 0) / clouds.length;
      // never more than ~a quarter of the whole cloud gone in any 30 px of scroll (all of it must go within the ~280 px from
      // the cut to the plaza beat, each form over 150 px or more: with the starts spread evenly and each form held
      // a little before it lets go, their overlap peaks at ~0.25)
      for (let d = 0; d < PLAZA_CLEAR_VH; d += PX) expect(shown(d) - shown(d + 30 * PX), `d ${d.toFixed(3)}`).toBeLessThan(0.3);
      const starts = new Set(clouds.map((c) => Math.round(c.from * 100)));
      expect(starts.size).toBeGreaterThanOrEqual(8);
    }
  });

  for (const { layout, w, h } of layouts) {
    it(`lie across the whole view as the veil clears, near and far, and part away from its middle (${layout})`, () => {
      const clouds = sets.find((s) => s.layout === layout)!.clouds;
      /** How many forms show (over 0.3) in each third of the view across, and the layers they lie in, d vh after the cut. */
      const seen = (d: number) => {
      const pose = path.pose(CUT + d / JOURNEY_VH, layout);
      const cam = new Vector3(...pose.position);
      const fwd = new Vector3(...pose.target).sub(cam).normalize();
      const right = new Vector3().crossVectors(fwd, new Vector3(0, 1, 0)).normalize();
      const up = new Vector3().crossVectors(right, fwd);
      const tv = Math.tan((coverFov(pose.fov, pose.cover ?? 1, w / h) * Math.PI) / 360), th = tv * (w / h);
      const thirds = [0, 0, 0];
      /** And how much cloud (the forms' opacities summed) in each ninth of the view (3 × 3, the middle one 4). */
      const amount = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const heights = new Set<number>();
      for (const c of clouds) {
        const s = plazaCloudAt(c, d);
        if (s.alpha < 0.3) continue;
        const q = new Vector3(s.x, c.y, s.z).sub(cam);
        const z = q.dot(fwd);
        if (z < 1) continue;
        const x = q.dot(right) / z / th, y = q.dot(up) / z / tv;
        if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
        thirds[Math.min(2, Math.floor((x + 1) * 1.5))]++;
        amount[Math.min(2, Math.floor((y + 1) * 1.5)) * 3 + Math.min(2, Math.floor((x + 1) * 1.5))] += s.alpha;
        heights.add(Math.round(c.y));
      }
      return { thirds, heights, amount };
      };
      // as the veil thins (half gone): cloud across the whole view, left, centre and right, in more than one layer
      expect(atmosphere(CUT + 0.07 / JOURNEY_VH).veil).toBeGreaterThan(0.2);
      const thinning = seen(0.07);
      expect(thinning.thirds.every((n) => n >= 2), JSON.stringify(thinning.thirds)).toBe(true);
      expect(thinning.heights.size, 'layers in view').toBeGreaterThanOrEqual(2);
      // the veil gone (path.ts VEIL_OUT_VH): the middle opening on the plaza first, cloud still round it
      expect(atmosphere(CUT + 0.16 / JOURNEY_VH).veil).toBe(0);
      const open = seen(0.16);
      expect(open.thirds[0] + open.thirds[2], JSON.stringify(open.thirds)).toBeGreaterThanOrEqual(2);
      const around = open.amount.reduce((a, b) => a + b, 0) - open.amount[4];
      expect(open.amount[4], JSON.stringify(open.amount.map((v) => v.toFixed(2)))).toBeLessThan(around / 8);
      // the forms part away from the descent's axis (from its start to the view's target): each slides outward
      const from = new Vector3(...path.above(layout));
      const axis = new Vector3(...path.pose(1, layout).target).sub(from);
      for (const c of clouds) {
        const f = (from.y - c.y) / -axis.y;
        const ax = from.x + axis.x * f, az = from.z + axis.z * f;
        expect((c.x - ax) * c.dx + (c.z - az) * c.dz, 'slides away from the axis').toBeGreaterThan(0);
      }
    });
  }



  // (review 8, I1: world.ts built them with no floor at all, so 17 shipped forms on a wide view came within 4 m of the
  // ground or a crown, as close as 0.34 m; this runs on exactly the shipped set)
  it('float clear of the ground, the trees and the camphor wherever they slide (never cut by a hill or a crown)', () => {
    /** Every drawn tree as a box (x, z, its top, its half-width), and the camphor's own body. */
    const all = sprites.map(([x, y, z, h, r]) => [x, z, y + h, r]);
    if (data.camphor) all.push([data.camphor.p[0], data.camphor.p[2], data.camphor.p[1] + data.camphor.h * 1.05, data.camphor.r * 1.15]);
    const lowest = (c: PlazaCloud, x: number, z: number) => {
      let top = -Infinity;
      for (let fx = -0.5; fx <= 0.5; fx += 0.125) for (let fz = -0.5; fz <= 0.5; fz += 0.125) top = Math.max(top, groundAt(x + fx * c.w, z + fz * c.d));
      for (const [tx, tz, ty, r] of all) if (Math.abs(tx - x) < c.w / 2 + r && Math.abs(tz - z) < c.d / 2 + r) top = Math.max(top, ty);
      return c.y - top;
    };
    for (const { clouds } of sets) {
      let least = Infinity;
      for (const c of clouds)
        for (let k = 0; k <= 8; k++) {
          const s = plazaCloudAt(c, c.from + ((c.to - c.from) * k) / 8);
          least = Math.min(least, lowest(c, s.x, s.z));
        }
      expect(least, 'the least clearance of any shipped form, anywhere on its slide (m)').toBeGreaterThan(3);
    }
  });
});
