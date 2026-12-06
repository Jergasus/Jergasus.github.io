/*
 * The world in ink (spec §8i), ported from the approved spike (art/realtime/ink/world.js): the torii
 * path and the plaza from the Blender scene (public/film/ink: world.pk.glb, torii.pk.glb, data.json),
 * with the brushed trees, the sacred camphor, the koi pond and the clouds built here. Everything is
 * placed in the plaza's coordinates (path.ts toPlaza), where the hub has its stalls.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CustomBlending,
  DataTexture,
  DynamicDrawUsage,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  NoColorSpace,
  PlaneGeometry,
  RGBAFormat,
  RedFormat,
  ShaderMaterial,
  SphereGeometry,
  SrcColorFactor,
  TextureLoader,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  Vector4,
  ZeroFactor,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { backgroundMaterial, cloudMaterial, mountainMaterial, veilMaterial, UNDER_GLSL, UNDER_WATER_GLSL, CLOUD_GLSL, hullMaterial, inkMaterial, shared, strokeGeometry, strokeMaterial, washMaterial } from './materials';
import { INK_SIZES, loadShare, type InkFile } from './sizes';
import { weld } from './weld';
import { CLOUD_DRIFT, climbClouds as climbCloudCards, gateBoxes, measureGate, toriiKind, toriiMatrix } from './clouds';
import { toPlaza, type Atmosphere, type InkData, type V3 } from './path';
import { GROVE_KEEP, balanceGrove, exportVariants, groveTone, groveView, heightField, nearPlaza, type TreeRow } from './grove';
import { BOUGH, TREE_ATLAS } from './brushwork';
import { brush, mistNoise, reseed, rnd, splat, treeAtlas } from './textures';

/** Where the ink world's files are. */
export const INK_BASE = '/film/ink';

const VERMILION: V3 = [0.83, 0.25, 0.13];
const BLACK_LACQUER = 0.78;

/** A world-space float copy of a (possibly quantised) glTF mesh geometry, moved by `shift` (the plaza's coordinates). */
function flat(mesh: Mesh, shift: V3 = [0, 0, 0]) {
  mesh.updateWorldMatrix(true, false);
  const g = new BufferGeometry();
  const src = mesh.geometry;
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new BufferAttribute(arr, a.itemSize));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  g.applyMatrix4(mesh.matrixWorld);
  g.translate(...shift);
  return g;
}

/** Smooth normals on welded positions: the hull swells as one skin, with no gaps at hard edges. */
function hullGeometry(g: BufferGeometry) {
  return weld(g, 1e-3);
}

function both(group: Group, geom: BufferGeometry, mat: Material, hull: Material | null, { instanced = null }: { instanced?: Matrix4[] | null } = {}): Mesh | null {
  const mk = (g: BufferGeometry, m: Material) => {
    if (instanced) {
      const im = new InstancedMesh(g, m, instanced.length);
      instanced.forEach((M, i) => im.setMatrixAt(i, M));
      im.frustumCulled = false;
      return im;
    }
    const me = new Mesh(g, m);
    me.frustumCulled = false;
    return me;
  };
  group.add(mk(geom, mat));
  if (!hull) return null;
  const h = mk(hullGeometry(geom), hull);
  group.add(h);
  return h;
}

/** The sacred camphor: a gnarled, twisting trunk and a wide umbrella of canopy blots. */
function camphor(h: number, r: number, canopy = true) {
  reseed(17);
  const tone = (g: BufferGeometry, t: number) => {
    g.setAttribute('aTone', new Float32BufferAttribute(new Array(g.attributes.position.count).fill(t), 1));
    return g;
  };
  const parts: BufferGeometry[] = [];
  const trunk = new CatmullRomCurve3(
    ([[0, 0, 0], [0.4, 1.2, 0.2], [-0.2, 2.6, 0.5], [0.3, 3.8, -0.1], [0.1, 4.6, 0.2]] as const).map((p) => new Vector3(...p)),
  );
  const tg = new TubeGeometry(trunk, 28, 0.55, 10, false);
  const p = tg.attributes.position;
  for (let i = 0; i < p.count; i++) {        // taper and twist the bark
    const y = p.getY(i);
    const f = 1.25 - 0.55 * (y / 4.6);
    const c = trunk.getPoint(Math.min(1, Math.max(0, y / 4.6)));
    p.setXYZ(i, c.x + (p.getX(i) - c.x) * f, y, c.z + (p.getZ(i) - c.z) * f);
  }
  tg.computeVertexNormals();
  parts.push(tone(tg, 0.62));
  for (let k = 0; k < 4; k++) {              // limbs reaching out into the canopy
    const a = (k / 4) * Math.PI * 2 + 0.4;
    const L = 1.6 + rnd() * 1.0;
    const c = new CatmullRomCurve3([new Vector3(0.1, 3.8, 0), new Vector3(Math.cos(a) * L * 0.5, 4.6 + rnd(), Math.sin(a) * L * 0.5),
      new Vector3(Math.cos(a) * L, 5.4 + rnd() * 0.8, Math.sin(a) * L)]);
    parts.push(tone(new TubeGeometry(c, 10, 0.2 - k * 0.015, 6, false), 0.6));
  }
  for (let k = 0; k < (canopy ? 11 : 0); k++) {   // the canopy: overlapping wash blots
    const a = rnd() * Math.PI * 2;
    const d = rnd() * r * 0.75;
    const b = new IcosahedronGeometry(1, 2);
    const q = b.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const v = new Vector3().fromBufferAttribute(q, i);
      v.multiplyScalar(0.8 + 0.4 * rnd());
      q.setXYZ(i, v.x, v.y, v.z);
    }
    const s = (0.32 + rnd() * 0.18) * r;
    b.scale(s, s * 0.55, s).translate(Math.cos(a) * d, h * (0.62 + rnd() * 0.22), Math.sin(a) * d);
    parts.push(tone(b, 0.36 + rnd() * 0.1));
  }
  const g = mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => {
    for (const n of Object.keys(x.attributes)) if (!['position', 'normal', 'aTone'].includes(n)) x.deleteAttribute(n);
    return x;
  }));
  g.computeVertexNormals();
  return g;
}

export interface InkAssets {
  /** The export as it is (the ink world's own coordinates). */
  data: InkData;
  world: GLTF;
  torii: GLTF;
  noren: Texture;
  /** The tree atlas and the foreground bough's sheet (painted in a worker while the files load). */
  trees: TreeTextures;
}

export interface TreeTextures {
  atlas: Texture;
  bough: Texture;
}

/** The ink world's files (≈ 450 KB gzipped): `onProgress` gets the share in, 0..1. */
export async function loadInkAssets(onProgress?: (f: number) => void): Promise<InkAssets> {
  const ok = (r: Response) => (r.ok ? r : Promise.reject(new Error(`${r.url}: ${r.status}`)));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Progress by bytes (sizes.ts): the glbs report theirs as they stream, the small files when they are in.
  const loaded: Partial<Record<InkFile, number>> = {};
  const got = (f: InkFile, bytes: number) => {
    loaded[f] = Math.max(loaded[f] ?? 0, bytes);
    onProgress?.(loadShare(loaded));
  };
  const whole = <T,>(f: InkFile) => (x: T) => {
    got(f, INK_SIZES[f]);
    return x;
  };
  const trees = loadTreeAtlas();
  const glb = (f: InkFile) => loader.loadAsync(`${INK_BASE}/${f}`, (e) => got(f, e.loaded)).then(whole(f));
  const [data, world, torii, noren] = await Promise.all([
    fetch(`${INK_BASE}/data.json`).then(ok).then((r) => r.json() as Promise<InkData>).then(whole<InkData>('data.json')),
    glb('world.pk.glb'),
    glb('torii.pk.glb'),
    new TextureLoader().loadAsync(`${INK_BASE}/noren.webp`).then(whole('noren.webp')),
  ]);
  noren.flipY = false;
  noren.colorSpace = NoColorSpace;
  noren.anisotropy = 4;
  return { data, world, torii, noren, trees: await trees };
}

/**
 * The tree atlas, painted in a worker (trees.worker.ts) so its brushwork never blocks the page; on the main
 * thread only where no worker can paint (no OffscreenCanvas). Asked for as the load starts: it is ready
 * by the time the world's files are in.
 */
