/*
 * The world in ink: the torii path and the plaza from the Blender scene (data/*.glb, data.json),
 * with stylised trees, the sacred camphor, the koi pond, mist and clouds built here.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { backgroundMaterial, CLOUD_GLSL, hullMaterial, inkMaterial, shared, strokeGeometry, strokeMaterial, washMaterial } from './ink.js';
import { brush, reseed, rnd, splat, treeAtlas, wash } from './textures.js';

const VERMILION = [0.83, 0.25, 0.13];
const BLACK_LACQUER = 0.78;

/** A world-space float copy of a (possibly quantised) glTF mesh geometry. */
function flat(mesh) {
  mesh.updateWorldMatrix(true, false);
  const g = new THREE.BufferGeometry();
  const src = mesh.geometry;
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  g.applyMatrix4(mesh.matrixWorld);
  return g;
}

/** Smooth normals on welded positions: the hull swells as one skin, with no gaps at hard edges. */
function hullGeometry(g) {
  const h = new THREE.BufferGeometry();
  h.setAttribute('position', g.attributes.position);
  if (g.index) h.setIndex(g.index);
  const m = mergeVertices(h, 1e-3);
  m.computeVertexNormals();
  return m;
}

function both(group, geom, mat, hull, { instanced = null } = {}) {
  const mk = (g, m) => {
    if (instanced) {
      const im = new THREE.InstancedMesh(g, m, instanced.length);
      instanced.forEach((M, i) => im.setMatrixAt(i, M));
      im.frustumCulled = false;
      return im;
    }
    const me = new THREE.Mesh(g, m);
    me.frustumCulled = false;
    return me;
  };
  group.add(mk(geom, mat));
  if (hull) group.add(mk(hullGeometry(geom), hull));
}

/* ------------------------------------------------------------ stylised trees (unit size) */
function cedar() {
  reseed(5);
  const parts = [];
  const tone = (g, t) => {
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(t), 1));
    return g;
  };
  parts.push(tone(new THREE.CylinderGeometry(0.035, 0.05, 0.45, 6).translate(0, 0.22, 0), 0.75));
  for (let k = 0; k < 4; k++) {
    const r = 1.0 - k * 0.2, h = 0.34;
    const c = new THREE.ConeGeometry(r, h, 9, 2, true).translate(0, 0.32 + k * 0.17 + h / 2, 0);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const n = 0.82 + 0.36 * rnd();
      p.setXYZ(i, x * n, p.getY(i) + (rnd() - 0.5) * 0.03, z * n);
    }
    c.computeVertexNormals();
    parts.push(tone(c, 0.5 + k * 0.03));
  }
  const g = mergeGeometries(parts.map((x) => x.toNonIndexed()));
  g.computeVertexNormals();
  return g;
}

function broadleaf() {
  reseed(9);
  const parts = [];
  const tone = (g, t) => {
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(t), 1));
    return g;
  };
  parts.push(tone(new THREE.CylinderGeometry(0.03, 0.06, 0.6, 6).translate(0, 0.3, 0), 0.7));
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + rnd();
    const b = new THREE.IcosahedronGeometry(0.42 + rnd() * 0.18, 1);
    const p = b.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      v.multiplyScalar(0.85 + 0.3 * rnd());
      v.y *= 0.7;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    b.translate(Math.cos(a) * 0.45, 0.68 + rnd() * 0.18, Math.sin(a) * 0.45);
    parts.push(tone(b, 0.32 + rnd() * 0.08));
  }
  parts.push(tone(new THREE.IcosahedronGeometry(0.5, 1).scale(1, 0.75, 1).translate(0, 0.9, 0), 0.34));
  const g = mergeGeometries(parts.map((x) => x.toNonIndexed()));
  g.computeVertexNormals();
  return g;
}

