import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, getBounds, type Document } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import shots from '@/content/shots/le-tigre-cakes.json';
import { SLOTS } from './scene/Street';
import { TILE, VARIANT_WIDTH } from './street';
import { FACADE_Z, PIECE_NAMES, SHOT_LAYOUT, WINDOW } from './timeline';

/*
 * The pure timeline frames the shop without loading it, from a few measured
 * numbers of the kit (art/blender/SHOP_CONTRACT.md). They must match the GLB.
 */
let doc: Document;
beforeAll(async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  doc = await io.read(resolve(process.cwd(), 'public/shop/shop.glb'));
});

const bounds = (name: string) => {
  const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node) throw new Error(`no node ${name}`);
  return getBounds(node);
};

describe('the shop numbers the timeline frames', () => {
  it('the window glass', () => {
    const { min, max } = bounds('window_screen');
    expect(WINDOW.x).toBeCloseTo((min[0] + max[0]) / 2, 2);
    expect(WINDOW.y).toBeCloseTo((min[1] + max[1]) / 2, 2);
    expect(WINDOW.z).toBeCloseTo(max[2], 2);
    expect(WINDOW.w).toBeCloseTo(max[0] - min[0], 2);
    expect(WINDOW.h).toBeCloseTo(max[1] - min[1], 2);
  });

  it('the facade front', () => {
    expect(FACADE_Z).toBeCloseTo(bounds('facade').max[2], 2);
  });
});

describe('the build shots (scripts/capture-shots.ts)', () => {
  it.each(Object.entries(SHOT_LAYOUT))('%s uses a shot that exists, with every piece inside the screen', (layout, size) => {
    const shot = shots[size];
    expect(shot, layout).toBeDefined();
    const file = resolve(process.cwd(), 'public', shot.image.replace(/^\//, ''));
    expect(existsSync(file), file).toBe(true);
    expect(statSync(file).size).toBeLessThan(400_000);
    for (const name of PIECE_NAMES) {
      const [x0, y0, x1, y1] = shot.slices[name];
      expect(x0, name).toBeGreaterThanOrEqual(0);
      expect(y0, name).toBeGreaterThanOrEqual(0);
      expect(x1, name).toBeLessThanOrEqual(1);
      expect(y1, name).toBeLessThanOrEqual(1);
      expect(x1, name).toBeGreaterThan(x0);
      expect(y1, name).toBeGreaterThan(y0);
    }
  });

  it('the phone shot is the 390 px first screen', () => {
    expect(shots['390']).toMatchObject({ width: 390, height: 844 });
    expect(shots['1440']).toMatchObject({ width: 1440, height: 900 });
  });
});

/*
 * The street kit (art/blender/build_street.py, STREET_CONTRACT.md): its
 * budgets (spec §9: GLB ≤ ~350 KB, lightmap ≤ ~150 KB), its nodes, and the
 * widths the pure street layout (street.ts) lines up.
 */
describe('the street kit', () => {
  let street: Document;
  beforeAll(async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    street = await io.read(resolve(process.cwd(), 'public/street/street.glb'));
  });

  it('keeps its budgets', () => {
    expect(statSync(resolve(process.cwd(), 'public/street/street.glb')).size).toBeLessThanOrEqual(350_000);
    expect(statSync(resolve(process.cwd(), 'public/street/lightmap-0.webp')).size).toBeLessThanOrEqual(150_000);
  });

  it('has every variant, its blank sign face and the pavement tile, each one mesh, the lightmap scale in the scene', () => {
    const names = street.getRoot().listNodes().map((n) => n.getName());
    for (const v of Object.keys(VARIANT_WIDTH)) {
      expect(names).toContain(`street_${v}`);
      expect(names).toContain(`street_${v}_sign`);
    }
    expect(names).toContain('street_pavement');
    for (const node of street.getRoot().listNodes()) expect(node.getMesh()?.listPrimitives()).toHaveLength(1);
    const k = street.getRoot().listScenes()[0].getExtras().lightmapIntensity;
    expect(typeof k).toBe('number');
    expect(k as number).toBeGreaterThan(0);
  });

  it('every variant is as wide as the layout says, its facade on the shop kit line, standing on the pavement', () => {
    for (const [v, w] of Object.entries(VARIANT_WIDTH)) {
      const node = street.getRoot().listNodes().find((n) => n.getName() === `street_${v}`)!;
      const { min, max } = getBounds(node);
      expect(max[0] - min[0], v).toBeGreaterThanOrEqual(w);
      expect(max[0] - min[0], v).toBeLessThan(w + 0.4);
      expect(node.getExtras().width, v).toBeCloseTo(w, 6);
      expect(min[1], v).toBeGreaterThanOrEqual(0.13);
      // The facade at the kit's line (z -1.36), its awning and sills out over the pavement, never past the kerb.
      expect(max[2], v).toBeGreaterThan(-1.36);
      expect(max[2], v).toBeLessThan(0);
    }
    const tile = street.getRoot().listNodes().find((n) => n.getName() === 'street_pavement')!;
    const { min, max } = getBounds(tile);
    expect(max[0] - min[0]).toBeCloseTo(TILE, 2);
    expect(max[2]).toBeCloseTo(0, 2);
    expect(max[1]).toBeCloseTo(0.14, 2);
  });


  it('dresses by slot: COLOR_0 holds the part slots of street.ts SLOTS', () => {
    const slots = new Set<number>();
    for (const node of street.getRoot().listNodes()) {
      const color = node.getMesh()!.listPrimitives()[0].getAttribute('COLOR_0');
      expect(color, node.getName()).not.toBeNull();
      const el: number[] = [];
      for (let i = 0; i < color!.getCount(); i++) slots.add(Math.round(color!.getElement(i, el)[0] * 15));
    }
    // Every vertex names a slot the shader dresses, and every slot is used somewhere in the kit.
    expect([...slots].sort((a, b) => a - b)).toEqual(Object.values(SLOTS).sort((a, b) => a - b));
  });
});
