import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, type Document, type Mesh, type Node } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';

/** The sites that play in the shop window: a clip and a poster each, plus one still. */
const SCREENS = resolve(process.cwd(), 'public/stage/screens');
const MAX_CLIP_BYTES = 1_258_291;

describe('shop window screens', () => {
  it.each(['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai'])('%s has a clip within 1.2 MB and a poster', (id) => {
    const clip = resolve(SCREENS, `${id}.mp4`);
    expect(existsSync(clip), `${id}.mp4`).toBe(true);
    expect(statSync(clip).size).toBeLessThanOrEqual(MAX_CLIP_BYTES);
    expect(existsSync(resolve(SCREENS, `${id}.webp`)), `${id}.webp`).toBe(true);
  });

  it('shows Rally Voley as a still', () => {
    expect(existsSync(resolve(SCREENS, 'rally-voley.webp'))).toBe(true);
  });
});

/*
 * The shop kit built by `art/blender/build_shop.py` and compressed by
 * `scripts/optimize-shop.mjs` (contract: public/shop/README.md). Metres,
 * three.js axes: origin at the plinth's front-centre floor, the shop faces +Z.
 */
const SHOP = resolve(process.cwd(), 'public/shop');
const GLB = resolve(SHOP, 'shop.glb');
const MAX_BYTES = 1_572_864;
const MAX_TRIANGLES = 40_000;

const NODES = [
  'plinth',
  'shell',
  'facade',
  'pilasters',
  'cornice',
  'window_frame',
  'window_screen',
  'door',
  'door_frame',
  'awning',
  'sign_board',
  'sign_face',
  'shutter_window',
  'shutter_door',
  'interior',
  'layer_blueprint',
  'layer_lights',
] as const;
/** Nodes whose origin is a pivot (hinge, roll top); every other node keeps an identity transform. */
const PIVOTS = ['door', 'shutter_window', 'shutter_door'];
/** Line geometry: unlit, so it carries no lightmap UVs. */
const LINES = ['layer_blueprint'];

let doc: Document;
const nodeByName = (name: string): Node => {
  const node = doc.getRoot().listNodes().find((n) => n.getName() === name);
  if (!node) throw new Error(`missing node ${name}`);
  return node;
};
const meshOf = (name: string): Mesh => {
  const mesh = nodeByName(name).getMesh();
  if (!mesh) throw new Error(`node ${name} has no mesh`);
  return mesh;
};
const triangles = (mesh: Mesh): number =>
  mesh.listPrimitives().reduce((sum, p) => sum + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0);

/** Axis-aligned bounds of a mesh in node space. */
function bounds(mesh: Mesh): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!;
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], v[k]);
        max[k] = Math.max(max[k], v[k]);
      }
    }
  }
  return { min, max };
}

/** Min and max of a 2-component UV attribute. */
function uvRange(name: string, attribute: string): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  for (const prim of meshOf(name).listPrimitives()) {
    const uv = prim.getAttribute(attribute)!;
    const v = [0, 0];
    for (let i = 0; i < uv.getCount(); i++) {
      uv.getElement(i, v);
      for (let k = 0; k < 2; k++) {
        min[k] = Math.min(min[k], v[k]);
        max[k] = Math.max(max[k], v[k]);
      }
    }
  }
  return { min, max };
}

const lightmaps = (): string[] => (existsSync(SHOP) ? readdirSync(SHOP).filter((f) => /^lightmap-.*\.webp$/.test(f)) : []);