export function loadTreeAtlas(seed = 51): Promise<TreeTextures> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return Promise.resolve(treeAtlas(seed));
  return new Promise<TreeTextures>((done) => {
    const worker = new Worker(new URL('./trees.worker.ts', import.meta.url), { type: 'module' });
    const fallback = () => {
      worker.terminate();
      done(treeAtlas(seed));
    };
    worker.onerror = fallback;
    worker.onmessageerror = fallback;
    worker.onmessage = (e: MessageEvent<{ atlas: ArrayBuffer; bough: ArrayBuffer }>) => {
      worker.terminate();
      const sheet = (buf: ArrayBuffer, { w, h }: { w: number; h: number }) => {
        const t = new DataTexture(new Uint8Array(buf), w, h, RGBAFormat);
        // as the canvas texture it replaces: the canvas's top row first, flipped on upload; mipmapped, linear
        t.flipY = true;
        t.colorSpace = NoColorSpace;
        t.magFilter = LinearFilter;
        t.minFilter = LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = 4;
        t.needsUpdate = true;
        return t;
      };
      done({ atlas: sheet(e.data.atlas, TREE_ATLAS), bough: sheet(e.data.bough, BOUGH) });
    };
    worker.postMessage({ seed });
  });
}

/** The ink world, built: everything in one group, in the plaza's coordinates. */
export interface InkWorld {
  group: Group;
  /** The export in the plaza's coordinates (the journey's path is built from it). */
  data: InkData;
  /** Sets what the journey's atmosphere asks (path.ts): the cloud layers, the sky. The shared uniforms are the scene's. */
  setAtmosphere(a: Atmosphere): void;
  /** The plaza's cloud layer, gathered around where the descent starts (built once that point is known). */
  addPlazaClouds(start: V3): void;
  /** The lite tier: the far tunnel's brush silhouettes go (half the torii's triangles). */
  setLite(on: boolean): void;
  /**
   * The cursor in ink on the plaza (spec §8h): the stall at (x, z), facing rotY, sways its noren and lights its
   * lantern, `amount` 0..1 (null: none).
   */
  light(at: { x: number; z: number; rotY: number } | null, wake: { glow: number; draw: number; swing: number }): void;
  /** Under the pond's water (0 above .. 1 under, Task 5b): the ink-wash underwater view and its bubbles. */
  under(amount: number): void;
  /**
   * The pond dive's frame (Task 5f): the ripple from the struck point, how near the fall has come (the surface's
   * reflection), the waterline's sweep, the bubbles' burst and its forward clock, the rise's drops and their clock,
   * the shafts, the settle.
   */
  dive(d: {
    ripple: number;
    at: readonly [number, number];
    near: number;
    cross: number;
    burst: number;
    burstT: number;
    drops: number;
    dropsT: number;
    shafts: number;
    settled: number;
  }): void;
  /** The koi as the school has them now (school.ts): where each is, its heading, its beat, its kind and length. */
  koi(fish: readonly { x: number; z: number; h: number; phase: number; kind: number; len: number }[]): void;
  /** For checks (E2E): hides the climb's clouds or the torii (to find what each covers on screen). */
  show(what: { clouds?: boolean; gates?: boolean }): void;
  dispose(): void;
}

/** Hands the main thread back between the build's steps (a long build would hold up input and the scroll). */
const idle = (): Promise<void> => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? s.yield() : new Promise((done) => setTimeout(done, 0));
};

/**
 * Builds the ink world from its files, in steps (each short: the main thread is handed back between them,
 * review 4d I1), so the page stays responsive while the world goes together.
 */
