/*
 * The ink spike: a hanging scroll opens; scrolling pushes into its painting, which becomes the
 * live 3D torii; then a short climb, a gentle rise into ink-wash clouds and a descent onto the
 * plaza. One continuous native scroll (wheel and touch) drives everything, smoothed per frame.
 *
 * URL: ?p=<0..1> jumps to a scroll position (for screenshots) · ?hud=1 shows fps and draw calls.
 */
import * as THREE from 'three';
import { shared } from './ink.js';
import { Opening } from './opening.js';
import { washi } from './textures.js';
import { buildWorld, loadWorld } from './world.js';

const q = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio, 1.5);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight, false);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;     // every colour here is already a display value
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;

const [paperTex, paperCanvas] = washi(512, 3);
shared.uPaper.value = paperTex;
shared.uPaperPx.value = 1 / (512 * DPR * 0.85);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 2000);
const opening = new Opening(renderer, paperCanvas, { reduced });

/* ------------------------------------------------------------ the journey */
const SWAP = 0.12;                    // the scroll's painting becomes the live view
let journey = null;

function cameraKeys(data) {
  const portrait = innerWidth / innerHeight < 1;
  const c = data.cameras;
  const hand = portrait ? c.port : c.land;
  const V = (a) => new THREE.Vector3(...a);
  const top = data.top;
  const pc = V(data.plazaCentre);
  // [u, position, target]: no roll anywhere (up is always +Y)
  return [
    [SWAP, V([0, 1.6, 3.4]), V([0, 3.0, -8.5])],                       // the foot: the first torii dead centre
    [0.2, V([0, 1.62, 0.6]), V([0, 2.6, -10])],
    [0.28, V([0, 1.58, -9.5]), V(c.climb.p).add(V([0, -0.6, -2]))],   // under the first gates of the tunnel
    [0.36, V(c.climb.p), V(c.climb.t)],                                 // a short climb up the first flight
    [0.46, V([0, 9.5, -24]), V([0.5, 17, -40])],                     // lifting off, looking up and ahead
    [0.58, V([1, top + 14, -48]), V([2, top + 21, -80])],             // rising into the clouds
    [0.7, V([3, top + 42, -86]), V([4, top + 33, -125])],             // above the sea, drifting toward the plaza
    [0.84, V([pc.x - 0.5, top + 26, pc.z + 30]), V([pc.x, top + 2, pc.z - 4])],   // descending through
    [1.0, V(hand.p), V(hand.t)],                                       // the hand-off
  ];
}

function fovAt(u, data) {
  const portrait = innerWidth / innerHeight < 1;
  const a = innerWidth / innerHeight;
  const vOf = (cam) => (portrait ? cam.vfov ?? 2 * Math.atan(Math.tan((cam.hfov * Math.PI) / 360) / a) * (180 / Math.PI)
    : 2 * Math.atan(Math.tan(((cam.hfov ?? 60) * Math.PI) / 360) / a) * (180 / Math.PI));
  const foot = vOf(data.cameras.foot);
  const hand = vOf(portrait ? data.cameras.port : data.cameras.land);
  return foot + (hand - foot) * THREE.MathUtils.smoothstep(u, 0.5, 1.0);
}

function makeJourney(data) {
  const keys = cameraKeys(data);
  const pc = new THREE.CatmullRomCurve3(keys.map((k) => k[1]), false, 'centripetal');
  const tc = new THREE.CatmullRomCurve3(keys.map((k) => k[2]), false, 'centripetal');
  const us = keys.map((k) => k[0]);
  const param = (u) => {                       // u -> curve parameter (keys evenly spaced on the curve)
    u = THREE.MathUtils.clamp(u, us[0], us[us.length - 1]);
    let i = 0;
    while (i < us.length - 2 && u > us[i + 1]) i++;
    const f = (u - us[i]) / (us[i + 1] - us[i]);
    const e = f * f * (3 - 2 * f) * 0.35 + f * 0.65;      // a soft ease inside each beat, never a stop
    return (i + e) / (us.length - 1);
  };
  return { pc, tc, param, data };
}

