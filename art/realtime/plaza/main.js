/*
 * The plaza in real time (spec §8g), from the same Blender scene as the Cycles hand-off frame
 * (art/blender/plaza_rt.py writes ./build/).
 *
 * At rest, the hand-off camera sees the backdrop PLATE: a Cycles render of everything that is not a
 * stall, projected from that camera onto a depth proxy, so every pixel lands where Cycles put it.
 * The hub pans far (the whole plaza), which no single projection survives, so a 3D ENVIRONMENT sits
 * under it and takes over as soon as the camera moves (the plate fades out over the first metre):
 *   ground  - top-down Cycles renders of the paving and the forest floor on a height field;
 *   far     - eight Cycles views from above the plaza centre (360 degrees) on their depth proxies,
 *             everything within NEAR_R left out of them;
 *   trees   - every tree within NEAR_R, the camphor and the plaza ferns as impostor cards (8 Cycles
 *             views each, the nearest two blended by the camera's azimuth);
 *   props   - lanterns, benches, basin, crates... baked like the stalls.
 * The stalls are their own geometry with a Cycles COMBINED bake (atlas + lettering sheet, KTX2).
 * Everything is display-referred AgX output already, so the materials skip tone mapping while the
 * renderer keeps the app's settings (NeutralToneMapping, sRGB, DPR <= 1.5, no post-processing).
 *
 * URL: ?layout=desktop|mobile  &pan=<x m across>  &panz=<z m along; negative = toward the head>
 *      &at=left|right|head|back (the hub's pan bounds)  &fmt=ktx2|webp|avif  &plate=0 (env only)
 *      &still=1 (no flicker)  &hud=1  &glow=0
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildPond, pondGLSL } from './pond.js';

const q = new URLSearchParams(location.search);
const B = './build/';
const meta = await (await fetch(B + 'camera.json')).json();
const layout = q.get('layout') ?? (innerWidth / innerHeight < 1 ? 'mobile' : 'desktop');
const L = meta.layouts[layout];
const tier = layout === 'mobile' ? 'phone' : 'desktop';
const fmt = q.get('fmt') ?? 'ktx2';
const usePlate = q.get('plate') !== '0';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
// DPR 1.5 even on a 1x screen: the cheap way to soften the baked stalls' hard edges (budget: <= 1.5)
renderer.setPixelRatio(Math.min(Math.max(devicePixelRatio, 1.5), 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; // the app's renderer (FilmScene.tsx)
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const num = (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d); // tuning overrides from the URL
// the forest haze behind the trees: what a cut depth jump in the far views reveals
scene.background = new THREE.Color().setRGB(0.5, 0.54, 0.55, THREE.SRGBColorSpace);
const v3 = (a) => new THREE.Vector3(...a);
const right = v3(meta.env.right).normalize();
const fwd = v3(meta.env.fwd).normalize();
const NEAR_R = meta.env.near_r;

/* ---------------------------------------------------------------- the hub's pan bounds
 * As src/features/film/hub.ts hubPanBounds, for this plaza: across, the wings' fronts stand at
 * HALF_WIDTH (the arc's widest slots, 11 m out, fronts ~1.3 m inside); along, from 3 m behind the
 * arrival frame to 1 m past the head's kerb (the head kerb to the far end of the longer wing). */
