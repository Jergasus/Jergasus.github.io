/*
 * The opening: a kakejiku on a dark wall. It unrolls downward while the world loads (only as long
 * as the load), hangs with the painting of the first torii, the name brushed in a corner and a red
 * seal; scrolling pushes the camera into the paper until the part of the painting that IS the live
 * view fills the screen, where main.js switches to the 3D world.
 *
 * The painting is the live view itself, rendered once through a wider frustum from the same
 * camera (same lines, same washi grain, same brush front), so the hand-over is exact.
 */
import * as THREE from 'three';
import { shared } from './ink.js';
import { brushedName, reseed, seal } from './textures.js';

const AP = 0.5;               // the painting's aspect (width / height)
const PW = 1, PH = PW / AP;   // the painting, world units
const M = { top: 0.5, bottom: 0.24, side: 0.11 };   // the silk mounting around it
const MW = PW + 2 * M.side, MH = PH + M.top + M.bottom;
const TOP = MH / 2;            // the top roller's line

export class Opening {
  constructor(renderer, paperCanvas, { reduced }) {
    this.r = renderer;
    this.reduced = reduced;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0.075, 0.062, 0.055);
    this.cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 50);
    this.open = reduced ? 1 : 0.0;
    this.load = 0;
    this.inkIn = 0;
    this.ready = false;
    const paperTex = new THREE.CanvasTexture(paperCanvas);
    paperTex.wrapS = paperTex.wrapT = THREE.RepeatWrapping;
    paperTex.colorSpace = THREE.NoColorSpace;
    this.u = {
      uOpen: { value: this.open }, uTop: { value: TOP }, uLen: { value: MH }, uCurl: { value: 0.06 },
      uPaint: { value: paperTex }, uWashi: { value: paperTex }, uInkIn: { value: 0 },
      uOverlay: { value: null }, uOverlayAmt: { value: 1 },
    };
    // the wall: a warm pool of light behind the scroll
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uOpen; varying vec2 vP;
        void main(){
          float l = exp(-dot(vP * vec2(0.55, 0.32), vP * vec2(0.55, 0.32)) * 1.6);
          float shadow = smoothstep(0.75, 0.0, length(max(abs(vP - vec2(0.05, ${(TOP - MH / 2).toFixed(3)} - 0.05)) - vec2(${(MW / 2).toFixed(3)}, ${(MH / 2).toFixed(3)}), 0.0)) * 3.0);
          vec3 c = vec3(0.07, 0.058, 0.05) + vec3(0.11, 0.085, 0.06) * l;
          gl_FragColor = vec4(c * (1.0 - 0.45 * shadow * uOpen), 1.0);
        }`,
      uniforms: this.u,
    }));
    wall.position.z = -0.08;
    this.scene.add(wall);
    // the mounting and the painting: strips that come off the bottom roller, curling into it
    const strip = (w, h, y0, frag, z) => {
      const g = new THREE.PlaneGeometry(w, h, 1, 120).translate(0, y0 - h / 2, z);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: `uniform float uOpen, uTop, uLen, uCurl; varying vec2 vUv; varying float vCurl;
          void main(){
            vUv = uv;
            vec3 p = position;
            float down = uTop - p.y;                 // distance down from the top roller
            float shown = uOpen * uLen;
            float past = down - shown;
            vCurl = 0.0;
            if (past > 0.0) { p.y = uTop - shown; p.z += 0.035; vCurl = 1.0; }
            else {
              float c = smoothstep(uCurl, 0.0, -past);   // the soft curl onto the roller
              p.z += c * c * 0.03;
              p.y += c * 0.004;
              vCurl = c;
              float t = smoothstep(0.08, 0.0, down);      // and off the top roller
              p.z += t * t * 0.012;
            }
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: frag,
      }));
      this.scene.add(m);
      return m;
    };
    // silk mounting: a deep indigo with a small woven figure, gold-ochre bands (ichimonji)
    strip(MW, MH, TOP, `uniform float uOpen; varying vec2 vUv; varying float vCurl;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec2 q = vUv * vec2(${(MW * 60).toFixed(0)}.0, ${(MH * 60).toFixed(0)}.0);
        float weave = 0.5 + 0.5 * sin(q.x * 3.14159) * sin(q.y * 3.14159);
        vec2 f = fract(q / 4.0) - 0.5;
        float figure = smoothstep(0.32, 0.28, abs(f.x) + abs(f.y));
        vec3 c = vec3(0.13, 0.15, 0.22) * (0.86 + 0.14 * weave) + vec3(0.09, 0.07, 0.03) * figure;
        float y = (1.0 - vUv.y) * ${MH.toFixed(3)};
        float band = step(${(M.top - 0.09).toFixed(3)}, y) * step(y, ${(M.top - 0.02).toFixed(3)})
                   + step(${(M.top + PH + 0.02).toFixed(3)}, y) * step(y, ${(M.top + PH + 0.07).toFixed(3)});
        c = mix(c, vec3(0.55, 0.42, 0.2) * (0.85 + 0.15 * weave), band);
        c *= 1.0 - 0.35 * vCurl;
        c *= 0.9 + 0.1 * h(floor(q));
        gl_FragColor = vec4(c, 1.0);
      }`, 0);
    // the painting on washi: fibres, a hair of thickness at the edge, the ink soaking in
    strip(PW, PH, TOP - M.top, `uniform sampler2D uPaint, uWashi, uOverlay; uniform float uInkIn, uOverlayAmt;
      varying vec2 vUv; varying float vCurl;
      void main(){
        vec3 w = texture2D(uWashi, vUv * vec2(1.6, 3.2)).rgb;
        vec3 paint = texture2D(uPaint, vUv).rgb;
        vec3 c = mix(w, paint, uInkIn);
        vec4 o = texture2D(uOverlay, vUv);
        c = mix(c, o.rgb, o.a * uOverlayAmt * uInkIn);
        float edge = min(min(vUv.x, 1.0 - vUv.x) * ${PW.toFixed(2)}, min(vUv.y, 1.0 - vUv.y) * ${PH.toFixed(2)});
        c *= 0.9 + 0.1 * smoothstep(0.0, 0.006, edge);
        c *= 1.0 - 0.3 * vCurl;
        gl_FragColor = vec4(c, 1.0);
      }`, 0.004);
    // the rollers: a slim top bar (hasso) and the weighted bottom roller (jiku) with its knobs
    const wood = (tone) => new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vN; varying vec3 vP;
        void main(){
          vec3 L = normalize(vec3(-0.4, 0.8, 0.6));
          float d = max(dot(normalize(vN), L), 0.0);
          float grain = 0.5 + 0.5 * sin(vP.x * 90.0 + sin(vP.x * 7.0) * 2.0);
          vec3 base = vec3(${tone}) * (0.85 + 0.15 * grain);
          float spec = pow(max(dot(reflect(-L, normalize(vN)), vec3(0, 0, 1)), 0.0), 24.0) * 0.25;
          gl_FragColor = vec4(base * (0.35 + 0.75 * d) + spec, 1.0);
        }`,
    });
    const top = new THREE.Mesh(new THREE.BoxGeometry(MW + 0.04, 0.035, 0.03), wood('0.16, 0.1, 0.06'));
    top.position.set(0, TOP + 0.0175, 0.012);
    this.scene.add(top);
    const cord = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.004, 4, 40, Math.PI), wood('0.5, 0.42, 0.3'));
    cord.position.set(0, TOP + 0.035, 0.0);
    this.scene.add(cord);
    this.roller = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, MW + 0.02, 24).rotateZ(Math.PI / 2), wood('0.14, 0.09, 0.055'));
    this.roller.add(rod);
    for (const s of [-1, 1]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.07, 24).rotateZ(Math.PI / 2), wood('0.08, 0.06, 0.05'));
      knob.position.x = s * (MW / 2 + 0.045);
      this.roller.add(knob);
    }
    this.scene.add(this.roller);
    this.resize();
  }

  resize() {
    this.cam.aspect = innerWidth / innerHeight;
    this.cam.updateProjectionMatrix();
  }

  start() {
    this.t0 = performance.now();
  }

  progress(f) {
    this.load = f;
  }

  /** The target rect: the part of the painting that is exactly the live view (screen aspect). */
  target() {
    const a = innerWidth / innerHeight;
    const [sx, sy] = a >= AP ? [1, a / AP] : [AP / a, 1];
    return { sx, sy, w: PW / sx, h: PH / sy, cy: TOP - M.top - PH / 2 };
  }

  /** Paint the scroll: the live view at the foot through a wider frustum, then the name and seal. */
  paint(scene, liveCam, revealR) {
    const { sx, sy } = this.target();
    const Wrt = 1024, Hrt = 2048;
    const rt = new THREE.WebGLRenderTarget(Wrt, Hrt, { samples: 4 });
    const cam = liveCam.clone();
    cam.fov = (2 * Math.atan(Math.tan((liveCam.fov * Math.PI) / 360) * sy) * 180) / Math.PI;
    cam.aspect = AP;
    cam.updateProjectionMatrix();
    const keep = { res: shared.uRes.value.clone(), pp: shared.uPaperPx.value, rr: shared.uRevealR.value };
    shared.uRes.value.set(innerWidth * sx, innerHeight * sy);
    shared.uPaperPx.value = keep.pp * ((innerHeight * this.r.getPixelRatio() * sy) / Hrt);
    shared.uRevealR.value = revealR;
    this.r.setRenderTarget(rt);
    this.r.render(scene, cam);
    const px = new Uint8Array(Wrt * Hrt * 4);
    this.r.readRenderTargetPixels(rt, 0, 0, Wrt, Hrt, px);
    this.r.setRenderTarget(null);
    rt.dispose();
    Object.assign(shared.uRes.value, keep.res);
    shared.uRes.value.copy(keep.res);
    shared.uPaperPx.value = keep.pp;
    shared.uRevealR.value = keep.rr;
    // to a canvas (flip rows), so the painting is an ordinary texture
    const c = document.createElement('canvas');
    c.width = Wrt;
    c.height = Hrt;
    const g = c.getContext('2d');
    const img = g.createImageData(Wrt, Hrt);
    for (let y = 0; y < Hrt; y++) img.data.set(px.subarray((Hrt - 1 - y) * Wrt * 4, (Hrt - y) * Wrt * 4), y * Wrt * 4);
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 8;
    this.u.uPaint.value = t;
    // the name, brushed in the lower left, and the seal beside it
    const o = document.createElement('canvas');
    o.width = Wrt;
    o.height = Hrt;
    const og = o.getContext('2d');
    reseed(29);
    brushedName(og, 'Jesús García', Wrt * 0.08, Hrt * 0.925, 64);
    seal(og, Wrt * 0.08 + og.measureText('Jesús García').width * 0 + 470, Hrt * 0.925 - 58, 66);
    const ot = new THREE.CanvasTexture(o);
    ot.colorSpace = THREE.NoColorSpace;
    this.u.uOverlay.value = ot;
    this.painted = performance.now();
  }

  /** Resolves once the scroll hangs open with its painting. */
  done() {
    return new Promise((res) => {
      this._done = res;
    });
  }

  render(push, dt) {
    // unroll: never ahead of the load, finishing as soon as it is in
    const goal = this.painted ? 1 : Math.min(0.92, 0.1 + 0.82 * this.load);
    if (!this.reduced) this.open += (goal - this.open) * (1 - Math.exp(-dt * (this.painted ? 5 : 3)));
    else this.open = 1;
    this.u.uOpen.value = this.open;
    if (this.painted) this.inkIn = Math.min(1, this.reduced ? 1 : this.inkIn + dt / 0.9);
    this.u.uInkIn.value = this.inkIn;
    if (this.painted && this.open > 0.995 && this.inkIn >= 1 && this._done) {
      this._done();
      this._done = null;
    }
    this.roller.position.set(0, TOP - this.open * MH - 0.03, 0.03);
    // the push: from the whole scroll to the target rect filling the screen
    const T = this.target();
    const fov = (this.cam.fov * Math.PI) / 180;
    const fitAll = Math.max((MH + 0.5) / 2 / Math.tan(fov / 2), (MW + 0.4) / 2 / (Math.tan(fov / 2) * this.cam.aspect));
    const near = T.h / 2 / Math.tan(fov / 2);
    const e = push * push * (3 - 2 * push);
    const z = fitAll * Math.pow(near / fitAll, e) + 0.004;
    const cy = THREE.MathUtils.lerp(0, T.cy, Math.min(1, e * 1.4));
    this.cam.position.set(0, cy, z);
    this.cam.lookAt(0, cy, 0);
    this.u.uOverlayAmt.value = 1 - THREE.MathUtils.smoothstep(push, 0.55, 0.85);
    this.r.render(this.scene, this.cam);
  }
}
