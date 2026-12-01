import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, getBounds, type Document } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import shots from '@/content/shots/le-tigre-cakes.json';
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