/** The sacred camphor: a gnarled, twisting trunk and a wide umbrella of canopy blots. */
function camphor(h, r, canopy = true) {
  reseed(17);
  const tone = (g, t) => {
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(t), 1));
    return g;
  };
  const parts = [];
  const trunk = new THREE.CatmullRomCurve3([[0, 0, 0], [0.4, 1.2, 0.2], [-0.2, 2.6, 0.5], [0.3, 3.8, -0.1], [0.1, 4.6, 0.2]]
    .map((p) => new THREE.Vector3(...p)));
  const tg = new THREE.TubeGeometry(trunk, 28, 0.55, 10, false);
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
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0.1, 3.8, 0), new THREE.Vector3(Math.cos(a) * L * 0.5, 4.6 + rnd(), Math.sin(a) * L * 0.5),
      new THREE.Vector3(Math.cos(a) * L, 5.4 + rnd() * 0.8, Math.sin(a) * L)]);
    parts.push(tone(new THREE.TubeGeometry(c, 10, 0.2 - k * 0.015, 6, false), 0.6));
  }
  for (let k = 0; k < (canopy ? 11 : 0); k++) {   // the canopy: overlapping wash blots
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.75;
    const b = new THREE.IcosahedronGeometry(1, 2);
    const q = b.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(q, i);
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

export async function loadWorld(onProgress) {
  const data = await (await fetch('./data/data.json')).json();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let done = 0;
  const bump = () => onProgress?.(++done / 3);
  const [world, torii] = await Promise.all([loader.loadAsync('./data/world.pk.glb').then((g) => (bump(), g)),
    loader.loadAsync('./data/torii.pk.glb').then((g) => (bump(), g))]);
  const noren = await new THREE.TextureLoader().loadAsync('./data/noren.webp');
  bump();
  noren.flipY = false;
  noren.colorSpace = THREE.NoColorSpace;
  noren.anisotropy = 4;
  return { data, world, torii, noren };
}

export function buildWorld(scene, { data, world, torii, noren }) {
  const g = new THREE.Group();
  scene.add(g);
  const counts = {};
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), backgroundMaterial());
  bg.renderOrder = -10;
  bg.frustumCulled = false;
  scene.add(bg);
  // the Blender meshes
  const byName = {};
  world.scene.traverse((o) => {
    if (o.isMesh) byName[(o.parent?.name || o.name).replace(/\.?\d{3}$/, '')] = o;   // GLTFLoader drops the dot: stairs.001 -> stairs001
  });
  const hull = hullMaterial({ px: 2.4 });
  const hullThin = hullMaterial({ px: 1.4, dark: 0.8 });
  const terrain = flat(byName.terrain);
  {                                          // the hill remesh is flat at the plaza: sink it under the pond
    const C = data.pond.c, tp = terrain.attributes.position;
    for (let i = 0; i < tp.count; i++) if (Math.hypot(tp.getX(i) - C[0], tp.getZ(i) - C[2]) < 7.5) tp.setY(i, tp.getY(i) - 2.0);
  }
  both(g, terrain, inkMaterial({ tone: 0.02, shade: 0.3 }), null);
  both(g, flat(byName.stairs), inkMaterial({ tone: 0.12, shade: 0.5 }), hullThin);
  both(g, flat(byName.plaza), inkMaterial({ tone: 0.0, shade: 0.24 }), hullThin);   // the square is mostly paper
  both(g, flat(byName.stalls), inkMaterial({ tone: 0.22, shade: 0.5 }), hull);
  both(g, flat(byName.noren), inkMaterial({ map: noren, side: THREE.DoubleSide }), null);
  both(g, flat(byName.glow), inkMaterial({ glow: [1.0, 0.66, 0.3] }), null);
  // the torii: the big gate and the first ~70 m of the tunnel, instanced
  const prims = {};
  torii.scene.traverse((o) => {
    if (o.isMesh) prims[`${(o.parent?.name || '').startsWith('torii_gate') ? 'gate' : 'tunnel'}_${o.material.name.includes('black') ? 'black' : 'red'}`] = o;
  });
  const qC = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2).invert();   // exported rotation is C·R: undo the C
  const mats = { gate: [], tunnel: [] };
  for (const t of data.torii) {
    const q = new THREE.Quaternion(...t.q).multiply(qC);
    mats[t.gate ? 'gate' : 'tunnel'].push(new THREE.Matrix4().compose(new THREE.Vector3(...t.p), q, new THREE.Vector3(...t.s)));
  }
  const red = inkMaterial({ accent: VERMILION, shade: 0.6 });
  const black = inkMaterial({ tone: BLACK_LACQUER, shade: 0.2 });
  for (const kind of ['gate', 'tunnel']) {
    for (const part of ['red', 'black']) {
      const m = prims[`${kind}_${part}`];
      if (!m) continue;
      // instance transforms are world transforms of the Blender object: use the mesh's own local
      // geometry (its node transform is the glTF quantisation, not a placement)
      m.updateWorldMatrix(true, false);
      const geo = flat(m);
      both(g, geo, part === 'red' ? red : black, hull, { instanced: mats[kind] });
    }
  }
  // trees: the scene's own placements, painted as brush sprites (dabs and a dry trunk)
  const atlas = treeAtlas();
  const treeRows = data.trees.map(([x, y, z, h, r, kind]) => [x, y, z, h * (kind ? 1.0 : 1.05), r * (kind ? 1.25 : 0.8), kind]);
  g.add(treeSprites(treeRows, atlas));
  // the sacred camphor, prominent at the head of the plaza
  if (data.camphor) {
    const c = data.camphor;
    const geo = camphor(c.h * 1.05, c.r * 1.15, false).translate(c.p[0], c.p[1], c.p[2]);
    both(g, geo, inkMaterial({ vertexTone: true, shade: 0.55 }), hullMaterial({ px: 5.0, freq: 0.5 }));   // a bold brush silhouette
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.09, 6, 40).rotateX(Math.PI / 2).translate(c.p[0] + 0.25, c.p[1] + 1.35, c.p[2] + 0.1),
      inkMaterial({ tone: 0.05, shade: 0.35 }));
    g.add(rope);
    reseed(23);
    const blots = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + rnd() * 0.5, d = (k === 0 ? 0 : 0.45 + rnd() * 0.35) * c.r * 1.1;
      blots.push([c.p[0] + Math.cos(a) * d, c.p[1] + c.h * (0.3 + rnd() * 0.1), c.p[2] + Math.sin(a) * d * 0.7 + 1.5,
        c.h * (0.42 + rnd() * 0.1), c.r * (0.85 + rnd() * 0.3), 2]);
    }
    g.add(treeSprites(blots, atlas));
  }
  // the brush strokes
  const strokes = new THREE.Mesh(strokeGeometry(data.lines), strokeMaterial(brush(), { px: 4.2 }));
  strokes.frustumCulled = false;
  strokes.renderOrder = 5;
  g.add(strokes);
  // the pond and its koi
  const pond = buildPond(g, data.pond);
  // mist sheets between the depth bands and the cloud layers
  const mists = [];
  const addSheet = (w, h, pos, rotY, mat, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.rotation.set(rx, rotY, 0);
    m.renderOrder = 3;
    m.frustumCulled = false;
    g.add(m);
    return m;
  };
  // the cloud sea: camera-facing ink-wash blots in a slab above the hill (layered, not a flat disc)
  const cloudTex = wash(512, 41, 14);
  const climbClouds = cloudCards(pathClouds(data), cloudTex, { near: [0.6, 3.2] });
  g.add(climbClouds);
  const clouds = [climbClouds];
  const pc = data.plazaCentre;
  // ink drops on the ground
  const sp = splat();
  const spMat = washMaterial(sp, { ink: 1.0, alpha: 0.85, paperTint: 1.0 });
  for (const [x, y, z, s] of [[-1.3, 0.03, 1.2, 0.9], [1.6, 0.03, -1.0, 0.5], [pc[0] - 4, pc[1] + 0.03, pc[2] + 9, 1.1], [pc[0] + 6, pc[1] + 0.03, pc[2] + 6, 0.7]]) {
    const d = addSheet(s, s, [x, y, z], 0, spMat, -Math.PI / 2);
    d.renderOrder = 4;
  }
  shared.uSun.value.set(...data.sun).normalize();
  g.traverse((o) => {
    if (o.isMesh) counts.meshes = (counts.meshes || 0) + 1;
  });
  // the plaza's cloud layer needs the descent's start (main.js knows the camera): built on demand
  const addPlazaClouds = (start) => {
    const m = cloudCards(plazaClouds(data, start), cloudTex, { near: [2.0, 10.0] });
    g.add(m);
    clouds[1] = m;
  };
  return { group: g, pond, clouds, mists, background: bg, counts, addPlazaClouds };
}

