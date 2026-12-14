import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Vector3, type BufferGeometry, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { HUB } from '../hub';
import type { InkData } from './path';

/*
 * The drawn plaza and the hub's mechanics must agree (review 4d, M1). Taps, the overlay, the quads and the
 * stories place the stalls with HUB (PLAZA_PLACES, the projects' order), while the stalls you SEE come from
 * the ink Blender export (world.pk.glb, its noren atlas baked in the export's project order). This reads the
 * shipped export and checks that:
 *  - a stall stands at every place with a project and none at a spare place;
 *  - each noren hangs at the place whose project's name it carries.
 */

const ROOT = process.cwd();
const data = JSON.parse(readFileSync(resolve(ROOT, 'public/film/ink/data.json'), 'utf8')) as InkData;
const O = data.plazaCentre;
/** The noren atlas's bands (art/blender/ink_export.py `noren`): a 12 px gap, then 280 px a band, in a 2048 px
 * sheet; glTF flips v, so band i covers 1 - (12 + 292 i + [0, 280]) / 2048. */
const bandOf = (v: number) => Math.floor((1 - v) * 2048 - 12) / 292;

const meshes = new Map<string, Mesh>();
beforeAll(async () => {
  const buf = readFileSync(resolve(ROOT, 'public/film/ink/world.pk.glb'));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  // Each named node carries its mesh as a child (meshopt splits nothing here: one primitive each).
  gltf.scene.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) meshes.set(m.name.startsWith('mesh_') ? (m.parent?.name ?? m.name) : m.name, m);
  });
});

/** Every triangle's centre in the plaza's coordinates, with its mean v. */
function triangles(m: Mesh) {
  const g = m.geometry as BufferGeometry;
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const idx = g.index;
  const n = (idx ? idx.count : p.count) / 3;
  const v = new Vector3();
  const out: { x: number; z: number; v: number }[] = [];
  for (let t = 0; t < n; t++) {
    let x = 0, z = 0, vv = 0;
    for (let j = 0; j < 3; j++) {
      const i = idx ? idx.getX(3 * t + j) : 3 * t + j;
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      x += (v.x - O[0]) / 3;
      z += (v.z - O[2]) / 3;
      vv += (uv ? uv.getY(i) : 0) / 3;
    }
    out.push({ x, z, v: vv });
  }
  return out;
}

const places = HUB.filter((s) => s.kind !== 'pond');
/** The place nearest a point on the paving, and how far it is. */
function nearest(x: number, z: number) {
  let best = places[0];
  let d = Infinity;
  for (const s of places) {
    const e = Math.hypot(x - s.x, z - s.z);
    if (e < d) [best, d] = [s, e];
  }
  return { slot: best, d };
}

describe('the ink stalls stand on the hub\'s places', () => {
  it('a stall at every place with a project, centred on it, and none at a spare place', () => {
    const at = new Map<number, { n: number; x: number; z: number }>();
    for (const t of triangles(meshes.get('stalls')!)) {
      const { slot, d } = nearest(t.x, t.z);
      expect(d, 'every part of a stall is within its place').toBeLessThan(4);
      const k = places.indexOf(slot);
      const c = at.get(k) ?? { n: 0, x: 0, z: 0 };
      at.set(k, { n: c.n + 1, x: c.x + t.x, z: c.z + t.z });
    }
    for (const [k, s] of places.entries()) {
      const c = at.get(k);
      if (s.kind === 'spare') {
        expect(c, `spare place ${k}`).toBeUndefined();
        continue;
      }
      expect(c, s.slug!).toBeDefined();
      expect(Math.hypot(c!.x / c!.n - s.x, c!.z / c!.n - s.z), s.slug!).toBeLessThan(0.6);
    }
  });

  it('each noren hangs at the place of the project whose name it carries', () => {
    const bands = new Map<number, Map<number, number>>();
    for (const t of triangles(meshes.get('noren')!)) {
      const { slot, d } = nearest(t.x, t.z);
      expect(d).toBeLessThan(4);
      const k = places.indexOf(slot);
      const b = Math.floor(bandOf(t.v));
      const h = bands.get(k) ?? new Map<number, number>();
      h.set(b, (h.get(b) ?? 0) + 1);
      bands.set(k, h);
    }
    for (const [k, s] of places.entries()) {
      if (s.kind === 'spare') {
        expect(bands.get(k), `spare place ${k}`).toBeUndefined();
        continue;
      }
      // the band most of its cloth reads from (a triangle on a band's edge may average into the gap)
      const h = [...bands.get(k)!.entries()].sort((a, b) => b[1] - a[1]);
      const band = h[0][0];
      const name = projects.find((p) => p.slug === s.slug)!.name;
      expect(data.noren[band]?.name, s.slug!).toBe(name.toUpperCase());
    }
  });
});