export async function buildInkWorld({ data: raw, world, torii, noren, trees: { atlas, bough } }: InkAssets): Promise<InkWorld> {
  const data = toPlaza(raw);
  const O = raw.plazaCentre;
  const shift: V3 = [-O[0], -O[1], -O[2]];
  const g = new Group();
  g.name = 'ink';
  const bg = new Mesh(new PlaneGeometry(2, 2), backgroundMaterial());
  bg.renderOrder = -10;
  bg.frustumCulled = false;
  g.add(bg);
  // the Blender meshes
  const byName: Record<string, Mesh> = {};
  world.scene.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (m.isMesh) byName[(m.parent?.name || m.name).replace(/\.?\d{3}$/, '')] = m; // GLTFLoader drops the dot: stairs.001 -> stairs001
  });
  const hull = hullMaterial({ px: 2.4, lift: true }); // the stalls' contour: it lifts with a woken stall (Task 5e)
  const hullThin = hullMaterial({ px: 1.4, dark: 0.8 });
  const terrain = flat(byName.terrain, shift);
  {
    // the hill remesh is flat at the plaza: sink it under the pond
    const C = data.pond.c;
    const tp = terrain.attributes.position;
    for (let i = 0; i < tp.count; i++) if (Math.hypot(tp.getX(i) - C[0], tp.getZ(i) - C[2]) < 7.5) tp.setY(i, tp.getY(i) - 2.0);
  }
  both(g, terrain, inkMaterial({ tone: 0.02, shade: 0.3, hole: true, ground: true }), null);
  await idle();
  both(g, flat(byName.stairs, shift), inkMaterial({ tone: 0.0, shade: 0.15, stone: true }), hullThin); // stones: line and a light wash (Task 5d)
  await idle();
  both(g, flat(byName.plaza, shift), inkMaterial({ tone: 0.0, shade: 0.24, ground: true }), hullThin); // the square is mostly paper
  await idle();
  both(g, flat(byName.stalls, shift), inkMaterial({ tone: 0.22, shade: 0.5, lift: true }), hull);
  await idle();
  const norenGeo = flat(byName.noren, shift);
  both(g, norenGeo, inkMaterial({ map: noren, side: DoubleSide, sway: true, lift: true }), null);
  /** The top of the noren hanging near a point on the paving (its rail: the cloth sways from there). */
  const norenTop = (x: number, z: number) => {
    const p = norenGeo.attributes.position;
    let top = -Infinity;
    for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i) - x, p.getZ(i) - z) < 3) top = Math.max(top, p.getY(i));
    return top;
  };
  const tops = new Map<string, number>();
  const glowGeo = flat(byName.glow, shift);
  both(g, glowGeo, inkMaterial({ glow: [1.0, 0.66, 0.3], lift: true }), null);
  // The lit stall's lanterns (spec §8h): a warm halo on each, one draw call, so the hover reads on a phone too.
  const halo = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 1) as unknown as InstancedBufferGeometry);
  const haloAt = new InstancedBufferAttribute(new Float32Array(6), 3);
  halo.setAttribute('iPos', haloAt);
  halo.instanceCount = 0;
  const haloMesh = new Mesh(halo, new ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; uniform float uLit; varying vec2 vUv;
      void main(){
        vec3 toCam = cameraPosition - iPos;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = normalize(cross(toCam, right));
        vec3 w = iPos + (right * position.x + up * position.y) * (1.6 + 1.2 * uLit);
        vUv = uv;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLit; varying vec2 vUv;
      void main(){
        float d = length(vUv - 0.5) * 2.0;
        float a = exp(-d * d * 5.0) * uLit * 0.65;
        if (a < 0.01) discard;
        // a warm wash of lantern light on the paper (on washi an additive glow would only whiten it)
        gl_FragColor = vec4(1.0, 0.6, 0.22, a);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false, // light, not a thing: never cut by the eaves in front of it
  }));
  haloMesh.frustumCulled = false;
  haloMesh.renderOrder = 7;
  g.add(haloMesh);
  // the woken stall's brush mark (Task 5e): a vermilion ensō drawn in round it on the ground, one draw call
  const enso = new Mesh(new PlaneGeometry(1, 1), ensoMaterial());
  enso.frustumCulled = false;
  enso.renderOrder = 3;
  enso.visible = false;
  g.add(enso);
  /** The lanterns at a stall (x, z, facing): its glow papers' centres, one each side of its front. */
  const lanternsAt = (x: number, z: number, rotY: number): number[] => {
    const p = glowGeo.attributes.position;
    const rx = Math.cos(rotY), rz = -Math.sin(rotY);
    const side = [[0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i) - x, vz = p.getZ(i) - z;
      if (Math.hypot(vx, vz) > 3.4) continue;
      const k = vx * rx + vz * rz < 0 ? 0 : 1;
      side[k][0] += p.getX(i);
      side[k][1] += p.getY(i);
      side[k][2] += p.getZ(i);
      side[k][3]++;
    }
    return side.filter((s) => s[3] > 0).flatMap((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]]);
  };
  const lanterns = new Map<string, number[]>();
  await idle();
  // the torii: the big gate and the first ~70 m of the tunnel, instanced
  const prims: Record<string, Mesh> = {};
  torii.scene.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (m.isMesh) prims[`${toriiKind(m)}_${(m.material as Material).name.includes('black') ? 'black' : 'red'}`] = m;
  });
  const mats: Record<'gate' | 'tunnel', Matrix4[]> = { gate: [], tunnel: [] };
  for (const t of data.torii) mats[t.gate ? 'gate' : 'tunnel'].push(toriiMatrix(t));
  // the tunnel gate's own geometry (its parts together): the climb's clouds keep clear of every gate (clouds.ts)
  const tunnelGeoms: BufferGeometry[] = [];
  // the big gate and the tunnel's: the same vermilion, each told where its beams start (the brush follows the members)
  const red = { tunnel: inkMaterial({ accent: VERMILION, shade: 0.6, beamY: 1.98 }), gate: inkMaterial({ accent: VERMILION, shade: 0.6, beamY: 3.15 }) };
  const black = inkMaterial({ tone: BLACK_LACQUER, shade: 0.2 });
  const tunnelHulls: Mesh[] = [];
  // the torii's own contour: a little bolder than the stalls' (the brush that drew the vermilion)
  const toriiHull = hullMaterial({ px: 3.1 });
  /** Every torii mesh (bodies and hulls): an E2E check hides them to find their silhouettes. */
  const gates: Mesh[] = [];
  for (const kind of ['gate', 'tunnel'] as const) {
    for (const part of ['red', 'black'] as const) {
      const m = prims[`${kind}_${part}`];
      if (!m) continue;
      // instance transforms are world transforms of the Blender object: the mesh's own local geometry
      const geo = flat(m);
      if (kind === 'tunnel') tunnelGeoms.push(geo);
      const before = g.children.length;
      const h = both(g, geo, part === 'red' ? red[kind] : black, toriiHull, { instanced: mats[kind] });
      gates.push(...(g.children.slice(before) as Mesh[]));
      if (h && kind === 'tunnel') tunnelHulls.push(h);
      await idle();
    }
  }
  // trees: the scene's own placements, painted as brush sprites (dabs and a dry trunk)
  // the grove (Task 5e, grove.ts): the export's trees, balanced on both sides of the plaza's view and kept out of
  // what must stay in view, each toned by depth (near wet black, a mid row, a far pale wash)
  const groundAt = heightField(terrain.attributes.position as BufferAttribute);
  const views = [groveView('desktop'), groveView('mobile')];
  // each exported tree keeps the brush variant the approved painting and climb drew it with (exportVariants)
  const variants = exportVariants(data.trees.length);
  const exported = (data.trees as TreeRow[]).map(([x, y, z, h, r, kind], i): TreeRow => [x, y, z, h, r, kind, variants[i]]);
  const grove = balanceGrove(exported, GROVE_KEEP, views, groundAt);
  // (review 5e, I2 and M5: the tone by depth is the plaza's only, one for each view, the phone's from the phone's;
  // the climb's trees keep their 5d tone)
  // (a row: x, y, z, height, radius, kind, variant (-1: drawn at random), then its two tones near the plaza)
  const treeRows = grove.map(([x, y, z, h, r, kind, variant]): number[] => {
    const t: TreeRow = [x, y, z, h, r, kind];
    const row = [x, y, z, h * (kind ? 1.0 : 1.05), r * (kind ? 1.25 : 0.8), kind, variant ?? -1];
    return nearPlaza(t) ? [...row, groveTone(t, views[0]), groveTone(t, views[1])] : row;
  });
  // the ground's canopy shade under them (soft, filtered: no texels), and the noise its dapples break into
  const canopy = canopyShade(grove);
  shared.uCanopy.value = canopy.texture;
  shared.uShadeBox.value.copy(canopy.box);
  // the foreground pine bough at the foot (Task 5d): over the forecourt, coming in from the right, before the big gate
  const bigGate = data.torii.find((t) => t.gate);
  if (bigGate) treeRows.push([bigGate.p[0] + 2.5, bigGate.p[1] + 3.0, bigGate.p[2] + 6.2, 2.9, 2.9, 3, -1]);
  g.add(treeSprites(treeRows, atlas, bough));
  await idle();
  // the sacred camphor, prominent at the head of the plaza
  if (data.camphor) {
    const c = data.camphor;
    const geo = camphor(c.h * 1.05, c.r * 1.15, false).translate(c.p[0], c.p[1], c.p[2]);
    both(g, geo, inkMaterial({ vertexTone: true, shade: 0.55 }), hullMaterial({ px: 5.0, freq: 0.5 })); // a bold brush silhouette
    const rope = new Mesh(
      new TorusGeometry(0.95, 0.09, 6, 40).rotateX(Math.PI / 2).translate(c.p[0] + 0.25, c.p[1] + 1.35, c.p[2] + 0.1),
      inkMaterial({ tone: 0.05, shade: 0.35 }),
    );
    g.add(rope);
    reseed(23);
    const blots: number[][] = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + rnd() * 0.5;
      const d = (k === 0 ? 0 : 0.45 + rnd() * 0.35) * c.r * 1.1;
      blots.push([c.p[0] + Math.cos(a) * d, c.p[1] + c.h * (0.3 + rnd() * 0.1), c.p[2] + Math.sin(a) * d * 0.7 + 1.5, c.h * (0.42 + rnd() * 0.1), c.r * (0.85 + rnd() * 0.3), 2]);
    }
    g.add(treeSprites(blots, atlas, bough));
  }
  // the brush strokes
  const strokes = new Mesh(strokeGeometry(data.lines), strokeMaterial(brush(), { px: 4.2 }));
  strokes.frustumCulled = false;
  strokes.renderOrder = 5;
  g.add(strokes);
  await idle();
  // the pond and its koi
  const { bubbles, light: waterLit, koiState, koiLook } = buildPond(g, data.pond);
  /** What the bubbles are shown for: under the water (the bed's), or the crossing's burst and the rise's drops. */
  const bubbleAsk = { under: false, burst: false };
  let koiLooked = false;
  await idle();
  // the cloud sea the climb rises into: camera-facing ink-wash cards on and around the stairs
  const cloudTex = mistNoise();
  shared.uGroundNoise.value = cloudTex;
  const gateShape = measureGate(tunnelGeoms);
  const climbClouds = cloudCards(climbCloudCards(data, gateShape, gateBoxes(data, gateShape)), cloudTex, { near: [1.5, 5.0], drift: CLOUD_DRIFT });
  g.add(climbClouds);
  let plazaClouds: Mesh | null = null;
  // the veil: inside the bank, streaming mist over the whole view (it covers the hidden cut), one quad
  const veil = new Mesh(new PlaneGeometry(2, 2), veilMaterial(cloudTex));
  veil.frustumCulled = false;
  veil.renderOrder = 9;
  veil.visible = false;
  g.add(veil);
  const veilU = (veil.material as ShaderMaterial).uniforms;
  // ink drops on the ground: two at the foot of the path (the export's own origin), two on the plaza
  const sp = splat();
  const spMat = washMaterial(sp, { ink: 1.0, alpha: 0.85, paperTint: 1.0 });
  const drops: [number, number, number, number][] = [
    [-1.3 + shift[0], 0.03 + shift[1], 1.2 + shift[2], 0.9],
    [1.6 + shift[0], 0.03 + shift[1], -1.0 + shift[2], 0.5],
    [-4, 0.03, 9, 1.1],
    [6, 0.03, 6, 0.7],
  ];
  for (const [x, y, z, sz] of drops) {
    const d = new Mesh(new PlaneGeometry(sz, sz), spMat);
    d.position.set(x, y, z);
    d.rotation.set(-Math.PI / 2, 0, 0);
    d.renderOrder = 4;
    d.frustumCulled = false;
    g.add(d);
  }
  // the far mountains behind the torii (Task 5d): three ridges, one quad each, facing back down the climb
  const far = mountains(data);
  g.add(far);
  shared.uSun.value.set(...data.sun).normalize();
  const bgU = (bg.material as ShaderMaterial).uniforms;
  const debug = { clouds: true, gates: true };
  let lite = false;
  for (const h of tunnelHulls) h.userData.hull = true;
  return {
    group: g,
    data,
    setAtmosphere(a) {
      (climbClouds.material as ShaderMaterial).uniforms.uVis.value = debug.clouds ? a.climbClouds : 0;
      climbClouds.visible = debug.clouds && a.climbClouds > 0;
      if (plazaClouds) {
        const pu = (plazaClouds.material as ShaderMaterial).uniforms;
        // the plaza's clouds: all there at the cut, parting (sideways, thinning) as the camera sinks
        pu.uVis.value = debug.clouds ? Math.min(1, a.plazaClouds * 4) : 0;
        pu.uPart.value = 1 - a.plazaClouds;
        plazaClouds.visible = debug.clouds && a.plazaClouds > 0;
      }
      veilU.uVeil.value = a.veil;
      veilU.uFlow.value = a.flow;
      veil.visible = debug.clouds && a.veil > 0;
      bgU.uSky.value = a.sky;
      shared.uFar.value = a.far;
      far.visible = a.far > 0;
    },
    dive(d) {
      shared.uDiveRipple.value = d.ripple;
      shared.uDiveAt.value.set(d.at[0], d.at[1]);
      shared.uDiveNear.value = d.near;
      shared.uShafts.value = d.shafts;
      shared.uSettled.value = d.settled;
      const bu = (bubbles.material as ShaderMaterial).uniforms;
      bu.uCross.value = d.cross;
      bu.uBurst.value = d.burst;
      bu.uBurstT.value = d.burstT;
      bu.uDrops.value = d.drops;
      bu.uDropsT.value = d.dropsT;
      bubbleAsk.burst = d.burst > 0 || d.drops > 0;
      bubbles.visible = bubbleAsk.under || bubbleAsk.burst;
    },
    koi(fish) {
      // written in place (no arrays per frame); their kind and length only once (they never change)
      const st = koiState.array as Float32Array;
      const n = Math.min(fish.length, st.length / 4);
      for (let i = 0; i < n; i++) {
        const f = fish[i];
        st[i * 4] = f.x;
        st[i * 4 + 1] = f.z;
        st[i * 4 + 2] = f.h;
        st[i * 4 + 3] = f.phase;
      }
      koiState.needsUpdate = true;
      if (!koiLooked) {
        const lk = koiLook.array as Float32Array;
        for (let i = 0; i < n; i++) {
          lk[i * 2] = fish[i].kind;
          lk[i * 2 + 1] = fish[i].len;
        }
        koiLook.needsUpdate = true;
        koiLooked = true;
      }
    },
    under(amount) {
      shared.uUnder.value = amount;
      shared.uSurface.value = data.pond.c[1];
      bubbleAsk.under = amount > 0;
      bubbles.visible = bubbleAsk.under || bubbleAsk.burst;
      waterLit.visible = amount > 0;
    },
    light(at, wake) {
      const amount = at ? wake.glow : 0;
      shared.uLit.value = amount;
      shared.uLitDraw.value = at ? wake.draw : 0;
      shared.uLitSwing.value = at ? wake.swing : 0;
      enso.visible = amount > 0.005;
      if (!at) {
        halo.instanceCount = 0;
        return;
      }
      const key = `${at.x}:${at.z}`;
      if (!lanterns.has(key)) lanterns.set(key, lanternsAt(at.x, at.z, at.rotY));
      const ls = lanterns.get(key)!;
      (haloAt.array as Float32Array).set(ls.slice(0, 6));
      haloAt.needsUpdate = true;
      halo.instanceCount = amount > 0.01 ? ls.length / 3 : 0;
      if (!tops.has(key)) tops.set(key, norenTop(at.x, at.z));
      shared.uLitAt.value.set(at.x, 0, at.z);
      shared.uLitFwd.value.set(Math.sin(at.rotY), Math.cos(at.rotY));
      shared.uLitTop.value = tops.get(key)!;
    },
    show(what) {
      Object.assign(debug, what);
      for (const m of gates) m.visible = debug.gates && !(m.userData.hull && lite);
    },
    setLite(on) {
      lite = on;
      for (const h of tunnelHulls) h.visible = !on && debug.gates;
    },
    addPlazaClouds(start) {
      if (plazaClouds) return;
      plazaClouds = cloudCards(plazaClouds_(data, new Vector3(...start)), cloudTex, { near: [2.0, 9.0] });
      g.add(plazaClouds);
    },
    dispose() {
      g.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as Material).dispose();
      });
      for (const t of [atlas, bough, cloudTex, sp, noren, canopy.texture]) t.dispose();
    },
  };
}

