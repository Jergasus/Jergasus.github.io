import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, type Document, type Mesh, type Node } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { SCREEN } from './inspect';

/**
 * The street kit built by `art/blender/build_street.py`. Every mesh node has an
 * identity transform, so scene code can use `node.geometry` directly; the
 * geometry sits in metres around the point where code places it, facing +X.
 */
const GLB = resolve(process.cwd(), 'public/street/street.glb');
const MAX_BYTES = 1_572_864;
const MAX_TRIANGLES = 60_000;

const PEOPLE = ['person_a', 'person_b', 'person_c', 'person_d'] as const;
const MESH_NODES = [
  'yatai_base',
  'noren_panel',
  'screen_slot',
  'prop_sweets',
  'prop_games',
  'prop_omikuji',
  'prop_ball',
  'prop_masks',
  'prop_closed_shutter',
  'torii',
  'shrine',
  'lantern',
  'ground_tile',
  'bg_stall_silhouette',
  ...PEOPLE,
  'goldfish',
  'omikuji_paper',
  'ball',
  'incense',
] as const;
/** Stall-local attach points, children of `yatai_base`. */
const ANCHORS = [
  'anchor_screen',
  'anchor_prop',
  'anchor_noren_0',
  'anchor_noren_1',
  'anchor_noren_2',
  'anchor_noren_3',
  'anchor_shutter',
  'anchor_lantern_0',
  'anchor_lantern_1',
  'anchor_sign',
] as const;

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

beforeAll(async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  doc = await io.read(GLB);
});