const HEAD_KERB_B = 8.3; // the dark stall's front (build_torii DARK_B - 1.4)
const slotA = meta.slots.map((s) => Math.abs(v3(s.position).dot(right)));
const slotB = meta.slots.map((s) => v3(s.position).dot(fwd));
const HALF_WIDTH = Math.max(...slotA) - 1.3;
const DEPTH = HEAD_KERB_B - Math.max(-13, Math.min(...slotB) - 2.5);
const portrait = layout === 'mobile';
const across = portrait ? HALF_WIDTH + 0.8 : 0.6 * HALF_WIDTH;
// toward the head the camera ends up over the dark stall looking into the forest at ~25 m, where
// the far views' 360 projection (made from the plaza centre) shows its seams: that bound is
// tightened (TIGHTEN_HEAD, measured from the screenshots; see the report). Across, both layouts hold.
const TIGHTEN_HEAD = num('tz', 0.6);
const bounds = { x: [-across, across], z: [-(DEPTH + 1) * TIGHTEN_HEAD, 3] };
// the phone: the frame's side edge (at the aim point's distance) may pass the plaza's edge by
// EDGE_OUT at most. The phone camera aims left of the axis (at Le Tigre), so the bound is asymmetric.
const PLAZA_HALF = 14.0; // build_torii PW / 2
const EDGE_OUT = num('edge', 1.0);
if (portrait) {
  const a0 = v3(L.position).dot(right);
  const dir = v3(L.target).sub(v3(L.position)).normalize();
  const reach = -L.position[1] / dir.y; // where the view axis meets the paving (m)
  const halfW = reach * L.tan[0]; // the frame's half-width there
  const lim = PLAZA_HALF + EDGE_OUT - halfW;
  bounds.x = [Math.max(-across, -lim - a0), Math.min(across, lim - a0)];
}
const hubBounds = { x: [-across, across], z: [-(DEPTH + 1), 3] }; // hub.ts as is, for the report
const at = q.get('at');
const pan = {
  x: at === 'left' ? bounds.x[0] : at === 'right' ? bounds.x[1] : parseFloat(q.get('pan') ?? '0'),
  z: at === 'head' ? bounds.z[0] : at === 'back' ? bounds.z[1] : parseFloat(q.get('panz') ?? '0'),
};

/* ---------------------------------------------------------------- cameras */
const handoff = new THREE.PerspectiveCamera(50, 1, 0.5, 20000);
handoff.position.copy(v3(L.position));
handoff.up.copy(v3(L.up));
handoff.lookAt(v3(L.target));
handoff.updateMatrixWorld(true);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 20000);
function frame() {
  const aspect = innerWidth / innerHeight;
  const [tx, ty] = L.tan;
  const tanV = L.fit === 'HORIZONTAL' ? tx / aspect : ty;
  camera.fov = (2 * Math.atan(tanV) * 180) / Math.PI;
  camera.aspect = aspect;
  // the app's pan: x across (the plaza's right), z along (+z back toward the entrance)
  const off = right.clone().multiplyScalar(pan.x).addScaledVector(fwd, -pan.z);
  camera.position.copy(v3(L.position)).add(off);
  camera.up.copy(v3(L.up));
  camera.lookAt(v3(L.target).add(off));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}
frame();
const panDist = Math.hypot(pan.x, pan.z);
const plateAlpha = usePlate ? 1 - THREE.MathUtils.smoothstep(panDist, 0.1, 1.0) : 0;