/** The far mountains: three ridge quads behind the big gate, ~380, 620 and 950 m up the climb's line. */
function mountains(data: InkData) {
  const gate = data.torii.find((t) => t.gate)?.p ?? data.torii[0].p;
  const base = gate[1] - 22;
  shared.uFarBase.value.set(base, 0);
  const pos: number[] = [];
  const layer: number[] = [];
  const idx: number[] = [];
  [380, 620, 950].forEach((d, k) => {
    const z = gate[2] - d;
    const hw = d * 1.1;
    const b = pos.length / 3;
    for (const [x, y] of [[-hw, base - 30], [hw, base - 30], [hw, base + 1300], [-hw, base + 1300]]) {
      pos.push(gate[0] + x, y, z);
      layer.push(k);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aLayer', new Float32BufferAttribute(layer, 1));
  // far to near: the nearer ridge is drawn over the farther
  geo.setIndex([...idx.slice(12), ...idx.slice(6, 12), ...idx.slice(0, 6)]);
  const m = new Mesh(geo, mountainMaterial());
  m.frustumCulled = false;
  m.renderOrder = -5;
  m.visible = false;
  return m;
}

/* ------------------------------------------------------------ the koi pond */
function buildPond(group: Group, pond: InkData['pond']) {
  const C = new Vector3(...pond.c);
  const n = pond.outline.length;
  const pos = [C.x, C.y, C.z];
  const rim = [1];
  pond.outline.forEach((p) => {
    pos.push(...p);
    rim.push(0);
  });
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n));
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('rim', new Float32BufferAttribute(rim, 1));
  geo.setIndex(idx);
  const water = new Mesh(geo, new ShaderMaterial({
    uniforms: { ...shared, uC: { value: C } },
    vertexShader: /* glsl */ `attribute float rim; varying float vRim; varying vec3 vW;
      void main(){ vRim = rim; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk, uC, uRevealC; uniform sampler2D uPaper; uniform float uPaperPx, uRevealR, uPondWake, uDiveRipple, uDiveNear; uniform vec2 uDiveAt;
      ${CLOUD_GLSL}
      ${UNDER_GLSL}
      varying float vRim; varying vec3 vW;
      float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        float deep = smoothstep(0.02, 0.5, vRim);
        float d = mix(0.4, 0.86, deep) + (vn(vW * 0.5 + uTime * 0.05) - 0.5) * 0.1;      // a deep ink wash
        // slow ripple rings: thin, dry strokes of lighter water
        float rr = length(vW.xz - uC.xz);
        float ring = smoothstep(0.92, 1.0, sin(rr * 3.2 - uTime * 0.7 + vn(vW * 0.8) * 3.0)) * 0.22 * deep;
        d = max(0.0, d - ring);
        // the dive (Task 5f): a ring of lighter water from where it was struck, and the surface alive as the camera
        // comes near: fine rings round that point, a pale reflection of the sky toward the far side, the trees' dark
        vec2 dq = vW.xz - (uC.xz + uDiveAt);
        float dr = length(dq);
        float R0 = uDiveRipple * 5.5;
        d = max(0.0, d - exp(-pow((dr - R0) * 4.0, 2.0)) * (1.0 - uDiveRipple) * 0.7 * step(0.001, uDiveRipple));
        // (the fine rings round the struck point: the dive's only, review 5f m6)
        if (uDiveRipple > 0.001)
          d = max(0.0, d - smoothstep(0.7, 1.0, sin(dr * 11.0 - uTime * 4.5 + vn(vW * 2.0) * 1.5)) * 0.26 * exp(-dr * 0.45));
        // the sky's pale reflection toward the far side and the trees' dark patches: a faint living surface at rest
        // (a third, decided: it costs one value noise per pond fragment, the pond a few % of the view), full as the
        // camera falls toward it
        vec3 V = normalize(cameraPosition - vW);
        float sky = pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
        float live = mix(0.35, 1.0, uDiveNear);
        d = mix(d, d * 0.72, sky * 0.6 * live) + 0.05 * live * smoothstep(0.55, 0.8, vn(vW * vec3(0.6, 0.0, 0.6) + 3.0)) * (1.0 - deep * 0.5);
        // woken (Task 5e): rings of lighter water spreading from its heart while the pond is hovered or focused
        if (uPondWake > 0.001)
          for (int k = 0; k < 2; k++) {
            float R = fract(uTime * 0.42 + float(k) * 0.5) * 4.4;
            d = max(0.0, d - exp(-pow((rr - R) * 3.2, 2.0)) * (1.0 - R / 4.4) * 0.62 * uPondWake);
          }
        if (uUnder > 0.0 && cameraPosition.y < vW.y) {
          // the surface from below: light coming through it in rippling bands; far off it sinks into the deep
          float b = underBands(vW, uTime);
          vec3 surf = mix(vec3(0.19, 0.28, 0.29), vec3(0.6, 0.71, 0.69), b * 0.8);
          gl_FragColor = vec4(mix(surf, waterDeep(gl_FragCoord.y / uBuf.y), smoothstep(0.6, 3.2, distance(vW, cameraPosition))), 1.0);
          return;
        }
        float r = smoothstep(uRevealR + 1.5, uRevealR - 1.5, distance(vW, uRevealC));
        gl_FragColor = vec4(clouded(mix(P, uInk, d * r), P), 1.0);
      }`,
    side: DoubleSide,                  // the fan winds downward in Y-up
  }));
  water.frustumCulled = false;
  group.add(water);
  // koi (Task 5f): one fish, instanced, nine in one draw call; where each swims, its heading and its body's beat come
  // from the school's simulation (school.ts, stepped by the scene) every frame. A smooth body and a forked tail
  // with curved edges, so it holds up close (the dive passes near them).
  const body = new SphereGeometry(0.5, 28, 14);
  const bp = body.attributes.position;
  const P: number[] = [];
  const part: number[] = [];
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const f = 0.32 + 0.68 * MathUtils.smoothstep(x + 0.5, 0, 0.55);
    P.push(x, bp.getY(i) * 0.16 * f, bp.getZ(i) * 0.22 * f);
    part.push(0);
  }
  const I = Array.from(body.index!.array as ArrayLike<number>);
  body.dispose();
  /** A fin as a fan of points round a root (its first), drawn both sides. */
  const fan = (vs: number[][]) => {
    const b = P.length / 3;
    for (const v of vs) {
      P.push(v[0], v[1], v[2]);
      part.push(1);
    }
    for (let i = 1; i < vs.length - 1; i++) I.push(b, b + i, b + i + 1, b, b + i + 1, b + i);
  };
  // the tail: a forked, curved fan
  const tail: number[][] = [[-0.46, 0, 0]];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16; // round the fork, one lobe to the other
    const z = (t - 0.5) * 0.52;
    const notch = 0.13 * Math.exp(-((t - 0.5) ** 2) / 0.012);
    tail.push([-0.84 + notch + 0.05 * Math.sin(t * Math.PI), 0.01 * (t - 0.5), z]);
  }
  fan(tail);
  // the pectoral fins: small rounded fans
  for (const s2 of [-1, 1]) {
    const fin: number[][] = [[0.15, -0.01, s2 * 0.06]];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      fin.push([0.15 - 0.12 * t, -0.03, s2 * (0.07 + 0.12 * Math.sin(t * Math.PI))]);
    }
    fan(fin);
  }
  const kg = new InstancedBufferGeometry();
  kg.setAttribute('position', new Float32BufferAttribute(P, 3));
  kg.setAttribute('part', new Float32BufferAttribute(part, 1));
  kg.setIndex(I);
  const N = 9;
  const koiState = new InstancedBufferAttribute(new Float32Array(N * 4), 4);
  koiState.setUsage(DynamicDrawUsage);
  const koiLook = new InstancedBufferAttribute(new Float32Array(N * 2), 2);
  kg.setAttribute('iState', koiState);
  kg.setAttribute('iLook', koiLook);
  kg.instanceCount = N;
  const koi = new Mesh(kg, new ShaderMaterial({
    uniforms: { ...shared, uC: { value: C } },
    vertexShader: /* glsl */ `
      attribute float part; attribute vec4 iState; attribute vec2 iLook;
      uniform float uTime, uUnder; uniform vec3 uC;
      varying vec3 vL; varying float vPart, vKind; varying vec3 vW;
      void main(){
        // iState: x, z (pond-relative), heading, the swim's phase; iLook: kind, length
        float L = iLook.y;
        vec3 f = vec3(cos(iState.z), 0.0, sin(iState.z)), s = normalize(cross(vec3(0.0, 1.0, 0.0), f));
        vec3 l = position;
        // the body's beat: a wave down it, stronger toward the tail, its rate the simulation's
        l.z += 0.08 * clamp(0.5 - l.x, 0.0, 1.3) * sin(l.x * 7.0 - iState.w);
        // just under the film of the water: seen from above through it, from below against its light
        vec3 w = uC + vec3(iState.x, mix(0.02, -0.32, uUnder), iState.y) + (f * l.x + s * l.z + vec3(0.0, l.y * 0.3, 0.0)) * L;
        vL = position; vPart = part; vKind = iLook.x; vW = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk, uRevealC; uniform sampler2D uPaper; uniform float uPaperPx, uRevealR;
      ${CLOUD_GLSL}
      ${UNDER_GLSL}
      varying vec3 vL; varying float vPart, vKind; varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        vec2 q = vec2(vL.x * 6.0, vL.z * 9.0) + vKind * 3.7;
        vec3 white = P * 0.98, orange = vec3(0.9, 0.36, 0.1), gold = vec3(0.93, 0.62, 0.18);
        vec3 col = mix(white, orange, smoothstep(0.48, 0.55, vn(q)));               // kohaku
        if (vKind > 0.5 && vKind < 1.5) col = mix(col, uInk, smoothstep(0.72, 0.76, vn(q * 2.3 + 5.0)));   // sanke
        if (vKind > 1.5) col = gold * (0.88 + 0.2 * vn(q * 3.0));                   // ogon
        if (vPart > 0.5) col = mix(col, white, 0.55);
        col = mix(col, vec3(0.2, 0.24, 0.22), 0.08);                                // a breath of water above them
        float r = smoothstep(uRevealR + 1.5, uRevealR - 1.5, distance(vW, uRevealC));
        vec3 c = clouded(mix(P, col, r), P);
        // from below, their colours stay (they are near and lit by the surface), only a little sunk
        gl_FragColor = vec4(mix(c, underwater(c, vW, distance(vW, cameraPosition), uTime), 0.55), 1.0);
      }`,
    side: DoubleSide,
  }));
  koi.frustumCulled = false;
  koi.renderOrder = 2;
  group.add(koi);
  // the bubbles (Task 5f), one draw call: a sparse few rising from the bed while under the water, and the crossing's
  // burst (uBurst 0..1, its clock uBurstT s) streaming up past the camera as it goes under. Ink, not rings: a soft,
  // uneven wash of pale ink, its light pooled at one edge, a glint, varied sizes, each rising with its own wobble.
  const ext = pond.outline.reduce((m, p) => Math.max(m, Math.hypot(p[0] - C.x, p[2] - C.z)), 0);
  const NB = 12, NBURST = 34, NDROP = 9;
  const bub = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 1) as unknown as InstancedBufferGeometry);
  const seeds = new Float32Array((NB + NBURST + NDROP) * 4);
  reseed(91);
  for (let i = 0; i < NB; i++) seeds.set([(rnd() - 0.5) * ext * 0.9, (rnd() - 0.5) * ext * 0.7, rnd(), 0.02 + rnd() * 0.05], i * 4);
  // the burst's: -1 in the last slot marks them; their place in front of the camera (x across, z ahead)
  for (let i = NB; i < NB + NBURST; i++) seeds.set([(rnd() - 0.5) * 2.4, 0.5 + rnd() * 2.6, rnd(), -(0.012 + rnd() * rnd() * 0.07)], i * 4);
  // the rise's drops (review 5f, m8): 10 + size in the last slot marks them
  for (let i = NB + NBURST; i < NB + NBURST + NDROP; i++) seeds.set([(rnd() - 0.5) * 1.1, rnd(), rnd(), 10 + 0.005 + rnd() * rnd() * 0.009], i * 4);
  bub.setAttribute('iSeed', new InstancedBufferAttribute(seeds, 4));
  bub.instanceCount = NB + NBURST + NDROP;
  const bubbles = new Mesh(bub, new ShaderMaterial({
    uniforms: { ...shared, uC: { value: C }, uCross: { value: 0 }, uBurst: { value: 0 }, uBurstT: { value: 0 }, uDrops: { value: 0 }, uDropsT: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 iSeed; uniform float uTime, uBurst, uBurstT, uDrops, uDropsT; uniform vec3 uC;
      varying vec2 vUv; varying float vA, vK, vKind;
      void main(){
        vKind = iSeed.w >= 10.0 ? 2.0 : iSeed.w < 0.0 ? 1.0 : 0.0;
        float size = vKind > 1.5 ? iSeed.w - 10.0 : abs(iSeed.w);
        // the view's own axes: the burst streams up the view (the camera looks down at the water as it goes in)
        vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        vec3 rgt = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 cup = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 c;
        float stretch = 1.0;
        if (vKind > 1.5) {
          // a drop thrown up as the camera breaks the surface on the way back, then falling: low in the view
          float T = uDropsT * (1.1 + 0.4 * iSeed.z) - iSeed.y * 0.1;
          float y = -0.4 + (1.5 + 0.8 * iSeed.z) * T - 3.6 * T * T;
          c = cameraPosition + fwd * (0.9 + iSeed.y * 0.3) + rgt * iSeed.x * 0.8 + cup * y;
          // a quick arc low in the view, gone as they fall back (never left floating over the plaza)
          vA = uDrops * step(0.0, T) * (1.0 - smoothstep(0.3, 0.45, T));
          stretch = 1.5;
        } else if (vKind > 0.5) {
          // in front of the camera, streaming up the view past it: fast first, slower as they rise
          float rise = uBurstT * (1.6 + 1.4 * iSeed.z) - 1.4 + iSeed.z * 1.2;
          c = cameraPosition + fwd * iSeed.y + rgt * (iSeed.x + 0.08 * sin(uBurstT * 9.0 + iSeed.z * 20.0)) + cup * rise * (0.3 + 0.25 * iSeed.y);
          vA = uBurst * smoothstep(-1.6, -0.6, rise) * (1.0 - smoothstep(0.6, 1.4, rise));
        } else {
          float k = fract(uTime * (0.06 + 0.05 * iSeed.z) + iSeed.z);
          c = uC + vec3(iSeed.x + 0.07 * sin(uTime * 1.7 + iSeed.z * 9.0), -1.7 + 1.55 * k, iSeed.y + 0.05 * cos(uTime * 1.3 + iSeed.z * 5.0));
          vA = smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.85, 1.0, k));
        }
        vec3 toCam = cameraPosition - c;
        vec3 right = normalize(cross(cup, toCam));
        vec3 up = normalize(cross(toCam, right));
        vec3 w = c + (right * position.x + up * position.y * stretch * (1.0 + 0.12 * sin(uTime * 7.0 + iSeed.z * 30.0))) * size * 2.0;
        vUv = uv; vK = iSeed.z;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uUnder, uCross, uSettled; uniform vec2 uBuf; varying vec2 vUv; varying float vA, vK, vKind;
      void main(){
        vec2 q = vUv - 0.5;
        float ang = atan(q.y, q.x);
        float r = length(q) * 2.0 * (1.0 + 0.06 * sin(ang * 3.0 + vK * 12.0));
        if (vKind > 1.5) {
          // a drop of the pond's ink in the air: dark, a pale glint
          float body = smoothstep(1.0, 0.7, r);
          float glint = smoothstep(0.2, 0.0, length(vUv - vec2(0.4, 0.66)));
          float a = body * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vec3(0.1, 0.12, 0.13), vec3(0.75, 0.8, 0.8), glint * 0.7), a * 0.9);
          return;
        }
        // a wash of pale ink, not a ring: a soft, uneven body, its light pooled toward the upper left edge as wet paint
        // pools at a drop's rim, feathered out, and a small glint
        float wash = smoothstep(1.0, 0.62, r) * (0.12 + 0.24 * r * smoothstep(-0.5, 0.9, dot(q / max(length(q), 1e-4), vec2(-0.6, 0.8))));
        float glint = smoothstep(0.22, 0.0, length(vUv - vec2(0.38, 0.64))) * 0.26;
        // the bed's bubbles under the water only; the crossing's burst below the waterline as it sweeps (review 5f,
        // I2: they were gated by the underwater view, which comes only at the crossing's end)
        float line = mix(-0.12, 1.12, uCross);
        float gate = vKind > 0.5 ? 1.0 - smoothstep(line - 0.03, line, gl_FragCoord.y / uBuf.y) : uUnder;
        // the crossing's burst reads over the bright water of the sweep: fuller, paler, a darker rim on its shadow side;
        // settled, it is the water's pale ink like the rest (the panel's text reads over it)
        float burst = vKind > 0.5 ? 1.0 - uSettled : 0.0;
        float shade = smoothstep(0.62, 0.95, r) * smoothstep(0.3, -0.7, dot(q / max(length(q), 1e-4), vec2(-0.6, 0.8))) * smoothstep(1.02, 0.95, r);
        float a = (wash * (1.0 + 0.8 * burst) + glint + shade * 0.35 * burst) * vA * gate;
        if (a < 0.01) discard;
        vec3 col = mix(vec3(0.6, 0.69, 0.68), vec3(0.9, 0.94, 0.92), burst);   // pale ink in the water's own tint
        gl_FragColor = vec4(mix(col, vec3(0.2, 0.26, 0.28), shade * burst), a);
      }`,
    transparent: true,
    depthWrite: false,
    // over the water's settled view, never cut by the bed or the banks it hides
    depthTest: false,
  }));
  bubbles.frustumCulled = false;
  // after the crossing's waterline (999): the burst streams up over its water
  bubbles.renderOrder = 1000;
  bubbles.visible = false;
  group.add(bubbles);
  const light = waterLight();
  group.add(light);
  return { water, koi, bubbles, light, koiState, koiLook };
}

/**
 * The light in the water (Task 5f, the settled view under the pond): over the whole view while under it, one draw call,
 * all low in contrast (the panel's text reads over it at 7:1). The surface seen from below at the top, shimmering;
 * soft slanting shafts from it, drifting slowly (uShafts: 0 in the lite tier); motes drifting up; and now and then a
 * koi's silhouette crossing far off. Over what sinks into the water's own colour (waterDeep), under the bubbles.
 */
function waterLight() {
  const m = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { uUnder: shared.uUnder, uShafts: shared.uShafts, uTime: shared.uTime, uBuf: shared.uBuf, uSettled: shared.uSettled },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uUnder, uShafts, uTime, uSettled; uniform vec2 uBuf;
        varying vec2 vUv;
        ${UNDER_WATER_GLSL}
        float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        // a koi far off, its silhouette (in units of its half length, nose at +x): a body widest behind the head,
        // a forked tail, swaying as it swims; soft (far off in the water)
        float koi(vec2 q, float t){
          q.y -= 0.09 * sin(q.x * 2.6 - t * 4.5) * smoothstep(0.7, -1.2, q.x);
          // the body: widest a third back from the nose, round at the nose, slim to the tail's root
          float u = (q.x - 0.15) / 0.95;
          float w = 0.24 * sqrt(max(0.0, 1.0 - u * u)) * smoothstep(-1.15, -0.45, q.x) + 0.05 * smoothstep(-1.0, -0.7, q.x) * step(q.x, 0.6);
          float body = smoothstep(w + 0.06, w - 0.02, abs(q.y)) * step(0.0, w - 0.005);
          float b = -0.95 - q.x;
          float tail = smoothstep(0.06, -0.02, abs(abs(q.y) - b * 0.75) - (0.04 + b * 0.35)) * smoothstep(-0.02, 0.06, b) * smoothstep(0.48, 0.36, b);
          return max(body, tail * 0.9);
        }
        void main(){
          float asp = uBuf.x / uBuf.y;
          vec2 p = vec2(vUv.x * asp, vUv.y);
          float t = uTime;
          // the surface from below: bright rippling bands at the top of the view, compressed by distance
          float top = smoothstep(0.74, 1.0, vUv.y);
          float zz = 1.0 / (1.06 - vUv.y);
          float x = (vUv.x - 0.5) * asp * zz * 1.4;
          float a1 = 0.5 + 0.5 * sin(x * 5.0 + sin(zz * 1.9 + t * 0.6) * 1.6 + t * 0.7);
          float a2 = 0.5 + 0.5 * sin(zz * 4.2 - t * 0.8 + sin(x * 1.7 + t * 0.35) * 1.4);
          float light = top * (0.14 + 0.32 * pow(a1 * a2, 1.6));
          // shafts from it: soft, slanting, drifting slowly, fading as they go down
          float sx = p.x + (1.0 - vUv.y) * 0.38 + t * 0.012;
          float beams = pow(0.5 + 0.5 * sin(sx * 6.5 + sin(t * 0.13) * 0.9), 7.0) * 0.6 + pow(0.5 + 0.5 * sin(sx * 15.0 - t * 0.09 + 1.7), 12.0) * 0.4;
          light += beams * smoothstep(0.05, 0.95, vUv.y) * (0.75 + 0.25 * sin(t * 0.31 + sx * 2.0)) * 0.27 * uShafts;
          // motes: a few specks drifting up, each its own size and shimmer
          vec2 g = p * 14.0 + vec2(0.0, -t * 0.12);
          vec2 cell = floor(g), fr = fract(g) - 0.5;
          float r = h1(cell);
          vec2 at = vec2(h1(cell + 3.1), h1(cell + 7.7)) - 0.5;
          at.x += 0.12 * sin(t * 0.7 + r * 30.0);
          float mote = step(0.72, r) * smoothstep(0.07, 0.0, length(fr - at * 0.7)) * (0.5 + 0.5 * sin(t * 1.3 + r * 40.0));
          light += mote * 0.13;
          // now and then a koi crossing far off, behind everything near
          float dark = 0.0;
          for (int k = 0; k < 3; k++) {
            float fk = float(k);
            float P = 17.0 + fk * 6.0;
            float ph = fract(t / P + fk * 0.41);
            float s = ph / 0.55;
            if (s < 1.0) {
              float dir = mod(fk, 2.0) < 0.5 ? 1.0 : -1.0;
              float L = 0.032 + 0.012 * fk;
              vec2 c = vec2(mix(-0.2, asp + 0.2, dir > 0.0 ? s : 1.0 - s), 0.26 + 0.14 * fk + 0.025 * sin(t * 0.4 + fk * 2.0));
              vec2 q = (p - c) / L;
              q.x *= dir;
              dark = max(dark, koi(q, t + fk * 3.0) * (0.16 + 0.04 * fk) * smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.92, s));
            }
          }
          light *= uUnder;
          dark *= uUnder;
          // settled, the water itself fills the view behind its light (what the camera sees of the bed and the
          // banks at that point is only clutter): the deep gradient, lighter toward the surface
          vec3 base = waterDeep(vUv.y);
          float body = uSettled * 0.94;
          vec3 c = mix(base, vec3(0.72, 0.8, 0.78), light);
          c = mix(c, vec3(0.015, 0.045, 0.05), dark);
          float a = 1.0 - (1.0 - body) * (1.0 - light) * (1.0 - dark);
          if (a < 0.003) discard;
          // what shows of the scene is lit and darkened as the base is
          gl_FragColor = vec4(body > 0.0 ? c : (vec3(0.72, 0.8, 0.78) * light + vec3(0.015, 0.045, 0.05) * dark) / max(light + dark, 1e-4), a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 2.5;
  m.visible = false;
  return m;
}

/**
 * Brush-painted trees: one camera-facing (about the vertical) quad per tree, its painting from
 * the atlas (kind 0 cedar, 1 broadleaf, 2 a broadleaf blot for the camphor, 3 the foreground bough), one draw call.
 */
function treeSprites(rows: number[][], atlas: Texture, bough: Texture) {
  const n = rows.length;
  const plane = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geo = new InstancedBufferGeometry().copy(plane as unknown as InstancedBufferGeometry);
  plane.dispose();
  const P = new Float32Array(n * 3);
  const S = new Float32Array(n * 2);
  const V = new Float32Array(n * 2);
  reseed(77);
  const T = new Float32Array(n * 2);
  rows.forEach(([x, y, z, h, r, kind, variant = -1, tone, phoneTone], i) => {
    P.set([x, y, z], i * 3);
    S.set([r * 2.0, h], i * 2);
    // its tone: given by depth (the grove), else a little varied; the camphor and the bough full ink
    // (-1: the climb's trees as approved in Task 5d, toned on the GPU by a hash of their place)
    T.set(kind >= 2 ? [1, 1] : [tone ?? -1, phoneTone ?? tone ?? -1], i * 2);
    // its brush variant: kept from the export (grove.ts exportVariants), else drawn here (the camphor's blots, added trees)
    const col = variant >= 0 ? variant : Math.floor(rnd() * 4);
    // 2 = the camphor (row 1, full ink), 3 = the foreground bough (row 2, two cells wide, full ink)
    V.set([kind === 3 ? 0 : col, kind === 0 ? 0 : kind === 2 ? 2 : kind === 3 ? 3 : 1], i * 2);
  });
  geo.setAttribute('iPos', new InstancedBufferAttribute(P, 3));
  geo.setAttribute('iSize', new InstancedBufferAttribute(S, 2));
  geo.setAttribute('iCell', new InstancedBufferAttribute(V, 2));
  geo.setAttribute('iTone', new InstancedBufferAttribute(T, 2));
  geo.instanceCount = n;
  const m = new Mesh(geo, new ShaderMaterial({
    uniforms: { ...shared, uAtlas: { value: atlas }, uBough: { value: bough } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec2 iSize, iCell, iTone; uniform float uPhone;
      varying vec2 vUv; varying vec3 vW; varying float vDist; varying float vTone; varying float vCanopy; varying float vBough;
      void main(){
        vCanopy = iCell.y > 1.5 && iCell.y < 2.5 ? uv.y : 1.0;
        vec3 toCam = cameraPosition - iPos;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
        vec3 w = iPos + right * position.x * iSize.x + vec3(0.0, position.y * iSize.y, 0.0);
        // the atlas's rows (brushwork.ts): cedars, broadleaves (and the camphor's blots); the bough has its own sheet
        vBough = iCell.y > 2.5 ? 1.0 : 0.0;
        vUv = vBough > 0.5 ? uv : vec2((uv.x + iCell.x) / 4.0, 1.0 - ((1.0 - uv.y) + min(iCell.y, 1.0)) / 2.0);
        vW = w; vDist = distance(w, cameraPosition);
        float tone = mix(iTone.x, iTone.y, uPhone);
        vTone = tone >= 0.0 ? tone : 0.72 + 0.2 * fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uBough, uPaper; uniform vec3 uInk, uRevealC; uniform float uPaperPx, uRevealR, uUnder;
      uniform vec2 uMist; uniform vec3 uFogUp;
      ${CLOUD_GLSL}
      varying vec2 vUv; varying vec3 vW; varying float vDist; varying float vTone; varying float vCanopy; varying float vBough;
      float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        float a = vBough > 0.5 ? texture2D(uBough, vUv).a : texture2D(uAtlas, vUv).a;
        a = smoothstep(0.03, 0.9, a) * smoothstep(0.42, 0.55, vCanopy);   // the camphor's blots: canopy only, its own trunk is 3D
        float m = smoothstep(uMist.x, uMist.y, vDist);
        m = max(m, uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, vDist));
        float x = m * 3.0 + (vn(vW * 0.07) - 0.5) * 0.9;
        m = clamp((floor(x) + smoothstep(0.3, 0.7, fract(x))) / 3.0, 0.0, 1.0);
        float r = smoothstep(uRevealR + 1.5, uRevealR - 1.5, distance(vW, uRevealC) + (vn(vW * 0.18) - 0.5) * 9.0);
        float d = a * vTone * (1.0 - m) * r * (1.0 - cloudAmt()) * (1.0 - uUnder);
        if (d < 0.01) discard;
        // ink is layered, never covered: the wash MULTIPLIES what is already on the paper
        gl_FragColor = vec4(mix(vec3(1.0), uInk / vec3(0.95, 0.915, 0.835), d), 1.0);
      }`,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: ZeroFactor,
    blendDst: SrcColorFactor,
  }));
  m.renderOrder = 1;
  m.frustumCulled = false;
  return m;
}