/* ------------------------------------------------------------ the koi pond */
function buildPond(group, pond) {
  const C = new THREE.Vector3(...pond.c);
  const n = pond.outline.length;
  const pos = [C.x, C.y, C.z], rim = [1];
  pond.outline.forEach((p) => {
    pos.push(...p);
    rim.push(0);
  });
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
  geo.setIndex(idx);
  const uTime = shared.uTime;
  const water = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { ...shared, uC: { value: C } },
    vertexShader: /* glsl */ `attribute float rim; varying float vRim; varying vec3 vW;
      void main(){ vRim = rim; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk, uC, uRevealC; uniform sampler2D uPaper; uniform float uPaperPx, uRevealR;
      ${CLOUD_GLSL}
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
        float r = smoothstep(uRevealR + 1.5, uRevealR - 1.5, distance(vW, uRevealC));
        gl_FragColor = vec4(clouded(mix(P, uInk, d * r), P), 1.0);
      }`,
    side: THREE.DoubleSide,                  // the fan winds downward in Y-up
  }));
  water.frustumCulled = false;
  group.add(water);
  // koi: one fish, instanced, swimming in the vertex shader
  const body = new THREE.SphereGeometry(0.5, 12, 7);
  const bp = body.attributes.position;
  const P = [], part = [];
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), f = 0.32 + 0.68 * THREE.MathUtils.smoothstep(x + 0.5, 0, 0.55);
    P.push(x, bp.getY(i) * 0.16 * f, bp.getZ(i) * 0.22 * f);
    part.push(0);
  }
  const I = [...body.index.array];
  const tri = (vs) => {
    const b = P.length / 3;
    vs.forEach((v) => (P.push(...v), part.push(1)));
    for (let i = 1; i < vs.length - 1; i++) I.push(b, b + i, b + i + 1, b, b + i + 1, b + i);
  };
  tri([[-0.48, 0, 0], [-0.84, 0.01, 0.24], [-0.68, 0, 0], [-0.84, -0.01, -0.24]]);
  for (const s of [-1, 1]) tri([[0.16, -0.01, s * 0.06], [0.09, -0.03, s * 0.19], [0.04, -0.02, s * 0.09]]);
  const kg = new THREE.InstancedBufferGeometry();
  kg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  kg.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  kg.setIndex(I);
  reseed(13);
  const KINDS = [0, 1, 2, 0, 1, 0, 2, 0, 1];
  const N = KINDS.length;
  const ext = pond.outline.reduce((m, p) => Math.max(m, Math.hypot(p[0] - C.x, p[2] - C.z)), 0);
  const path = new Float32Array(N * 4), swim = new Float32Array(N * 4), kind = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const rx = ext * (0.18 + 0.22 * rnd()), rz = ext * (0.14 + 0.18 * rnd());
    path.set([(rnd() - 0.5) * ext * 0.5, (rnd() - 0.5) * ext * 0.35, rx, rz * (rnd() < 0.5 ? -1 : 1)], i * 4);
    swim.set([(0.4 + 0.3 * rnd()) / Math.max(rx, rz), rnd() * 6.283, 0.8 + 0.25 * rnd(), 0.0], i * 4);
    kind[i] = KINDS[i];
  }
  kg.setAttribute('iPath', new THREE.InstancedBufferAttribute(path, 4));
  kg.setAttribute('iSwim', new THREE.InstancedBufferAttribute(swim, 4));
  kg.setAttribute('iKind', new THREE.InstancedBufferAttribute(kind, 1));
  kg.instanceCount = N;
  const koi = new THREE.Mesh(kg, new THREE.ShaderMaterial({
    uniforms: { ...shared, uC: { value: C } },
    vertexShader: /* glsl */ `
      attribute float part; attribute vec4 iPath; attribute vec4 iSwim; attribute float iKind;
      uniform float uTime; uniform vec3 uC;
      varying vec3 vL; varying float vPart, vKind; varying vec3 vW;
      void main(){
        float L = iSwim.z, t = uTime * iSwim.x + iSwim.y;
        vec2 pp = iPath.xy + vec2(iPath.z * cos(t), iPath.w * sin(t));
        vec2 tg = normalize(vec2(-iPath.z * sin(t), iPath.w * cos(t)));
        vec3 f = vec3(tg.x, 0.0, tg.y), s = normalize(cross(vec3(0.0, 1.0, 0.0), f));
        vec3 l = position;
        l.z += 0.08 * clamp(0.5 - l.x, 0.0, 1.3) * sin(l.x * 7.0 - uTime * 5.0 + iSwim.y);
        vec3 w = uC + vec3(pp.x, 0.02, pp.y) + (f * l.x + s * l.z + vec3(0.0, l.y * 0.3, 0.0)) * L;
        vL = position; vPart = part; vKind = iKind; vW = w;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uInk, uRevealC; uniform sampler2D uPaper; uniform float uPaperPx, uRevealR;
      ${CLOUD_GLSL}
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
        gl_FragColor = vec4(clouded(mix(P, col, r), P), 1.0);
      }`,
    side: THREE.DoubleSide,
  }));
  koi.frustumCulled = false;
  koi.renderOrder = 2;
  group.add(koi);
  return { water, koi };
}