describe('street.glb', () => {
  it('fits the 1.5 MB budget', () => {
    expect(statSync(GLB).size).toBeLessThanOrEqual(MAX_BYTES);
  });

  it('has every kit node and stall anchor', () => {
    const names = doc.getRoot().listNodes().map((n) => n.getName());
    for (const name of [...MESH_NODES, ...ANCHORS]) expect(names).toContain(name);
    for (const name of MESH_NODES) expect(nodeByName(name).getMesh(), name).not.toBeNull();
    const yataiChildren = nodeByName('yatai_base').listChildren().map((n) => n.getName());
    for (const anchor of ANCHORS) expect(yataiChildren).toContain(anchor);
  });

  it('keeps identity transforms on mesh nodes (optimize must not bake quantization into nodes)', () => {
    for (const name of MESH_NODES) {
      const node = nodeByName(name);
      expect(node.getTranslation(), name).toEqual([0, 0, 0]);
      expect(node.getRotation(), name).toEqual([0, 0, 0, 1]);
      expect(node.getScale(), name).toEqual([1, 1, 1]);
    }
  });

  it('declares KHR_mesh_quantization for its int8 normals (else it is invalid glTF)', () => {
    const used = doc.getRoot().listExtensionsUsed().map((e) => e.extensionName);
    expect(used).toContain('KHR_mesh_quantization');
    expect(used).toContain('EXT_meshopt_compression');
  });

  it('has no textures, no images and at most one placeholder material', () => {
    const root = doc.getRoot();
    expect(root.listTextures()).toHaveLength(0);
    expect(root.listMaterials().length).toBeLessThanOrEqual(1);
    expect(root.listCameras()).toHaveLength(0);
  });

  it('stays under the triangle budget', () => {
    const total = doc.getRoot().listMeshes().reduce((sum, m) => sum + triangles(m), 0);
    expect(total).toBeLessThanOrEqual(MAX_TRIANGLES);
  });

  it('colours every mesh with RGBA vertex colours', () => {
    for (const name of MESH_NODES) {
      for (const prim of meshOf(name).listPrimitives()) {
        expect(prim.getAttribute('COLOR_0')?.getType(), name).toBe('VEC4');
      }
    }
  });

  it('builds a yatai 2.6 m tall inside that faces +X from its front', () => {
    const { min, max } = bounds(meshOf('yatai_base'));
    expect(max[1]).toBeGreaterThanOrEqual(2.6);
    expect(min[1]).toBeGreaterThanOrEqual(-0.01);
    expect(max[0]).toBeLessThan(0.6);
    expect(min[0]).toBeLessThan(-1.5);
  });

  it('gives screen_slot a 1.0 x 0.6 m plane facing +X with 0-1 UVs', () => {
    const prim = meshOf('screen_slot').listPrimitives()[0];
    const { min, max } = bounds(meshOf('screen_slot'));
    expect(max[0] - min[0]).toBeLessThan(0.01);
    expect(max[2] - min[2]).toBeCloseTo(1.0, 1);
    expect(max[1] - min[1]).toBeCloseTo(0.6, 1);
    const normal = [0, 0, 0];
    prim.getAttribute('NORMAL')!.getElement(0, normal);
    expect(normal[0]).toBeGreaterThan(0.99);
    const uv = prim.getAttribute('TEXCOORD_0')!;
    const all = Array.from({ length: uv.getCount() }, (_, i) => uv.getElement(i, [0, 0]));
    expect(Math.min(...all.map((u) => u[0]))).toBeCloseTo(0, 3);
    expect(Math.max(...all.map((u) => u[0]))).toBeCloseTo(1, 3);
    expect(Math.min(...all.map((u) => u[1]))).toBeCloseTo(0, 3);
    expect(Math.max(...all.map((u) => u[1]))).toBeCloseTo(1, 3);
  });

  it('keeps noren_panel white so code can tint it', () => {
    const color = meshOf('noren_panel').listPrimitives()[0].getAttribute('COLOR_0')!;
    const c = [0, 0, 0, 0];
    for (let i = 0; i < color.getCount(); i++) {
      color.getElement(i, c);
      expect(Math.min(c[0], c[1], c[2])).toBeGreaterThan(0.98);
    }
  });

  it('hangs the lantern (~0.45 m) from its origin', () => {
    const { min, max } = bounds(meshOf('lantern'));
    expect(max[1]).toBeCloseTo(0, 2);
    expect(max[1] - min[1]).toBeGreaterThan(0.4);
    expect(max[1] - min[1]).toBeLessThan(0.5);
  });

  it('sizes the torii (~5 m) and the 4 x 4 m ground tile', () => {
    const torii = bounds(meshOf('torii'));
    expect(torii.max[1] - torii.min[1]).toBeGreaterThan(4.6);
    expect(torii.max[1] - torii.min[1]).toBeLessThan(5.4);
    const tile = bounds(meshOf('ground_tile'));
    expect(tile.max[0] - tile.min[0]).toBeCloseTo(4, 2);
    expect(tile.max[2] - tile.min[2]).toBeCloseTo(4, 2);
  });

  it('puts the screen and prop anchors on the 1.0 m counter top, in front of the body', () => {
    for (const name of ['anchor_screen', 'anchor_prop']) {
      const [x, y] = nodeByName(name).getTranslation();
      expect(y).toBeCloseTo(1.0, 3);
      expect(x).toBeLessThan(0);
      expect(x).toBeGreaterThan(-0.8);
    }
  });

  it('matches the screen anchor and slot the inspect camera frames (inspect.ts SCREEN)', () => {
    const anchor = nodeByName('anchor_screen').getTranslation();
    for (let k = 0; k < 3; k++) expect(anchor[k]).toBeCloseTo(SCREEN.anchor[k], 3);
    const slot = bounds(meshOf('screen_slot'));
    expect(slot.max[1] - slot.min[1]).toBeCloseTo(SCREEN.height, 3);
    expect(slot.max[2] - slot.min[2]).toBeCloseTo(SCREEN.width, 3);
  });

  it('uses vertex alpha as a motion weight: 0 on rigid meshes, 0-1 down the noren', () => {
    const alphas = (name: string) => {
      const out: number[] = [];
      const c = [0, 0, 0, 0];
      for (const prim of meshOf(name).listPrimitives()) {
        const color = prim.getAttribute('COLOR_0')!;
        for (let i = 0; i < color.getCount(); i++) out.push(color.getElement(i, c)[3]);
      }
      return out;
    };
    expect(Math.max(...alphas('yatai_base'))).toBe(0);
    expect(Math.max(...alphas('torii'))).toBe(0);
    expect(Math.min(...alphas('noren_panel'))).toBe(0);
    expect(Math.max(...alphas('noren_panel'))).toBeCloseTo(1, 2);
  });

  it.each(PEOPLE)('%s is a ~900 tri standing figure with a 0-1 height gradient in alpha', (name) => {
    const mesh = meshOf(name);
    expect(triangles(mesh)).toBeGreaterThan(600);
    expect(triangles(mesh)).toBeLessThanOrEqual(1100);
    const { min, max } = bounds(mesh);
    expect(min[1]).toBeCloseTo(0, 2);
    const height = max[1] - min[1];
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const color = prim.getAttribute('COLOR_0')!;
      const p = [0, 0, 0];
      const c = [0, 0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, p);
        color.getElement(i, c);
        expect(Math.abs(c[3] - (p[1] - min[1]) / height)).toBeLessThan(0.02);
      }
    }
  });
});

/** The sites that play on the stall counters (Task 8): a clip and a poster each, plus one still. */
const SCREENS = resolve(process.cwd(), 'public/street/screens');
const MAX_CLIP_BYTES = 1_258_291;

describe('stall screens', () => {
  it.each(['le-tigre-cakes', 'questday', 'sakurai'])('%s has a clip within 1.2 MB and a poster', (id) => {
    const clip = resolve(SCREENS, `${id}.mp4`);
    expect(existsSync(clip), `${id}.mp4`).toBe(true);
    expect(statSync(clip).size).toBeLessThanOrEqual(MAX_CLIP_BYTES);
    expect(existsSync(resolve(SCREENS, `${id}.webp`)), `${id}.webp`).toBe(true);
  });

  it('shows Rally Voley as a still', () => {
    expect(existsSync(resolve(SCREENS, 'rally-voley.webp'))).toBe(true);
  });
});