/* ---------------------------------------------------------------- loading */
const ktx2 = new KTX2Loader().setTranscoderPath('../vendor/three/examples/jsm/libs/basis/').detectSupport(renderer);
const img = new THREE.TextureLoader();
const tex = (name, srgb = true) =>
  (name.endsWith('.ktx2') ? ktx2 : img).loadAsync(B + name).then((t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
const bin = (name) => fetch(B + name).then((r) => r.arrayBuffer());
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const photo = fmt === 'ktx2' ? 'avif' : fmt; // photographic layers stay AVIF/WebP; the baked maps go KTX2
const far = meta.far.views;
const hasRing = !!meta.bake?.ring; // the enclosure's shrub ring (its own bake)
const hasPond = !!meta.pond && !!meta.bake?.pond; // the koi pond at the centre (pond.js)
const [plateTex, plateDepth, groundPlaza, groundRing, ringBin, atlas, sheet, propsTex, stallsGlb, propsGlb, farTex, farBin, impTex, hedgeTex, hedgeGlb, pondTex, pondGlb, pondEnv] =
  await Promise.all([
    usePlate ? tex(`plate.${layout}.${photo}`) : null,
    usePlate ? bin(`depth.${layout}.bin`) : null,
    tex(`ground.plaza.${tier}.${photo}`),
    tex(`ground.ring.${tier}.${photo}`),
    bin('ground.ring.bin'),
    tex(`atlas.${tier}.${fmt}`),
    tex(`sheet.${tier}.${fmt}`),
    tex(`props.${tier}.${fmt}`),
    gltf.loadAsync(B + 'stalls.glb'),
    gltf.loadAsync(B + 'props.glb'),
    Promise.all(far.map((v) => tex(`far.${v.k}.${tier}.${photo}`))),
    Promise.all(far.map((v) => bin(`far.${v.k}${tier === 'phone' ? '.phone' : ''}.bin`))),
    Promise.all(meta.impostors.types.map((t, i) => tex(`imp.${i}.${tier}.${fmt === 'ktx2' ? 'ktx2' : 'webp'}`))),
    hasRing ? tex(`ring.${tier}.${fmt}`) : null,
    hasRing ? gltf.loadAsync(B + 'ring.glb') : null,
    hasPond ? tex(`pond.${tier}.${fmt}`) : null,
    hasPond ? gltf.loadAsync(B + 'pond.glb') : null,
    hasPond ? tex(`pondenv.${tier}.${photo}`) : null,
  ]);
const pond = hasPond ? buildPond({ meta, right, fwd, envTex: pondEnv, sun: new THREE.Vector3(...meta.impostors.sun) }) : null;

/* ---------------------------------------------------------------- shared: projected layers */
const decodeDepth = (u16) => {
  const lmin = Math.log(meta.depth.min);
  const lspan = Math.log(meta.depth.max) - lmin;
  return (k) => Math.exp(lmin + (u16[k] / 65535) * lspan);
};
/** A depth proxy for a perspective view (row 0 = top) and the view-projection that textures it. */
function projected(view, depthBuf, map, opts = {}) {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 20000);
  cam.position.copy(v3(view.position));
  cam.up.copy(v3(view.up));
  cam.lookAt(v3(view.target));
  cam.updateMatrixWorld(true);
  const [nx, ny] = view.grid;
  const [gx, gy] = view.grid_tan;
  const depth = decodeDepth(new Uint16Array(depthBuf));
  const pos = new Float32Array(nx * ny * 3);
  const d = new THREE.Vector3();
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      d.set(((2 * i) / (nx - 1) - 1) * gx, (1 - (2 * j) / (ny - 1)) * gy, -1).normalize().applyQuaternion(cam.quaternion);
      const r = depth(k);
      pos.set([cam.position.x + d.x * r, cam.position.y + d.y * r, cam.position.z + d.z * r], k * 3);
    }
  // opts.cut: drop the triangles that span a depth jump (ratio above it) instead of stretching the
  // picture across it; what was hidden behind shows the haze-coloured background (scene.background)
  const dist = new Float32Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) dist[k] = depth(k);
  const keep = (a, b, c) => !opts.cut || Math.max(dist[a], dist[b], dist[c]) / Math.min(dist[a], dist[b], dist[c]) < opts.cut;
  const tris = [];
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      if (keep(a, a + nx, a + 1)) tris.push(a, a + nx, a + 1);
      if (keep(a + 1, a + nx, a + nx + 1)) tris.push(a + 1, a + nx, a + nx + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(tris), 1));
  const [tx, ty] = opts.tan ?? view.tan;
  const n = 0.5;
  const P = new THREE.Matrix4().makePerspective(-n * tx, n * tx, n * ty, -n * ty, n, 20000);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uVP: { value: P.multiply(cam.matrixWorldInverse) }, uNear: { value: opts.near ?? 0 }, uAlpha: { value: 1 }, uFogOn: { value: opts.fog ? 1 : 0 }, ...FOG },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform mat4 uVP; uniform float uNear; uniform float uAlpha; uniform float uFogOn; varying vec3 vW;
      ${FOG_GLSL}
      void main() {
        if (length(vW.xz) < uNear) discard;      // inside NEAR_R the ground ring and the cards take over
        vec4 c = uVP * vec4(vW, 1.0);
        vec2 uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.x < -0.002 || uv.x > 1.002 || uv.y < -0.002 || uv.y > 1.002) discard;
        vec3 col = texture2D(uMap, clamp(uv, 0.0, 1.0)).rgb;
        if (uFogOn > 0.5) col = edgeFog(col, vW);
        gl_FragColor = vec4(col, uAlpha);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
    ...opts.material,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