/**
 * Brush-painted trees: one camera-facing (about the vertical) quad per tree, its painting from
 * the atlas (kind 0 cedar, 1 broadleaf, 2 a broadleaf blot for the camphor), one draw call.
 */
function treeSprites(rows, atlas) {
  const n = rows.length;
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const P = new Float32Array(n * 3), S = new Float32Array(n * 2), V = new Float32Array(n * 2);
  reseed(77);
  rows.forEach(([x, y, z, h, r, kind], i) => {
    P.set([x, y, z], i * 3);
    S.set([r * 2.0, h], i * 2);
    V.set([Math.floor(rnd() * 4), kind === 0 ? 0 : kind === 2 ? 2 : 1], i * 2);   // 2 = the camphor (row 1, full ink)
  });
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 3));
  geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(S, 2));
  geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(V, 2));
  geo.instanceCount = n;
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { ...shared, uAtlas: { value: atlas } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec2 iSize, iCell;
      varying vec2 vUv; varying vec3 vW; varying float vDist; varying float vTone; varying float vCanopy;
      void main(){
        vCanopy = iCell.y > 1.5 ? uv.y : 1.0;
        vec3 toCam = cameraPosition - iPos;
        vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x));
        vec3 w = iPos + right * position.x * iSize.x + vec3(0.0, position.y * iSize.y, 0.0);
        vUv = (uv + iCell) / vec2(4.0, 2.0);
        vUv.y = 1.0 - ((1.0 - uv.y) + min(iCell.y, 1.0)) / 2.0;
        vUv.x = (uv.x + iCell.x) / 4.0;
        vW = w; vDist = distance(w, cameraPosition);
        vTone = iCell.y > 1.5 ? 1.0 : 0.72 + 0.2 * fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas, uPaper; uniform vec3 uInk, uRevealC; uniform float uPaperPx, uRevealR;
      uniform vec2 uMist; uniform vec3 uFogUp;
      ${CLOUD_GLSL}
      varying vec2 vUv; varying vec3 vW; varying float vDist; varying float vTone; varying float vCanopy;
      float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        float a = texture2D(uAtlas, vUv).a;
        a = smoothstep(0.03, 0.9, a) * smoothstep(0.42, 0.55, vCanopy);   // the camphor's blots: canopy only, its own trunk is 3D
        float m = smoothstep(uMist.x, uMist.y, vDist);
        m = max(m, uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, vDist));
        float x = m * 3.0 + (vn(vW * 0.07) - 0.5) * 0.9;
        m = clamp((floor(x) + smoothstep(0.3, 0.7, fract(x))) / 3.0, 0.0, 1.0);
        float r = smoothstep(uRevealR + 1.5, uRevealR - 1.5, distance(vW, uRevealC) + (vn(vW * 0.18) - 0.5) * 9.0);
        float d = a * vTone * (1.0 - m) * r * (1.0 - cloudAmt());
        if (d < 0.01) discard;
        // ink is layered, never covered: the wash MULTIPLIES what is already on the paper
        gl_FragColor = vec4(mix(vec3(1.0), uInk / vec3(0.95, 0.915, 0.835), d), 1.0);
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  }));
  m.renderOrder = 1;
  m.frustumCulled = false;
  return m;
}

