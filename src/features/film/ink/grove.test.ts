import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { HUB, coverFov } from '../hub';
import { HANDOFF } from '../plaza';
import { reseed, rnd } from './brushwork';
import { FOOT_CLEARED, FOOT_MOVED, GROVE_KEEP, balanceGrove, clearFoot, exportVariants, groveView, heightField, keepsClear, nearPlaza, sideWeights, type TreeRow } from './grove';
import { PAINT_R, SWAP, createInkPath, toPlaza, type InkData } from './path';

/*
 * Owner (Task 5e): "que en la plaza a ambos lados hayan muchos árboles, porque ahora a la derecha hay más que a
 * la izquierda". The clearing is ringed by forest on both sides, and no tree ever stands in what must stay in view.
 */
const exported = JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData;
const data = toPlaza(exported);
const raw = data.trees as TreeRow[];
/** The shipped ground (review 5e, M5): the export's terrain mesh in the plaza's coordinates, as world.ts reads it. */
let ground: (x: number, z: number) => number = () => 0;
beforeAll(async () => {
  const b = readFileSync(resolve(process.cwd(), 'public/film/ink/world.pk.glb'));
  const glb = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  let terrain: Mesh | undefined;
  glb.scene.traverse((o) => {
    if ((o as Mesh).isMesh && /^terrain/.test(o.parent?.name || o.name)) terrain = o as Mesh;
  });
  terrain!.updateWorldMatrix(true, false);
  const src = terrain!.geometry.attributes.position;
  const [ox, oy, oz] = exported.plazaCentre;
  const v = new Vector3();
  const pts = Array.from({ length: src.count }, (_, i) => v.fromBufferAttribute(src, i).applyMatrix4(terrain!.matrixWorld).toArray());
  ground = heightField({ count: pts.length, getX: (i) => pts[i][0] - ox, getY: (i) => pts[i][1] - oy, getZ: (i) => pts[i][2] - oz });
});
const flat = (x: number, z: number) => ground(x, z);
const VIEWS = [groveView('desktop'), groveView('mobile')];
const within = (a: number, b: number, share: number) => Math.min(a, b) >= Math.max(a, b) * (1 - share);

