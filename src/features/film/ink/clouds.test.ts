import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BufferAttribute, BufferGeometry as BufferGeometryC, type Box3, type BufferGeometry, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLOUD_CLEAR, toriiKind, clearance, climbClouds, gateBoxes, measureGate, type Card, type GateShape } from './clouds';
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
