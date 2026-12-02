/*
 * The ink spike: a hanging scroll opens; scrolling pushes into its painting, which becomes the
 * live 3D torii; then a short climb up the stairs into rolling clouds, a hidden cut, and a descent
 * out of the clouds onto the plaza, where drag/wheel pans and a tap flies to a stall. One continuous native scroll (wheel and touch) drives everything, smoothed per frame.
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

/*
 * The journey (owner, round 2): the camera never leaves the stairs. It climbs through the torii;
 * halfway up the clouds roll in around it until the page is almost blank paper; inside that
 * white-out it cuts to above the plaza; the mist parts and thins as it sinks onto the hand-off
 * view. No roll anywhere (up is always +Y).
 */
const CUT = 0.6;                      // the hidden cut, inside the white-out

function climbCurve(data) {
  const V = (a) => new THREE.Vector3(...a);
  // the stair line, from the torii themselves (each stands on it), in walking order
  const gates = data.torii.filter((t) => !t.gate).map((t) => V(t.p)).sort((a, b) => b.z - a.z);
  const eye = (v) => v.clone().add(V([0, 1.55, 0]));
  const pos = [V([0, 1.6, 3.4]), V([0, 1.6, -2]), V([0, 1.6, -9])];
  const tgt = [V([0, 3.0, -8.5]), V([0, 2.4, -16]), eye(gates[10]).add(V([0, -0.2, 0]))];
  const last = Math.min(gates.length - 16, 64);                     // a short climb: ~35 m of stairs, into the clouds
  for (let i = 0; i <= last; i += 8) {
    pos.push(eye(gates[i]));
    tgt.push(eye(gates[Math.min(gates.length - 1, i + 14)]).add(V([0, -0.15, 0])));
  }
  return { pos: new THREE.CatmullRomCurve3(pos, false, 'centripetal'), tgt: new THREE.CatmullRomCurve3(tgt, false, 'centripetal') };
}

function vfov(cam, portrait, a) {
  if (portrait && cam.vfov) return cam.vfov;
  const h = cam.hfov ?? 60;
  return (2 * Math.atan(Math.tan((h * Math.PI) / 360) / a) * 180) / Math.PI;
}

function makeJourney(data) {
  const portrait = innerWidth / innerHeight < 1;
  const a = innerWidth / innerHeight;
  const hand = portrait ? data.cameras.port : data.cameras.land;
  const hp = new THREE.Vector3(...hand.p), ht = new THREE.Vector3(...hand.t);
  const fwd = ht.clone().sub(hp).setY(0).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  return {
    data, climb: climbCurve(data), hp, ht, fwd, right, portrait,
    fovFoot: vfov(data.cameras.foot, portrait, a), fovHand: vfov(hand, portrait, a),
    // the descent starts high above and a little behind the hand-off camera, looking at its target
    above: hp.clone().add(new THREE.Vector3(0, 22, 0)).addScaledVector(fwd, -8),
  };
}