describe('the plaza\'s grove', () => {
  // the wide view, as the owner saw it (a phone's narrow view frames little of the grove's sides)
  it('was lopsided as exported, in the wide view (the case the owner saw)', () => {
    const w = sideWeights(raw.filter((t) => keepsClear(t, GROVE_KEEP)), groveView('desktop'));
    expect(within(w.left.ink, w.right.ink, 0.15) && within(w.left.n, w.right.n, 0.15)).toBe(false);
  });

  for (const layout of ['desktop', 'mobile'] as const) {
    const view = groveView(layout);

    it(`carries the same count and the same ink on both sides of the view, within 15 % (${layout})`, () => {
      const w = sideWeights(balanceGrove(raw, GROVE_KEEP, VIEWS, flat), view);
      expect(within(w.left.n, w.right.n, 0.15), JSON.stringify(w)).toBe(true);
      expect(within(w.left.ink, w.right.ink, 0.15), JSON.stringify(w)).toBe(true);
    });
  }

  it('keeps every tree out of the clearing, the stair path and the view of the stalls', () => {
    const grove = balanceGrove(raw, GROVE_KEEP, VIEWS, flat);
    for (const t of grove) expect(keepsClear(t, GROVE_KEEP), `tree ${t.map((v) => (v ?? -1).toFixed(1))}`).toBe(true);
    // every stall and the pond lie inside the clearing that is kept clear
    const c = GROVE_KEEP.clearing;
    for (const s of HUB) {
      expect(s.x > c.x0 + 2 && s.x < c.x1 - 2, `slot ${s.slug}`).toBe(true);
      expect(s.z > c.z0 + 2 && s.z < c.z1 - 2, `slot ${s.slug}`).toBe(true);
    }
  });

  it('stays a grove, not a wall: it adds trees, but no more than the export has near the plaza', () => {
    const before = raw.filter((t) => keepsClear(t, GROVE_KEEP)).length;
    const after = balanceGrove(raw, GROVE_KEEP, VIEWS, flat).length;
    expect(after).toBeGreaterThan(before);
    expect(after - before).toBeLessThan(80);
  });

  it('stands on the shipped ground: the terrain under the plaza and the climb, not a flat stand-in', () => {
    // the plaza's paving is the origin; the climb falls away below its stairs; the export's trees stand on it
    expect(Math.abs(ground(0, 0))).toBeLessThan(3);
    expect(ground(0, 120)).toBeLessThan(ground(0, 20) - 5);
    const off = raw.map((t) => Math.abs(t[1] - ground(t[0], t[2])));
    expect(off.reduce((a, b) => a + b, 0) / off.length).toBeLessThan(2);
  });

  // review 5e, I2: the grove's balance is the plaza's; the climb keeps every tree the export has
  it('leaves the climb\'s trees as exported (none removed, none added, none moved)', () => {
    const grove = balanceGrove(raw, GROVE_KEEP, VIEWS, flat);
    const climb = (ts: readonly TreeRow[]) => ts.filter((t) => !nearPlaza(t)).map((t) => t.join());
    expect(climb(grove)).toEqual(climb(raw));
    // and along the stair path beyond the plaza's views: the export's trees beside the big gate and the tunnel stay
    const byPath = (ts: readonly TreeRow[]) => ts.filter((t) => t[2] > GROVE_KEEP.view.z1 && Math.abs(t[0]) < 8).length;
    expect(byPath(grove)).toBe(byPath(raw));
  });

  // re-review 5e, I2: the silhouettes too. The 5d build drew each sprite's variant with seed 77, one draw per row,
  // the rows in export order; the balance drops and adds rows, so drawing in its order gave the climb other trees.
  it('draws every climb tree with the brush variant the approved 5d build gave it', () => {
    reseed(77);
    const approved = raw.map(() => Math.floor(rnd() * 4));
    const key = (t: readonly (number | undefined)[]) => t.slice(0, 6).join();
    const of = new Map(raw.map((t, i) => [key(t), approved[i]]));
    const v = exportVariants(raw.length);
    const grove = balanceGrove(raw.map(([x, y, z, h, r, k], i): TreeRow => [x, y, z, h, r, k, v[i]]), GROVE_KEEP, VIEWS, flat);
    const climb = grove.filter((t) => !nearPlaza(t));
    expect(climb.length).toBeGreaterThan(200);
    for (const t of climb) expect(t[6], `tree ${key(t)}`).toBe(of.get(key(t)));
    // what the old rule (one draw per row in the balanced order) gave them: most of the climb changed
    reseed(77);
    const old = grove.map(() => Math.floor(rnd() * 4));
    const moved = grove.filter((t, i) => !nearPlaza(t) && old[i] !== of.get(key(t))).length;
    expect(moved).toBeGreaterThan(100);
  });

  it('is deterministic', () => {
    expect(balanceGrove(raw, GROVE_KEEP, VIEWS, flat)).toEqual(balanceGrove(raw, GROVE_KEEP, VIEWS, flat));
  });

  it('reads its view from the plaza\'s hand-off camera', () => {
    const v = groveView('desktop');
    expect(v.position).toEqual(HANDOFF.desktop.position);
    expect(v.fov).toBeCloseTo(coverFov(HANDOFF.desktop.fov, HANDOFF.desktop.size[0] / HANDOFF.desktop.size[1], 1440 / 900), 6);
  });
});

/*
 * Owner (Task 8): "a la derecha del torii hay muchos árboles amontonados y queda feo". The scroll's painting is the 3D
 * world from the foot, so the trees at the foot themselves change: right of the big gate, one hero cedar and one
 * smaller, paler cedar behind it; nothing else of the climb.
 */