/* ---------------------------------------------------------------- the edge fog
 * One haze for every environment layer (far views, ground, cards): it grows with the horizontal
 * distance past the plaza's walls (a rectangle, so its corners stay clear) and is thickest low down, where the hill falls
 * away, so the slope below the wall and the projected backdrop dissolve at the pan extremes. The
 * colour is the hand-off frame's haze (sampled from the Cycles still, top band: 100 109 103).
 * At the hand-off the plate covers all of it, so the hand-off frame does not change. */
const FOG = {
  uFogColor: { value: new THREE.Color().setRGB(num('fr', 0.4), num('fg', 0.43), num('fb', 0.41), THREE.SRGBColorSpace) },
  uFogR: { value: new THREE.Vector2(num('fr0', 0.5), num('fr1', 45)) }, // metres past the plaza's walls
  uFogMax: { value: num('fmax', 0.82) },
  uFogRight: { value: right },
  uFogFwd: { value: fwd },
  uFogHalf: { value: new THREE.Vector2(14.0, 13.0) }, // build_torii PW / 2, PD / 2
};
const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor; uniform vec2 uFogR; uniform float uFogMax; uniform vec3 uFogRight, uFogFwd; uniform vec2 uFogHalf;
  vec3 edgeFog(vec3 col, vec3 w) {
    vec2 ab = abs(vec2(dot(w, uFogRight), dot(w, uFogFwd))) - uFogHalf;
    float r = length(max(ab, 0.0));                         // distance past the walls (0 inside)
    float low = 1.0 - 0.45 * smoothstep(4.0, 30.0, w.y);   // thicker below the plaza, thinner up high
    return mix(col, uFogColor, uFogMax * smoothstep(uFogR.x, uFogR.y, r) * low);
  }`;

/* ---------------------------------------------------------------- env: far views */
far.forEach((v, i) => {
  farTex[i].generateMipmaps = true;
  // the phone loads the depth grid at half density (pack.sh keeps the outer samples on the edges)
  const grid = tier === 'phone' ? v.grid.map((n) => (n - 1) / 2 + 1) : v.grid;
  // two copies: in front, the depth jumps are cut (no smear across silhouettes); just behind it, an
  // uncut copy fills what the cut opens with the nearby picture instead of a flat colour
  scene.add(projected({ ...v, grid }, farBin[i], farTex[i], { near: NEAR_R - 0.5, cut: num('cut', 1.4), fog: true }));
  const back = projected({ ...v, grid }, farBin[i], farTex[i], { near: NEAR_R - 0.5, fog: true });
  back.position.copy(v3(v.position)).multiplyScalar(-0.04);
  back.scale.setScalar(1.04); // pushed 4% further out from the view's own centre
  scene.add(back);
});

/* ---------------------------------------------------------------- env: ground */
{
  const ring = meta.env.ground.ring;
  const n = ring.grid;
  const half = ring.half;
  const h16 = new Uint16Array(ringBin);
  const pos = new Float32Array(n * n * 3);
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = -half + (2 * half * i) / (n - 1);
      const b = -half + (2 * half * j) / (n - 1);
      const h = h16[j * n + i] / 1000 - 20;
      p.copy(right).multiplyScalar(a).addScaledVector(fwd, b).addScaledVector(up, h - 0.01);
      pos.set([p.x, p.y, p.z], (j * n + i) * 3);
    }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let c = 0;
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx.set([a, a + 1, a + n, a + 1, a + n + 1, a + n], c);
      c += 6;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  for (const t of [groundPlaza, groundRing]) t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uPlaza: { value: groundPlaza }, uRing: { value: groundRing }, uRight: { value: right }, uFwd: { value: fwd },
      uPlazaHalf: { value: meta.env.ground.plaza.extent / 2 }, uRingHalf: { value: meta.env.ground.ring.extent / 2 }, uNear: { value: NEAR_R },
      ...FOG,
      ...(pond ? pond.uniforms : {}),
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPlaza, uRing; uniform vec3 uRight, uFwd; uniform float uPlazaHalf, uRingHalf, uNear; varying vec3 vW;
      ${FOG_GLSL}
      ${pond ? pondGLSL(meta.pond) : ''}
      void main() {
        if (length(vW.xz) > uNear) discard;
        ${pond ? 'if (inPond(vW, 0.08)) discard; // the baked basin is there' : ''}
        vec2 ab = vec2(dot(vW, uRight), dot(vW, uFwd));
        vec2 pp = ab / (2.0 * uPlazaHalf) + 0.5;
        vec3 c = (all(greaterThan(pp, vec2(0.003))) && all(lessThan(pp, vec2(0.997))))
          ? texture2D(uPlaza, pp).rgb : texture2D(uRing, ab / (2.0 * uRingHalf) + 0.5).rgb;
        gl_FragColor = vec4(edgeFog(c, vW), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const ground = new THREE.Mesh(g, mat);
  ground.frustumCulled = false;
  scene.add(ground);
}

/* ---------------------------------------------------------------- env: impostor cards */
const HAZE = new THREE.Color().setRGB(num('hr', 0.5), num('hg', 0.54), num('hb', 0.55), THREE.SRGBColorSpace); // the back haze, as in the stills
const TREE_GAIN = num('tg', 0.62); // the impostors are lit in the open; under the forest canopy they are darker
const HAZE_MAX = num('hz', 0.4);
meta.impostors.types.forEach((t, ti) => {
  const map = impTex[ti];
  map.anisotropy = 4;
  const n = t.instances.length;
  const geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  const centre = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const vis = new Float32Array(n);
  t.instances.forEach(([x, y, z, s, v], i) => {
    centre.set([x, y, z], i * 3);
    size[i] = s;
    vis[i] = v;
  });
  geo.setAttribute('iCentre', new THREE.InstancedBufferAttribute(centre, 3));
  geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 1));
  geo.setAttribute('iVis', new THREE.InstancedBufferAttribute(vis, 1));
  geo.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map }, uHaze: { value: HAZE }, uFwd: { value: fwd }, uShade: { value: t.kind === 'camphor' ? 1 : 0.62 },
      uGain: { value: t.kind === 'camphor' ? 1 : TREE_GAIN }, uHazeMax: { value: HAZE_MAX },
      uTrunk: { value: t.kind === 'camphor' || /fern/.test(t.kind) ? 1 : num('trunk', 0.35) },
      // the camphor model carries its own earth mound, which sits inside the moss bed in the scene
      // but rendered alone it is a black disc: cut the card at the bed's kerb height
      uClipY: { value: t.kind === 'camphor' ? num('clip', 0.3) : -1e4 },
      uFlip: { value: map.isCompressedTexture ? 1 : 0 }, // KTX2 is never flipped on upload
      ...FOG,
    },
    vertexShader: /* glsl */ `
      attribute vec3 iCentre; attribute float iSize; attribute float iVis;
      varying vec2 vUv; varying float vK0; varying float vKf; varying float vVis; varying float vB; varying vec3 vW;
      uniform vec3 uFwd;
      void main() {
        // A cylindrical card: it turns about the vertical only, so it stands on the ground. The
        // views were rendered 30 degrees down, which foreshortens a tree's height by cos 30: the
        // card is stretched back by 1/cos 30 so the trunk base sits on the ground (the old
        // spherical card leaned back and floated the base about 7% of the tree's height up).
        vec3 toCam = cameraPosition - iCentre;
        vec3 camR = normalize(vec3(-toCam.z, 0.0, toCam.x));
        vec3 w = iCentre + (camR * position.x + vec3(0.0, 1.1547, 0.0) * position.y) * iSize;
        vW = w;
        vec3 d = cameraPosition - iCentre;              // azimuth in Blender's convention: from +Y, clockwise
        float az = atan(d.x, -d.z);
        float k = az / 0.78539816;
        vK0 = floor(k); vKf = k - vK0;
        vUv = uv; vVis = iVis; vB = dot(iCentre, uFwd);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uHaze; uniform float uShade; uniform float uFlip; uniform float uGain; uniform float uHazeMax; uniform float uTrunk; uniform float uClipY;
      varying vec2 vUv; varying float vK0; varying float vKf; varying float vVis; varying float vB; varying vec3 vW;
      ${FOG_GLSL}
      vec4 view(float k) { k = mod(k, 8.0); return texture2D(uMap, vec2((k + vUv.x) / 8.0, mix(vUv.y, 1.0 - vUv.y, uFlip))); }
      void main() {
        if (vW.y < uClipY) discard;
        vec4 c = mix(view(vK0), view(vK0 + 1.0), vKf);
        if (c.a < 0.45) discard;
        vec3 col = c.rgb * uGain * mix(uShade, 1.0, vVis); // shade the cards the canopy keeps out of the sun
        col *= mix(uTrunk, 1.0, smoothstep(0.05, 0.6, vUv.y)); // the forest floor's shade on the trunks (cards are lit in the open)
        // the bug: a haze keyed to the card's place along the axis (not to the camera's path) mixed
        // up to 40% of a pale grey into dark trunks at any distance: pale, floating trunks. Now the
        // cards share the environment's edge fog (by distance past the walls, thicker low down).
        col = edgeFog(col, vW);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    alphaToCoverage: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
});