/**
 * Clouds that live in the world: camera-facing bands of mist (materials.ts `cloudMaterial`), each
 * [x, y, z, width, height, soft], one draw call.
 */
function cloudCards(cards: number[][], noise: Texture, { near = [1.5, 8.0], drift = 0 }: { near?: [number, number]; drift?: number } = {}) {
  reseed(61);
  const n = cards.length;
  const plane = new PlaneGeometry(1, 1);
  const geo = new InstancedBufferGeometry().copy(plane as unknown as InstancedBufferGeometry);
  plane.dispose();
  const P = new Float32Array(n * 3);
  const S = new Float32Array(n * 2);
  const K = new Float32Array(n);
  const F = new Float32Array(n);
  cards.forEach(([x, y, z, w, h, soft = 0], i) => {
    P.set([x, y, z], i * 3);
    S.set([w, h], i * 2);
    K[i] = rnd();
    F[i] = soft;
  });
  geo.setAttribute('iPos', new InstancedBufferAttribute(P, 3));
  geo.setAttribute('iSize', new InstancedBufferAttribute(S, 2));
  geo.setAttribute('iK', new InstancedBufferAttribute(K, 1));
  geo.setAttribute('iSoft', new InstancedBufferAttribute(F, 1));
  geo.instanceCount = n;
  const m = new Mesh(geo, cloudMaterial(noise, { near, drift }));
  m.frustumCulled = false;
  m.renderOrder = 6;
  return m;
}