describe('shop.glb', () => {
  beforeAll(async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    doc = await io.read(GLB);
  });

  it('fits the 1.5 MB budget together with its lightmaps', () => {
    const files = lightmaps();
    expect(files.length).toBeGreaterThan(0);
    const total = [GLB, ...files.map((f) => resolve(SHOP, f))].reduce((sum, f) => sum + statSync(f).size, 0);
    expect(total).toBeLessThanOrEqual(MAX_BYTES);
  });

  it('has every kit node, each with one mesh primitive (one draw call)', () => {
    for (const name of NODES) {
      expect(meshOf(name).listPrimitives(), name).toHaveLength(1);
    }
  });

  it('stays under the triangle budget', () => {
    const total = doc.getRoot().listMeshes().reduce((sum, m) => sum + triangles(m), 0);
    expect(total).toBeLessThanOrEqual(MAX_TRIANGLES);
  });

  it('embeds no textures or images (the lightmaps ship as separate WebP files)', () => {
    expect(doc.getRoot().listTextures()).toHaveLength(0);
    expect(doc.getRoot().listCameras()).toHaveLength(0);
  });

  it('declares KHR_mesh_quantization and meshopt compression', () => {
    const used = doc.getRoot().listExtensionsUsed().map((e) => e.extensionName);
    expect(used).toContain('KHR_mesh_quantization');
    expect(used).toContain('EXT_meshopt_compression');
  });

  it('gives every mesh except the lines a 16-bit lightmap UV set inside 0-1 and names its lightmap', () => {
    for (const name of NODES.filter((n) => !LINES.includes(n))) {
      const uv2 = meshOf(name).listPrimitives()[0].getAttribute('TEXCOORD_1');
      expect(uv2, name).not.toBeNull();
      // 8-bit UVs step every 1/255 of the atlas: far too coarse for a 2048 lightmap.
      expect([5121, 5120], name).not.toContain(uv2!.getComponentType());
      const { min, max } = uvRange(name, 'TEXCOORD_1');
      expect(min[0], name).toBeGreaterThanOrEqual(0);
      expect(min[1], name).toBeGreaterThanOrEqual(0);
      expect(max[0], name).toBeLessThanOrEqual(1);
      expect(max[1], name).toBeLessThanOrEqual(1);
      const file = (nodeByName(name).getExtras() as { lightmap?: string }).lightmap;
      expect(file, name).toMatch(/^lightmap-.*\.webp$/);
      expect(existsSync(resolve(SHOP, file!)), file).toBe(true);
    }
  });

  it('keeps identity transforms except on the pivot nodes', () => {
    for (const name of NODES.filter((n) => !PIVOTS.includes(n))) {
      const node = nodeByName(name);
      expect(node.getTranslation(), name).toEqual([0, 0, 0]);
      expect(node.getRotation(), name).toEqual([0, 0, 0, 1]);
      expect(node.getScale(), name).toEqual([1, 1, 1]);
    }
  });

  it('puts the origin at the plinth front-centre floor, the shop facing +Z', () => {
    const { min, max } = bounds(meshOf('plinth'));
    expect(min[1]).toBeCloseTo(0, 2);
    expect(max[2]).toBeCloseTo(0, 2);
    expect(min[0] + max[0]).toBeCloseTo(0, 2);
    const facade = bounds(meshOf('facade'));
    expect(facade.max[2]).toBeLessThan(0);
    expect(facade.max[1]).toBeGreaterThan(3);
  });

  it('hangs the door from its hinge: the leaf runs from the origin towards -X', () => {
    const { min, max } = bounds(meshOf('door'));
    expect(max[0]).toBeLessThan(0.05);
    expect(min[0]).toBeLessThan(-0.7);
    expect(min[1]).toBeGreaterThan(-0.3);
    expect(nodeByName('door').getTranslation()[1]).toBeCloseTo(0, 2);
  });

  it.each(['shutter_window', 'shutter_door'])('rolls %s down from its origin at the roll top', (name) => {
    const { min, max } = bounds(meshOf(name));
    expect(max[1]).toBeLessThan(0.05);
    expect(min[1]).toBeLessThan(-1);
    expect(nodeByName(name).getTranslation()[1]).toBeGreaterThan(2);
  });

  it('gives window_screen a 5:3 plane facing +Z with 0-1 UVs', () => {
    const { min, max } = bounds(meshOf('window_screen'));
    expect(max[2] - min[2]).toBeLessThan(0.01);
    expect((max[0] - min[0]) / (max[1] - min[1])).toBeCloseTo(5 / 3, 2);
    const normal = [0, 0, 0];
    meshOf('window_screen').listPrimitives()[0].getAttribute('NORMAL')!.getElement(0, normal);
    expect(normal[2]).toBeGreaterThan(0.99);
    const uv = uvRange('window_screen', 'TEXCOORD_0');
    expect(uv.min).toEqual([0, 0].map((v) => expect.closeTo(v, 3)));
    expect(uv.max).toEqual([1, 1].map((v) => expect.closeTo(v, 3)));
  });

  it('gives sign_face 0-1 UVs for its canvas texture and the awning stripe UVs', () => {
    const sign = uvRange('sign_face', 'TEXCOORD_0');
    expect(sign.min).toEqual([0, 0].map((v) => expect.closeTo(v, 3)));
    expect(sign.max).toEqual([1, 1].map((v) => expect.closeTo(v, 3)));
    expect(meshOf('awning').listPrimitives()[0].getAttribute('TEXCOORD_0')).not.toBeNull();
  });
});
