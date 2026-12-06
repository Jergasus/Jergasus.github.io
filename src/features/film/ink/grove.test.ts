import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { HUB, coverFov } from '../hub';
import { HANDOFF } from '../plaza';
import { reseed, rnd } from './brushwork';
import { GROVE_KEEP, balanceGrove, exportVariants, groveView, heightField, keepsClear, nearPlaza, sideWeights, type TreeRow } from './grove';
import { toPlaza, type InkData } from './path';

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
