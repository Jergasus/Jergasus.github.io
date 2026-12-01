import { resolve } from 'node:path';
import { NodeIO, getBounds, type Document } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { BLADE_SIGN } from './hub';
import { atlasLayout, cellAspect } from './signAtlas';
import { VARIANT_WIDTH } from './street';

// Review round 2, fix 2: every sign's atlas cell has the aspect of the mesh it is drawn on (within 5 %),
// so no name is squeezed: the street kit's facade signs (from the GLB) and the plaza's blades.
let street: Document;
beforeAll(async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  street = await io.read(resolve(process.cwd(), 'public/street/street.glb'));
});

const signAspect = (variant: string) => {
  const node = street.getRoot().listNodes().find((n) => n.getName() === `street_${variant}_sign`)!;
  const { min, max } = getBounds(node);
  return (max[0] - min[0]) / (max[1] - min[1]);
};

describe('the sign atlas', () => {
  it('gives every facade sign and every blade a cell of its own mesh\'s aspect (±5 %)', () => {
    const variants = Object.keys(VARIANT_WIDTH);
    const blade = BLADE_SIGN.out / BLADE_SIGN.h;
    const items = [...variants.map((v) => ({ aspect: signAspect(v), shape: 'face' as const })), { aspect: blade, shape: 'blade' as const }, { aspect: blade, shape: 'blade' as const }, { aspect: blade, shape: 'blade' as const }];
    const { height, cells, rects } = atlasLayout(items);
    items.forEach((it, i) => {
      expect(Math.abs(cellAspect(cells[i], height) / it.aspect - 1), `${i}`).toBeLessThanOrEqual(0.05);
    });
    // Every mesh's aspect is a wide board (the facade signs 7-11:1, the blades about 4:1).
    for (const v of variants) expect(signAspect(v)).toBeGreaterThan(6);
    // The cells never overlap and fit the canvas, a power of two tall.
    expect(Math.log2(height) % 1).toBe(0);
    for (let i = 0; i < rects.length; i++) {
      expect(rects[i].y + rects[i].h).toBeLessThanOrEqual(height);
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${i} × ${j}`).toBe(false);
      }
    }
  });
});