/* ---------------------------------------------------------------- baked geometry: props + stalls */
for (const t of [atlas, sheet, propsTex]) {
  t.flipY = false; // glTF UVs (KTX2 textures are never flipped)
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
}
const propsMat = new THREE.MeshBasicMaterial({ map: propsTex, toneMapped: false });
propsGlb.scene.traverse((o) => o.isMesh && (o.material = propsMat));
scene.add(propsGlb.scene);
if (hasPond) {
  // the pond's basin, pebbles and lily pads: baked like the props, under the real-time water
  pondTex.flipY = false;
  pondTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const pondMat = new THREE.MeshBasicMaterial({ map: pondTex, toneMapped: false });
  pondGlb.scene.traverse((o) => o.isMesh && (o.material = pondMat));
  scene.add(pondGlb.scene);
}
if (hasRing) {
  // the fence's shrub ring: baked like the props, one merged mesh
  hedgeTex.flipY = false;
  hedgeTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const hedgeMat = new THREE.MeshBasicMaterial({ map: hedgeTex, toneMapped: false });
  // the bake has ~30 texels a metre on 330 shrubs: too few for the leaf cells, which read as smooth
  // lumps. A world-space leaf-cell term (as the Cycles shrub's voronoi, 22 cells/m) restores them.
  hedgeMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHW;
        float cellD(vec3 p) {                    // distance to the nearest jittered cell centre
          vec3 i = floor(p); float d = 8.0;
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
            vec3 c = i + vec3(x, y, z);
            vec3 o = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
            d = min(d, length(c + o - p));
          }
          return d;
        }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float leaf = cellD(vHW * ${num('leaf', 9).toFixed(1)});
        diffuseColor.rgb *= mix(1.25, 0.62, smoothstep(0.15, 0.85, leaf));`);
  };
  hedgeGlb.scene.traverse((o) => o.isMesh && (o.material = hedgeMat));
  scene.add(hedgeGlb.scene);
}

// the plate (on top while the camera is at rest; it fades out as the pan starts)
let plate = null;
if (usePlate) {
  plateTex.generateMipmaps = false;
  plateTex.minFilter = THREE.LinearFilter;
  plate = projected({ ...L, grid: L.grid, grid_tan: L.grid_tan }, plateDepth, plateTex, {
    tan: [L.tan[0] * L.over[0], L.tan[1] * L.over[1]],
    material: { transparent: true, depthTest: false, depthWrite: false },
  });
  plate.material.uniforms.uAlpha.value = plateAlpha;
  plate.renderOrder = 10;
  plate.visible = plateAlpha > 0.001;
  scene.add(plate);
}

const stallMat = new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false });
const norenMat = new THREE.MeshBasicMaterial({ map: sheet, toneMapped: false, side: THREE.DoubleSide });
const chochinMat = new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false });
stallsGlb.scene.traverse((o) => {
  if (!o.isMesh) return;
  const owner = o.parent?.name || o.name;
  o.material = /_(noren|sign)/.test(owner) ? norenMat : /^chochin/.test(owner) ? chochinMat : stallMat;
});
const front = new THREE.Scene(); // drawn second, over the plate, against the environment's depth
front.add(stallsGlb.scene);
if (pond) front.add(pond.group); // koi + water, over the plate and against the basin's depth

/* ---------------------------------------------------------------- the live glow (emissive term) */
const glowOn = q.get('glow') !== '0';
const halo = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,170,90,1)');
  r.addColorStop(0.35, 'rgba(255,130,50,0.35)');
  r.addColorStop(1, 'rgba(255,110,40,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const HALO = 0.22;
const halos = (meta.glows ?? []).map((p, i) => {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: HALO }),
  );
  s.position.copy(v3(p));
  s.scale.setScalar(1.1);
  s.userData.phase = i * 1.7;
  s.renderOrder = 30;
  return s;
});
if (glowOn) halos.forEach((s) => front.add(s));
const flicker = (t, ph) => 1 + 0.05 * Math.sin(t * 7.1 + ph) * Math.sin(t * 2.3 + ph * 0.5);

/* ---------------------------------------------------------------- render + stats */
const t0 = performance.now();
function render() {
  const t = q.get('still') === '1' ? 0 : (performance.now() - t0) / 1000;
  if (glowOn) {
    halos.forEach((s) => (s.material.opacity = HALO * flicker(t, s.userData.phase)));
    chochinMat.color.setScalar(flicker(t, 0.4));
  }
  if (pond) pond.uTime.value = t;
  renderer.info.reset(); // both passes count toward one frame
  renderer.autoClear = true;
  renderer.render(scene, camera);
  renderer.autoClear = false;
  renderer.render(front, camera);
}
renderer.info.autoReset = false;
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  frame();
  render();
});
render();
render();
if (q.get('still') !== '1') renderer.setAnimationLoop(render);

const gpuBytes = (t) => {
  if (!t) return 0;
  const { width, height } = t.image.width ? t.image : t.mipmaps?.[0] ?? t.image;
  const bpp = t.isCompressedTexture ? 1 : 4; // ASTC 4x4 / BC7 / ETC2-RGBA: 8 bits a texel
  return width * height * bpp * (t.isCompressedTexture || t.generateMipmaps !== false ? 4 / 3 : 1);
};
const textures = [plateTex, groundPlaza, groundRing, atlas, sheet, propsTex, hedgeTex, pondTex, pondEnv, ...farTex, ...impTex];
const res = performance.getEntriesByType('resource').filter((e) => e.name.includes('/plaza/build/'));
const stats = {
  layout,
  fmt,
  pan,
  bounds,
  hubBounds,
  plateAlpha: +plateAlpha.toFixed(2),
  dpr: renderer.getPixelRatio(),
  drawCalls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
  textureMB: +(textures.reduce((a, t) => a + gpuBytes(t), 0) / 2 ** 20).toFixed(1),
  textureMBByLayer: {
    baked: +([atlas, sheet, propsTex, hedgeTex, pondTex].reduce((a, t) => a + gpuBytes(t), 0) / 2 ** 20).toFixed(1),
    photo: +([plateTex, groundPlaza, groundRing, ...farTex].reduce((a, t) => a + gpuBytes(t), 0) / 2 ** 20).toFixed(1),
    impostors: +(impTex.reduce((a, t) => a + gpuBytes(t), 0) / 2 ** 20).toFixed(1),
  },
  downloadKB: Object.fromEntries(res.map((e) => [e.name.split('/').pop(), Math.round((e.encodedBodySize || e.transferSize) / 1024)])),
};
stats.totalKB = Object.values(stats.downloadKB).reduce((a, b) => a + b, 0);
window.__stats = stats;
if (q.get('hud') === '1') {
  const hud = document.getElementById('hud');
  hud.style.display = 'block';
  hud.textContent = JSON.stringify(stats, null, 1);
}
// handles for the screenshot script and for poking at it from the console
window.__scene = scene;
window.__front = front;
window.__camera = camera;
window.__renderer = renderer;
window.__render = render;
window.__ready = true;