/**
 * Clouds that live in the world: camera-facing ink-wash cards (paper-white masses with a dried
 * grey rim and shaded bellies), each [x, y, z, width, height]. Soft everywhere: the card's own
 * edge fades out, and it fades away as the camera comes within a few metres, so nothing clips
 * hard against the lens.
 */
export function cloudCards(cards, tex, { near = [1.5, 8.0], density = 0.95 } = {}) {
  reseed(61);
  const n = cards.length;
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  const P = new Float32Array(n * 3), S = new Float32Array(n * 2), K = new Float32Array(n);
  cards.forEach(([x, y, z, w, h], i) => {
    P.set([x, y, z], i * 3);
    S.set([w, h], i * 2);
    K[i] = rnd();
  });
  geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(P, 3));
  geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(S, 2));
  geo.setAttribute('iK', new THREE.InstancedBufferAttribute(K, 1));
  geo.instanceCount = n;
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { ...shared, uMap: { value: tex }, uVis: { value: 1 }, uNear: { value: new THREE.Vector2(...near) }, uDens: { value: density } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec2 iSize; attribute float iK;
      varying vec2 vUv; varying float vK, vDist;
      void main(){
        vec3 toCam = cameraPosition - iPos;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = normalize(cross(toCam, right));
        vec3 w = iPos + right * position.x * iSize.x + up * position.y * iSize.y;
        vUv = uv; vK = iK; vDist = distance(w, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap, uPaper; uniform vec3 uInk, uFogUp; uniform float uPaperPx, uVis, uDens; uniform vec2 uNear;
      varying vec2 vUv; varying float vK, vDist;
      void main(){
        float a = texture2D(uMap, vec2(vK > 0.5 ? 1.0 - vUv.x : vUv.x, vUv.y)).a;   // flipped, never wrapped (no seam)
        vec2 e = (vUv - 0.5) * 2.0;
        a *= smoothstep(1.0, 0.55, length(e * vec2(0.9, 1.0)));               // never a straight edge
        float rim = smoothstep(0.12, 0.3, a) * (1.0 - smoothstep(0.3, 0.6, a));     // the dried edge of the wash
        float lower = smoothstep(0.65, 0.2, vUv.y);                                   // shaded bellies
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        vec3 col = mix(P * 1.02, uInk, 0.04 + 0.34 * rim + 0.26 * lower * a);   // ink-wash masses: a grey body, darker rim and belly
        col = mix(col, P, uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, vDist) * 0.85);   // the sea swallows the far ones too
        float alpha = smoothstep(0.04, 0.45, a) * uDens * smoothstep(uNear.x, uNear.y, vDist) * uVis;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    depthWrite: false,
  }));
  m.frustumCulled = false;
  m.renderOrder = 6;
  return m;
}