describe('the foot of the climb, as the scroll\'s painting frames it', () => {
  const variants = exportVariants(raw.length);
  const rows = raw.map(([x, y, z, h, r, k], i): TreeRow => [x, y, z, h, r, k, variants[i]]);
  const path = createInkPath(data);
  const gate = data.torii.find((t) => t.gate)!.p;
  /** Where a tree stands seen from the foot (layout): across the painting (0 left .. 1 right) and its distance. */
  const seen = (t: TreeRow, layout: 'desktop' | 'mobile') => {
    const pose = path.pose(SWAP, layout);
    const [px, py, pz] = pose.position;
    const f = [pose.target[0] - px, pose.target[2] - pz];
    const fl = Math.hypot(f[0], f[1]);
    const depth = ((t[0] - px) * f[0] + (t[2] - pz) * f[1]) / fl;
    const across = ((t[0] - px) * -f[1] + (t[2] - pz) * f[0]) / fl / depth;
    return { across, dist: Math.hypot(t[0] - px, t[1] + t[3] / 2 - py, t[2] - pz), depth };
  };
  const gateAcross = (layout: 'desktop' | 'mobile') => seen([gate[0], gate[1], gate[2], 0, 0, 0], layout).across;

  it('drops only the broadleaves crowding the gate\'s right: each near the foot, right of the stair line', () => {
    const out = clearFoot(rows, ground);
    expect(out.length).toBe(rows.length - FOOT_CLEARED.length);
    for (const i of FOOT_CLEARED) {
      const t = rows[i];
      expect(t[5], `row ${i}: a broadleaf`).toBe(1);
      expect(t[0], `row ${i}: right of the gate`).toBeGreaterThan(gate[0]);
      expect(seen(t, 'desktop').dist, `row ${i}: within the painting's brush front`).toBeLessThan(PAINT_R + 2);
    }
    // every other row as exported, its brush variant kept
    const key = (t: readonly (number | undefined)[]) => t.slice(0, 7).join();
    const kept = rows.filter((_, i) => !FOOT_CLEARED.includes(i) && !(i in FOOT_MOVED)).map(key);
    expect(out.filter((_, j) => kept.includes(key(out[j]))).map(key)).toEqual(kept);
  });

  it('keeps the hero cedar as it was, and moves the second cedar back, smaller and paler', () => {
    const out = clearFoot(rows, ground);
    const hero = rows[140];
    expect(hero[5]).toBe(0);
    expect(out).toContainEqual(hero);
    const [i, m] = Object.entries(FOOT_MOVED).map(([k, v]) => [Number(k), v] as const)[0];
    const was = rows[i];
    const now = out.find((t) => t[0] === was[0] && t[2] === was[2] - m.back)!;
    expect(was[5]).toBe(0);
    expect(now[3]).toBeLessThan(was[3]);
    expect(now[7]).toBeLessThan(0.72);   // paler than any climb tree's own tone (0.72..0.92)
    expect(now[6]).toBe(was[6]);
    expect(Math.abs(now[1] - was[1] - (ground(now[0], now[2]) - ground(was[0], was[2])))).toBeLessThan(1e-9);
  });

  /** The painting's half width as a tangent (opening.ts paintCamera: the live view's on a wide view, half its height on a tall one). */
  const halfWidth = (layout: 'desktop' | 'mobile') => {
    const [w, h] = layout === 'desktop' ? [1440, 900] : [390, 844];
    const pose = path.pose(SWAP, layout);
    const tanV = Math.tan((coverFov(pose.fov, pose.cover ?? 1, w / h) * Math.PI) / 360);
    return tanV * Math.max(w / h, 0.5);
  };
  // (within the brush front: its edge's soft band ends 1.5 m past PAINT_R; past it a tree is at most a broken wash)
  for (const [layout, expected] of [['desktop', [140, 150]], ['mobile', [140, 150]]] as const) {
    it(`right of the gate, in the painting and within its brush front: the hero cedar and the paler one (${layout})`, () => {
      const right = (ts: readonly TreeRow[]) =>
        ts.filter((t) => {
          const s = seen(t, layout);
          // its trunk right of the gate's middle, its sprite (world.ts: r × 1.25 a broadleaf's half width, × 0.8 a cedar's) in frame
          const half = (t[4] * (t[5] ? 1.25 : 0.8)) / s.depth;
          return !nearPlaza(t) && s.depth > 1 && s.dist < PAINT_R + 1.5 && s.across > gateAcross(layout) && s.across - half < halfWidth(layout);
        });
      // (as exported: the tangle, several more)
      expect(right(rows).length).toBeGreaterThanOrEqual(expected.length + 2);
      const after = right(clearFoot(rows, ground));
      expect(after.map((t) => rows.findIndex((r) => r[0] === t[0] && r[5] === t[5] && r[3] >= t[3]))).toEqual(expected);
    });
  }

  it('changes nothing else of the climb through the grove\'s balance: every other climb tree and its brush variant', () => {
    const grove = balanceGrove(clearFoot(rows, ground), GROVE_KEEP, VIEWS, flat);
    const climb = grove.filter((t) => !nearPlaza(t)).map((t) => t.slice(0, 7).join());
    const expected = clearFoot(rows, ground).filter((t) => !nearPlaza(t)).map((t) => t.slice(0, 7).join());
    expect(climb).toEqual(expected);
    expect(climb.length).toBe(rows.filter((t) => !nearPlaza(t)).length - FOOT_CLEARED.length);
  });
});