/**
 * The cloud layers over the plaza that the descent sinks through (Task 5d): four layers of a few large, soft,
 * clearly separate forms, clean paper between them, centred on the line of sight down to the plaza, all of them
 * above where the descent lands (so above the camphor's canopy: a cloud behind its sprites would paint over them).
 * They part as it sinks (cloudMaterial `uPart`), the plaza clear by about 60 % of the scroll.
 */
function plazaClouds_(data: InkData, start: Vector3) {
  reseed(81);
  const out: number[][] = [];
  const heights = [start.y - 2, start.y - 7, start.y - 12, start.y - 17];
  heights.forEach((y, li) => {
    for (let i = 0; i < 11; i++) {
      // spread on a loose ring so the forms stay apart, a few nearer the middle
      const a = (i / 11) * Math.PI * 2 + li * 0.9 + rnd() * 0.5;
      const d = (i % 3 === 0 ? 0.25 : 0.55 + rnd() * 0.45) * (26 + li * 4);
      const w = 9 + rnd() * 10;
      const f = 0.3 + li * 0.12;
      const cx = start.x + (data.plazaCentre[0] - start.x) * f, cz = start.z + (data.plazaCentre[2] - start.z) * f;
      out.push([cx + Math.cos(a) * d, y + (rnd() - 0.5) * 1.5, cz + Math.sin(a) * d * 0.7, w, w * (0.2 + rnd() * 0.08)]);
    }
  });
  for (let i = 0; i < 40; i++) {                // a knot of small bands around the descent's start (the hidden cut)
    const w = 1.4 + rnd() * 3;
    out.push([start.x + (rnd() - 0.5) * 16, start.y - 2 + (rnd() - 0.5) * 6, start.z + (rnd() - 0.5) * 16, w, w * 0.24]);
  }
  return out;
}