/** The sea of clouds the upper stairs climb into: sparse at first, dense and high further up. */
function pathClouds(data) {
  reseed(71);
  const V = (a) => new THREE.Vector3(...a);
  const g = data.torii.filter((t) => !t.gate).map((t) => V(t.p)).sort((a, b) => b.z - a.z);
  const out = [];
  const START = 22;
  for (let i = START; i < g.length; i++) {
    const f = (i - START) / (g.length - 1 - START);          // 0 .. 1 up the path
    const n = f < 0.08 ? (rnd() < 0.5 ? 1 : 0) : Math.round(1 + f * 4);
    for (let k = 0; k < n; k++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const lat = f < 0.35 ? side * (2.5 + rnd() * 6) : (rnd() - 0.5) * 2 * (1 + 7 * rnd());   // first beside the path, then on it
      const w = 5 + f * 9 + rnd() * 5;
      const p = g[i];
      out.push([p.x + lat, p.y + 0.6 + rnd() * (1.0 + f * 2.5), p.z + (rnd() - 0.5) * 2, w, w * (0.45 + rnd() * 0.25)]);
    }
    // in the tunnel itself, low masses rolling over the steps, thickening with height
    if (f > 0.15 && rnd() < 0.35 + f) {
      const w = 2.5 + f * 4 + rnd() * 2;
      const p = g[i];
      out.push([p.x + (rnd() - 0.5) * 1.6, p.y + 0.5 + rnd() * 1.4, p.z, w, w * 0.5]);
    }
  }
  // beyond the last exported gate the path continues into solid cloud
  const a = g[g.length - 1], b = g[g.length - 12];
  const dir = a.clone().sub(b).normalize();
  for (let k = 0; k < 40; k++) {
    const t = 2 + rnd() * 40;
    const c = a.clone().addScaledVector(dir, t);
    const w = 12 + rnd() * 14;
    out.push([c.x + (rnd() - 0.5) * 24, c.y + rnd() * 10 - 1, c.z + (rnd() - 0.5) * 8, w, w * 0.55]);
  }
  return out;
}

/** The cloud layer over the plaza that the descent sinks through, densest where it starts. */
function plazaClouds(data, start) {
  reseed(81);
  const out = [];
  const pc = data.plazaCentre, top = data.top;
  for (let i = 0; i < 70; i++) {
    const w = 26 + rnd() * 30;
    out.push([pc[0] + (rnd() - 0.5) * 120, top + 16 + rnd() * 9, pc[2] + (rnd() - 0.5) * 110, w, w * (0.35 + rnd() * 0.2)]);
  }
  for (let i = 0; i < 26; i++) {                // a dense knot around the descent's start (the hidden cut)
    const w = 8 + rnd() * 10;
    out.push([start.x + (rnd() - 0.5) * 18, start.y - 3 + (rnd() - 0.5) * 8, start.z + (rnd() - 0.5) * 18, w, w * 0.6]);
  }
  return out;
}
