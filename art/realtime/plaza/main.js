/*
 * The two-layer plaza (spec §8g), real time, from the same Blender scene as the Cycles hand-off
 * frame (art/blender/plaza_rt.py writes ./build/).
 *
 * Layer 1, the backdrop plate: a Cycles render of everything that is not a stall, projected from
 * the hand-off camera onto a proxy mesh rebuilt from a depth grid (ray distances from that camera).
 * At the hand-off camera every pixel lands where Cycles put it; a pan moves the camera and the
 * proxy gives the plate its parallax (stretching only where depth jumps).
 *
 * Layer 2, the stalls: their own geometry (GLB) with a Cycles COMBINED bake in one atlas, saved
 * through the same AgX view as the stills. Both layers are display-referred already, so their
 * materials skip tone mapping (toneMapped: false) while the renderer keeps the app's settings
 * (NeutralToneMapping, sRGB output, DPR <= 1.5, no post-processing): a texel is the pixel Cycles
 * showed. The app's MeshBasic x lightMap (K·pi) pattern is not used here; see the report.
 *
 * URL: ?layout=desktop|mobile  &pan=<metres along the plaza's right axis>  &fmt=webp|avif|png
 *      &tier=desktop|phone (atlas size)  &hud=1  &layer=all|plate|stalls
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const q = new URLSearchParams(location.search);
const B = './build/';
const meta = await (await fetch(B + 'camera.json')).json();
const layout = q.get('layout') ?? (innerWidth / innerHeight < 1 ? 'mobile' : 'desktop');
const L = meta.layouts[layout];
const fmt = q.get('fmt') ?? 'webp';
const tier = q.get('tier') ?? (layout === 'mobile' ? 'phone' : 'desktop');
const pan = parseFloat(q.get('pan') ?? '0');
const layer = q.get('layer') ?? 'all';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; // the app's renderer (FilmScene.tsx)
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();

/* ---------------------------------------------------------------- cameras */
const v3 = (a) => new THREE.Vector3(...a);
const right = v3(meta.right).normalize();
// the hand-off camera, never panned: it projects the plate
const handoff = new THREE.PerspectiveCamera(50, 1, 0.5, 10000);
handoff.position.copy(v3(L.position));
handoff.up.copy(v3(L.up));
handoff.lookAt(v3(L.target));
handoff.updateMatrixWorld(true);

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.5, 10000);
function frame() {
  const aspect = innerWidth / innerHeight;
  const [tx, ty] = L.tan;
  // the same fit as Blender: landscape keeps the horizontal fov, portrait the vertical one
  const tanV = L.fit === 'HORIZONTAL' ? tx / aspect : ty;
  camera.fov = (2 * Math.atan(tanV) * 180) / Math.PI;
  camera.aspect = aspect;
  camera.position.copy(v3(L.position)).addScaledVector(right, pan);
  camera.up.copy(v3(L.up));
  camera.lookAt(v3(L.target).addScaledVector(right, pan));
  camera.updateProjectionMatrix();
}
frame();

/* ---------------------------------------------------------------- loading (measured) */
const texLoader = new THREE.TextureLoader();
const loadTex = (url) => texLoader.loadAsync(url);
const [plateTex, depthBuf, atlas, sheet, gltf] = await Promise.all([
  loadTex(`${B}plate.${layout}.${fmt}`),
  fetch(`${B}depth.${layout}.bin`).then((r) => r.arrayBuffer()),
  loadTex(`${B}atlas.${tier}.${fmt}`),
  loadTex(`${B}sheet.${tier}.${fmt}`),
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`${B}${q.get('glb') ?? 'stalls'}.glb`),
]);

/* ---------------------------------------------------------------- layer 1: the plate */
plateTex.colorSpace = THREE.SRGBColorSpace;
plateTex.generateMipmaps = false;
plateTex.minFilter = THREE.LinearFilter;
const [ox, oy] = L.over;
const [tx, ty] = L.tan;
const n = 0.5;
const plateProj = new THREE.Matrix4().makePerspective(-n * tx * ox, n * tx * ox, n * ty * oy, -n * ty * oy, n, 10000);
const plateVP = new THREE.Matrix4().multiplyMatrices(plateProj, handoff.matrixWorldInverse);