/**
 * The grove's shade on the ground (Task 5e): a soft top-down map over the plaza's surroundings (0.55 m a texel),
 * each tree a blot as wide as its crown, cast a little away from the sun, blurred twice: filtered and smooth, so the
 * ground shows soft washes under the trees and clean paper in the open, never a texel.
 */
function canopyShade(trees: readonly TreeRow[], size = 256, half = 70) {
  const box = new Vector4(-half, -half, 2 * half, 2 * half);
  const px = (2 * half) / size;
  let a = new Float32Array(size * size);
  const sun = shared.uSun.value;
  for (const [x, , z, h, r, kind] of trees) {
    const R = (r * (kind ? 1.5 : 1.1) + 0.8) / px;
    const cx = (x - sun.x * h * 0.25 + half) / px, cz = (z - sun.z * h * 0.25 + half) / px;
    const k = Math.min(1, h / 9) * (kind ? 0.95 : 0.7);
    for (let j = Math.max(0, Math.floor(cz - R * 1.6)); j < Math.min(size, Math.ceil(cz + R * 1.6)); j++)
      for (let i = Math.max(0, Math.floor(cx - R * 1.6)); i < Math.min(size, Math.ceil(cx + R * 1.6)); i++) {
        const d2 = ((i - cx) ** 2 + (j - cz) ** 2) / (R * R);
        a[j * size + i] += k * Math.exp(-d2 * 1.6);
      }
  }
  // two box blurs (three texels each way): soft edges, no texel ever visible
  for (let pass = 0; pass < 2; pass++)
    for (const horizontal of [true, false]) {
      const b = new Float32Array(size * size);
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          let s = 0, n = 0;
          for (let o = -3; o <= 3; o++) {
            const ii = horizontal ? i + o : i, jj = horizontal ? j : j + o;
            if (ii < 0 || jj < 0 || ii >= size || jj >= size) continue;
            s += a[jj * size + ii];
            n++;
          }
          b[j * size + i] = s / n;
        }
      a = b;
    }
  const data = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) data[i] = Math.round(255 * Math.min(1, a[i] * 0.9));
  const t = new DataTexture(data, size, size, RedFormat);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return { texture: t, box };
}