const ss = THREE.MathUtils.smoothstep;
function applyJourney(u) {
  const J = journey;
  if (u < CUT) {
    // the climb: SWAP .. CUT, eased a touch at the start
    const f = (u - SWAP) / (CUT - SWAP);
    const t = Math.max(0, f * 0.9 + 0.1 * f * f);
    camera.position.copy(J.climb.pos.getPoint(t));
    camera.up.set(0, 1, 0);
    camera.lookAt(J.climb.tgt.getPoint(t));
    camera.fov = J.fovFoot;
  } else {
    // the descent: from high above, sinking gently onto the hand-off view (eased out at the end)
    const f = (u - CUT) / (1 - CUT);
    const e = 1 - Math.pow(1 - f, 2.2);
    camera.position.lerpVectors(J.above, J.hp, e);
    camera.up.set(0, 1, 0);
    camera.lookAt(J.ht);
    camera.fov = J.fovHand;
  }
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  shared.uRevealC.value.copy(camera.position);
  shared.uRevealR.value = u < SWAP ? PAINT_R : u < CUT ? PAINT_R + (46 - PAINT_R) * ss(u, SWAP, 0.24) : 90;
  // mist: tight in the tunnel, open over the plaza
  shared.uMist.value.set(u < CUT ? 14 : 26, u < CUT ? 55 : 63);
  // the clouds roll in halfway up (rising from below), white out across the cut, and part on the way down
  // the clouds live in the world: the upper path climbs into a sea of cloud cards, and everything
  // above ~4 m up the stairs sinks into paper; over the plaza we sink through a cloud layer
  shared.uCloud.value = 0;
  // inside the sea the visible distance closes in as we climb: 40 m when it starts, ~2 m at the cut
  const inSea = u < CUT ? ss(u, 0.34, 0.585) : 0;
  shared.uFogUp.value.set(THREE.MathUtils.lerp(22, 0.4, inSea), THREE.MathUtils.lerp(60, 3.5, inSea), u < CUT ? ss(u, 0.3, 0.4) : 0);
  J.world.clouds[0].material.uniforms.uVis.value = u < CUT ? 1 : 0;
  if (J.world.clouds[1]) J.world.clouds[1].material.uniforms.uVis.value = u < CUT ? 0 : 1 - ss(u, 0.9, 0.98);
  J.world.background.material.uniforms.uSky.value = u < CUT ? 0.4 : 0.7;
  shared.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / innerHeight;   // per CSS px
  shared.uRes.value.set(innerWidth, innerHeight);
  renderer.getDrawingBufferSize(shared.uBuf.value);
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
  world.addPlazaClouds(journey.above);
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

/* ------------------------------------------------------------ the plaza (a JS port of hub.ts) */
const HALF_WIDTH = 9.64;              // the wings' fronts (task-4b report)
const PULL_BACK = 3, RUBBER = 0.15;
const hub = { active: false, pan: { x: 0, z: 0 }, raw: { x: 0, z: 0 }, stall: -1, dragging: false,
  pos: new THREE.Vector3(), tgt: new THREE.Vector3(), lastInput: 0 };
const upBtn = document.getElementById('up');
function hubPanBounds() {
  const portrait = innerWidth / innerHeight < 1;
  const across = portrait ? HALF_WIDTH + 0.8 : 0.6 * HALF_WIDTH;
  return { x: portrait ? [-4.6, Math.min(across, 8.2)] : [-across, across], z: [-13.4, PULL_BACK] };   // as tightened in task 4b
}
const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
function rubber(v, [min, max]) {
  const limit = RUBBER * (max - min);
  if (v > max) return max + limit * (1 - Math.exp(-(v - max) / limit));
  if (v < min) return min - limit * (1 - Math.exp(-(min - v) / limit));
  return v;
}
function panDrag(dx, dy, k) {
  const b = hubPanBounds();
  hub.raw = { x: hub.raw.x - dx * k, z: hub.raw.z - dy * k };     // grab the world
  hub.pan = { x: rubber(hub.raw.x, b.x), z: rubber(hub.raw.z, b.z) };
}
function release() {
  const b = hubPanBounds();
  hub.raw = { x: clamp(hub.pan.x, b.x), z: clamp(hub.pan.z, b.z) };   // springs back (damped below)
}
function metresPerPx() {
  const J = journey;
  const d = J.ht.clone().sub(J.hp);
  const dist = (J.hp.y - J.data.top) / (-d.y / d.length());
  return (2 * dist * Math.tan((J.fovHand * Math.PI) / 360)) / innerHeight;
}
function stalls() {
  const L = journey.data.lines.filter((l) => l.k === 'ridge' || l.k === 'eave' || l.k === 'verge');
  const out = [];
  for (let i = 0; i + 4 < L.length; i += 5) {
    const ridge = L[i].p, eave = L[i + 1].p[1];
    const mid = [(ridge[0][0] + ridge[1][0]) / 2, (ridge[0][2] + ridge[1][2]) / 2];
    const dir = new THREE.Vector3(eave[0] - mid[0], 0, eave[2] - mid[1]).normalize();
    const noren = new THREE.Vector3(eave[0], journey.data.top + 1.75, eave[2]);
    out.push({ noren, dir });
  }
  return out;
}
function hubGoal() {
  const J = journey;
  if (hub.stall >= 0) {
    const s = J.stalls[hub.stall];
    return [s.noren.clone().addScaledVector(s.dir, J.portrait ? 6.5 : 5.0).add(new THREE.Vector3(0, 0.55, 0)), s.noren.clone().add(new THREE.Vector3(0, -0.1, 0))];
  }
  const off = J.right.clone().multiplyScalar(hub.pan.x).addScaledVector(J.fwd, -hub.pan.z);
  return [J.hp.clone().add(off), J.ht.clone().add(off)];
}
function enterHub() {
  hub.active = true;
  hub.pos.copy(journey.hp);
  hub.tgt.copy(journey.ht);
  journey.stalls = stalls();
  document.body.classList.add('hub');
}
function leaveHub() {
  hub.active = false;
  hub.stall = -1;
  upBtn.hidden = true;
  document.body.classList.remove('hub');
}
function pick(x, y) {
  let best = -1, bd = 1e9;
  journey.stalls.forEach((s, i) => {
    const v = s.noren.clone().project(camera);
    if (v.z > 1) return;
    const sx = ((v.x + 1) / 2) * innerWidth, sy = ((1 - v.y) / 2) * innerHeight;
    const d = Math.hypot(sx - x, sy - y);
    if (d < bd) { bd = d; best = i; }
  });
  return bd < Math.max(90, innerWidth * 0.12) ? best : -1;
}
let down = null;
canvas.addEventListener('pointerdown', (e) => {
  if (!hub.active) return;
  down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, id: e.pointerId };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!hub.active || !down || e.pointerId !== down.id) return;
  const dx = e.clientX - down.x, dy = e.clientY - down.y;
  down.moved += Math.hypot(dx, dy);
  down.x = e.clientX;
  down.y = e.clientY;
  if (hub.stall < 0 && down.moved > 6) panDrag(dx, dy, metresPerPx());
});
canvas.addEventListener('pointerup', (e) => {
  if (!hub.active || !down) return;
  const tap = down.moved < 8 && performance.now() - down.t < 400;
  down = null;
  release();
  if (tap && hub.stall < 0) {
    const i = pick(e.clientX, e.clientY);
    if (i >= 0) {
      hub.stall = i;
      upBtn.hidden = false;
    }
  }
});
canvas.addEventListener('pointercancel', () => { down = null; release(); });
addEventListener('wheel', (e) => {
  if (!hub.active) return;
  // wheel up at the back of the plaza: hand the scroll back to the journey
  if (hub.stall < 0 && e.deltaY < 0 && hub.pan.z >= hubPanBounds().z[1] - 0.05 && Math.abs(e.deltaX) < Math.abs(e.deltaY)) {
    leaveHub();
    return;
  }
  e.preventDefault();
  if (hub.stall >= 0) return;
  const k = metresPerPx();
  panDrag(-e.deltaX, -e.deltaY, k);   // a wheel / trackpad swipe moves like a drag of the content
  hub.lastInput = performance.now();
}, { passive: false });
upBtn.addEventListener('click', () => {
  hub.stall = -1;
  upBtn.hidden = true;
});