function applyJourney(u) {
  const { pc, tc, param, data } = journey;
  const t = param(u);
  camera.position.copy(pc.getPoint(t));
  camera.up.set(0, 1, 0);
  camera.lookAt(tc.getPoint(t));
  camera.fov = fovAt(u, data);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  // the drawing-in front: from the painting's radius out to the world, then it travels with you
  const ss = THREE.MathUtils.smoothstep;
  shared.uRevealC.value.copy(camera.position);
  shared.uRevealR.value = u < SWAP ? PAINT_R : PAINT_R + (46 - PAINT_R) * ss(u, SWAP, 0.22) + 34 * ss(u, 0.82, 1.0);
  // mist: tight in the tunnel, open over the plaza
  const near = 14 + 6 * ss(u, 0.4, 0.5) + 12 * ss(u, 0.82, 1.0);
  const far = 55 + 30 * ss(u, 0.4, 0.55) - 22 * ss(u, 0.82, 1.0);     // over the plaza the forest behind recedes
  shared.uMist.value.set(near, far);
  // inside the clouds the world dissolves into the paper
  const bump = (a, b, c) => ss(u, a, b) * (1 - ss(u, b, c));
  shared.uCloud.value = 0.75 * Math.max(bump(0.58, 0.625, 0.67), bump(0.76, 0.8, 0.84));   // passing through the sea
  journey.world.clouds[0].material.uniforms.uVis.value = ss(u, 0.42, 0.52) * (1 - ss(u, 0.86, 0.93));
  journey.world.background.material.uniforms.uSky.value = 0.4 + 0.6 * ss(u, 0.45, 0.6);
  shared.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;   // per CSS px
  shared.uRes.value.set(innerWidth, innerHeight);
}
const PAINT_R = 17;

/* ------------------------------------------------------------ scroll */
const spacer = document.getElementById('scroll');
let target = 0;
let p = 0;
let opened = false;
const readScroll = () => {
  const max = spacer.offsetHeight - innerHeight;
  target = max > 0 ? scrollY / max : 0;
};
addEventListener('scroll', readScroll, { passive: true });

/* ------------------------------------------------------------ load */
const hud = document.getElementById('hud');
(async () => {
  opening.start();
  const assets = await loadWorld((f) => opening.progress(f));
  const world = buildWorld(scene, assets);
  journey = { ...makeJourney(assets.data), world };
  // the painting on the scroll is the live view at the foot, wider, with the brush front at PAINT_R
  applyJourney(SWAP);
  opening.paint(scene, camera, PAINT_R);
  await opening.done();
  opened = true;
  document.body.classList.add('ready');
  if (q.has('p')) {
    target = p = parseFloat(q.get('p'));
    const max = spacer.offsetHeight - innerHeight;
    scrollTo(0, target * max);
  }
})();

/* ------------------------------------------------------------ loop */
let last = performance.now(), frames = 0, fpsT = last, fps = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  p += (target - p) * (1 - Math.exp(-dt * (reduced ? 30 : 7)));
  shared.uTime.value = now / 1000;
  renderer.info.reset();
  if (!opened || p < SWAP) {
    opening.render(opened ? p / SWAP : 0, dt);
  } else {
    applyJourney(p);
    renderer.render(scene, camera);
  }
  frames++;
  if (now - fpsT > 500) {
    fps = (frames * 1000) / (now - fpsT);
    frames = 0;
    fpsT = now;
    window.__stats = { fps: Math.round(fps), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, p: +p.toFixed(3) };
    if (q.get('hud') === '1') hud.textContent = JSON.stringify(window.__stats);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight, false);
  opening.resize();
  if (journey) journey = { ...makeJourney(journey.data), world: journey.world };
});
window.__ready = () => document.body.classList.contains('ready');