function proxyGeometry() {
  const [nx, ny] = L.grid;
  const [gx, gy] = L.grid_tan;
  const q16 = new Uint16Array(depthBuf);
  const lmin = Math.log(meta.depth.min);
  const lspan = Math.log(meta.depth.max) - lmin;
  const pos = new Float32Array(nx * ny * 3);
  const d = new THREE.Vector3();
  const o = handoff.position;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const dist = Math.exp(lmin + (q16[k] / 65535) * lspan);
      d.set((2 * i) / (nx - 1) - 1, 1 - (2 * j) / (ny - 1), 0);
      d.set(d.x * gx, d.y * gy, -1).normalize().applyQuaternion(handoff.quaternion);
      pos[k * 3] = o.x + d.x * dist;
      pos[k * 3 + 1] = o.y + d.y * dist;
      pos[k * 3 + 2] = o.z + d.z * dist;
    }
  }
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let c = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, e = a + nx, f = e + 1;
      idx.set([a, e, b, b, e, f], c);
      c += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const plateMat = new THREE.ShaderMaterial({
  uniforms: { uPlate: { value: plateTex }, uVP: { value: plateVP } },
  vertexShader: /* glsl */ `
    varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uPlate;
    uniform mat4 uVP;
    varying vec3 vW;
    void main() {
      vec4 c = uVP * vec4(vW, 1.0);
      vec2 uv = clamp(c.xy / c.w * 0.5 + 0.5, 0.0, 1.0);
      gl_FragColor = vec4(texture2D(uPlate, uv).rgb, 1.0);
      #include <colorspace_fragment>
    }`,
  side: THREE.DoubleSide,
});
const plate = new THREE.Mesh(proxyGeometry(), plateMat);
plate.frustumCulled = false;
if (layer !== 'stalls') scene.add(plate);

/* ---------------------------------------------------------------- layer 2: the stalls */
for (const t of [atlas, sheet]) {
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // glTF UVs
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
}
// bodies and chochin read the atlas; the noren and the TU NEGOCIO sign read the lettering sheet
const stallMat = new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false });
const norenMat = new THREE.MeshBasicMaterial({ map: sheet, toneMapped: false, side: THREE.DoubleSide });
// the chochin: their glow is in the bake; `color` is the live emissive term on top (1 = the bake)
const chochinMat = new THREE.MeshBasicMaterial({ map: atlas, toneMapped: false });
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  const owner = o.parent?.name || o.name;
  o.material = /_(noren|sign)/.test(owner) ? norenMat : /^chochin/.test(owner) ? chochinMat : stallMat;
});
if (layer !== 'plate') scene.add(gltf.scene);

/* ---------------------------------------------------------------- the live glow (emissive term)
 * The lanterns' light on the stone is baked (plate and atlas). On top, each lit firebox gets a soft
 * additive halo and every light a slow candle flicker: the part a bake cannot hold. At t = 0 the
 * flicker is 1, so a still is the bake plus the static halo. ?glow=0 turns the live term off. */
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
const HALO = 0.22; // static halo strength (see the report: it is the one term Cycles does not have)
const halos = (meta.glows ?? []).map((p, i) => {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: HALO }),
  );
  s.position.copy(v3(p));
  s.scale.setScalar(1.1);
  s.userData.phase = i * 1.7;
  return s;
});
if (glowOn && layer !== 'stalls') halos.forEach((s) => scene.add(s));
const flicker = (t, ph) => 1 + 0.05 * Math.sin(t * 7.1 + ph) * Math.sin(t * 2.3 + ph * 0.5);

/* ---------------------------------------------------------------- render + stats */
let t0 = performance.now();
function render() {
  const t = q.get('still') === '1' ? 0 : (performance.now() - t0) / 1000;
  if (glowOn) {
    halos.forEach((s) => (s.material.opacity = HALO * flicker(t, s.userData.phase)));
    chochinMat.color.setScalar(flicker(t, 0.4));
  }
  renderer.render(scene, camera);
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  frame();
  render();
});
render();
render();
if (q.get('still') !== '1') renderer.setAnimationLoop(render);

const texBytes = (t) => {
  const { width, height } = t.image;
  return width * height * 4 * (t.generateMipmaps === false ? 1 : 4 / 3);
};
const res = performance.getEntriesByType('resource').filter((e) => e.name.includes('/plaza/build/'));
const stats = {
  layout,
  tier,
  fmt,
  pan,
  dpr: renderer.getPixelRatio(),
  drawCalls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
  textureMB: +((texBytes(plateTex) + texBytes(atlas) + texBytes(sheet)) / 2 ** 20).toFixed(1),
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
window.__camera = camera;
window.__renderer = renderer;
window.__render = render;
window.__ready = true;