/* ------------------------------------------------------------ loop */
let last = performance.now(), frames = 0, fpsT = last, fps = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  p += (target - p) * (1 - Math.exp(-dt * (reduced ? 30 : 7)));
  shared.uTime.value = now / 1000;
  renderer.info.reset();
  if (opened && !hub.active && target > 0.999 && p > 0.996) enterHub();
  if (!opened || p < SWAP) {
    opening.render(opened ? p / SWAP : 0, dt);
  } else if (hub.active) {
    applyJourney(1);
    if (!down && now - hub.lastInput > 140) release();
    const [gp, gt] = hubGoal();
    const k = 1 - Math.exp(-dt * (hub.stall >= 0 ? 3.2 : 9));
    hub.pos.lerp(gp, k);
    hub.tgt.lerp(gt, k);
    camera.position.copy(hub.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(hub.tgt);
    renderer.render(scene, camera);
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
  if (journey) journey = { ...makeJourney(journey.data), world: journey.world, stalls: journey.stalls };
});
window.__ready = () => document.body.classList.contains('ready');
window.__hub = hub;
window.__pick = (i) => { hub.stall = i; upBtn.hidden = false; };
window.__stallsOnScreen = () => journey.stalls.map((s) => { const v = s.noren.clone().project(camera); return [Math.round(((v.x + 1) / 2) * innerWidth), Math.round(((1 - v.y) / 2) * innerHeight)]; });