/**
 * The woken stall's brush mark (Task 5e): a vermilion ensō on the ground round the stall, drawn in (uLitDraw 0..1,
 * stroke-dash style: from where the brush lands, round, the tail drier and thinner), fading with uLit.
 */
function ensoMaterial() {
  return new ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      uniform vec3 uLitAt; uniform vec2 uLitFwd;
      varying vec2 vP; varying vec3 vW;
      void main(){
        // a 7.6 m square on the paving round the stall, turned with it
        vec2 f = uLitFwd, r = vec2(f.y, -f.x);
        vec2 q = position.xy * 7.6;
        vec3 w = vec3(uLitAt.x + r.x * q.x + f.x * q.y, 0.24, uLitAt.z + r.y * q.x + f.y * q.y);   // just over the stall's plinth
        vP = q; vW = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLit, uLitDraw, uTime; uniform sampler2D uPaper, uGroundNoise; uniform float uPaperPx;
      varying vec2 vP; varying vec3 vW;
      void main(){
        float R = 3.15;
        float r = length(vP * vec2(1.0, 1.12));
        // the angle from where the brush lands (front left), round the stall clockwise, 0..1
        float a = fract((atan(vP.x, vP.y) + 2.4) / 6.28318);
        float drawn = uLitDraw * 0.93;
        if (a > drawn) discard;
        float n = texture2D(uGroundNoise, vW.xz * 0.6).r;
        // thick where the brush lands, thinning and drier toward the tail, a slow swell along it
        float w = mix(0.32, 0.12, a / 0.93) * (0.85 + 0.3 * n) + 0.05 * sin(a * 19.0);
        float edge = abs(r - R + (n - 0.5) * 0.12);
        float body = 1.0 - smoothstep(w * 0.6, w, edge);
        float dry = smoothstep(0.35, 0.75, texture2D(uGroundNoise, vec2(a * 9.0, r * 2.2)).g);
        float alpha = body * (1.0 - 0.75 * dry * smoothstep(0.3, 0.93, a)) * uLit;
        // the wet head of the stroke as it is drawn
        alpha *= 0.8 + 0.2 * smoothstep(drawn - 0.05, drawn, a);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(vec3(0.72, 0.17, 0.08), alpha * 0.85);
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide, // laid flat by its vertex shader: its winding faces down
  });
}
