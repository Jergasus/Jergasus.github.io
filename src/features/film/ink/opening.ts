/*
 * The opening (spec §8i), ported from the approved spike (art/realtime/ink/opening.js): a kakejiku on a
 * dark wall. It is the loader: it unrolls downward while the world loads, never ahead of the load and
 * finishing as soon as it is in, then hangs with the painting of the first torii, the name brushed in a
 * corner and a red seal. Under reduced motion it starts already open. Scrolling pushes the camera into
 * the paper until the part of the painting that IS the live view fills the screen, where the scene
 * switches to the 3D world.
 *
 * The painting is the live view itself, rendered through a wider frustum from the same camera (same
 * lines, same washi grain, same brush front), so the hand-over is exact. It stays on the GPU: drawn into a
 * multisampled target, resolved into a mipmapped one the scroll samples (no readback). A resize or a
 * rotation paints it again for the new view (`paint` is cheap once its programs are compiled).
 */
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  OrthographicCamera,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  NoColorSpace,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  TorusGeometry,
  WebGLRenderTarget,
  type Material,
  type WebGLRenderer,
} from 'three';
import { shared } from './materials';
import { brushedName, reseed, seal } from './textures';

/** The view the opening draws into (CSS px). */
export interface View {
  width: number;
  height: number;
}

/**
 * How far the scroll has unrolled next frame (0..1): never ahead of the load (it waits at 92 % for the
 * painting), easing to 1 as soon as the world is in; open at once under reduced motion. Pure.
 */
export function unrollStep(open: number, { load, painted, reduced, dt }: { load: number; painted: boolean; reduced: boolean; dt: number }): number {
  if (reduced) return 1;
  const goal = painted ? 1 : Math.min(0.92, 0.1 + 0.82 * load);
  const next = open + (goal - open) * (1 - Math.exp(-dt * (painted ? 7 : 3)));
  return painted && next > 0.995 ? 1 : next;
}

/** How long the painting takes to soak into the paper once it is in (s): none under reduced motion. */
export const INK_IN_S = 0.6;

const AP = 0.5;               // the painting's aspect (width / height)
const PW = 1, PH = PW / AP;   // the painting, world units
const M = { top: 0.5, bottom: 0.24, side: 0.11 };   // the silk mounting around it
const MW = PW + 2 * M.side, MH = PH + M.top + M.bottom;
const TOP = MH / 2;            // the top roller's line
const PAINT_W = 1024, PAINT_H = 2048;   // the painting's pixels

export class Opening {
  readonly scene = new Scene();
  readonly cam: PerspectiveCamera;
  /** How far unrolled (0..1), how much of the painting has soaked in (0..1), the load's share in (0..1). */
  open: number;
  inkIn = 0;
  load = 0;
  /** True once the painting is on it (the world is in): the push may start. */
  painted = false;
  private readonly r: WebGLRenderer;
  private readonly reduced: boolean;
  private readonly view: () => View;
  private readonly u: Record<string, { value: unknown }>;
  private readonly roller = new Group();
  private readonly owned: { dispose(): void }[] = [];
  /** The painting as the scroll samples it (mipmapped, kept), and the copy pass from the multisampled one. */
  private readonly painting = new WebGLRenderTarget(PAINT_W, PAINT_H, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  private readonly copy = (() => {
    const scene = new Scene();
    const mat = new ShaderMaterial({
      uniforms: { uSrc: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D uSrc; varying vec2 vUv; void main(){ gl_FragColor = texture2D(uSrc, vUv); }',
      depthTest: false,
      depthWrite: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
    return { scene, cam: new OrthographicCamera(-1, 1, 1, -1, 0, 1), mat };
  })();
  /** The multisampled target the world is drawn into (only while painting: its programs compile for it too). */
  private msaa: WebGLRenderTarget | null = null;

  constructor(renderer: WebGLRenderer, paperCanvas: HTMLCanvasElement, { reduced, view }: { reduced: boolean; view: () => View }) {
    this.r = renderer;
    this.reduced = reduced;
    this.view = view;
    this.scene.background = new Color(0.075, 0.062, 0.055);
    const v = view();
    this.cam = new PerspectiveCamera(30, v.width / v.height, 0.01, 50);
    this.open = reduced ? 1 : 0.0;
    const paperTex = new CanvasTexture(paperCanvas);
    paperTex.wrapS = paperTex.wrapT = RepeatWrapping;
    paperTex.colorSpace = NoColorSpace;
    this.owned.push(paperTex);
    this.u = {
      uOpen: { value: this.open },
      uTop: { value: TOP },
      uLen: { value: MH },
      uCurl: { value: 0.06 },
      uPaint: { value: paperTex },
      uWashi: { value: paperTex },
      uInkIn: { value: 0 },
      uOverlay: { value: null },
      uOverlayAmt: { value: 1 },
    };
    // the wall: a warm pool of light behind the scroll
    const wall = new Mesh(new PlaneGeometry(20, 20), new ShaderMaterial({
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
    const strip = (w: number, h: number, y0: number, frag: string, z: number) => {
      const g = new PlaneGeometry(w, h, 1, 120).translate(0, y0 - h / 2, z);
      const m = new Mesh(g, new ShaderMaterial({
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
    const wood = (tone: string) => new ShaderMaterial({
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
    const top = new Mesh(new BoxGeometry(MW + 0.04, 0.035, 0.03), wood('0.16, 0.1, 0.06'));
    top.position.set(0, TOP + 0.0175, 0.012);
    this.scene.add(top);
    const cord = new Mesh(new TorusGeometry(0.22, 0.004, 4, 40, Math.PI), wood('0.5, 0.42, 0.3'));
    cord.position.set(0, TOP + 0.035, 0.0);
    this.scene.add(cord);
    const rod = new Mesh(new CylinderGeometry(0.03, 0.03, MW + 0.02, 24).rotateZ(Math.PI / 2), wood('0.14, 0.09, 0.055'));
    this.roller.add(rod);
    for (const s of [-1, 1]) {
      const knob = new Mesh(new CylinderGeometry(0.038, 0.032, 0.07, 24).rotateZ(Math.PI / 2), wood('0.08, 0.06, 0.05'));
      knob.position.x = s * (MW / 2 + 0.045);
      this.roller.add(knob);
    }
    this.scene.add(this.roller);
    this.resize();
  }

  resize() {
    const v = this.view();
    this.cam.aspect = v.width / v.height;
    this.cam.updateProjectionMatrix();
  }

  progress(f: number) {
    this.load = f;
  }

  /** The target rect: the part of the painting that is exactly the live view (screen aspect). */
  target() {
    const v = this.view();
    const a = v.width / v.height;
    const [sx, sy] = a >= AP ? [1, a / AP] : [AP / a, 1];
    return { sx, sy, w: PW / sx, h: PH / sy, cy: TOP - M.top - PH / 2 };
  }

  /** The live camera seen through the painting's wider frustum (the painting's aspect). */
  private paintCamera(liveCam: PerspectiveCamera): PerspectiveCamera {
    const { sy } = this.target();
    const cam = liveCam.clone();
    cam.fov = (2 * Math.atan(Math.tan((liveCam.fov * Math.PI) / 360) * sy) * 180) / Math.PI;
    cam.aspect = AP;
    cam.updateProjectionMatrix();
    return cam;
  }

  private target4x(): WebGLRenderTarget {
    this.msaa ??= new WebGLRenderTarget(PAINT_W, PAINT_H, { samples: 4 });
    return this.msaa;
  }

  /**
   * Compiles the world's programs for drawing into the painting (a render target's programs differ from the
   * screen's), in parallel where the GPU can: awaited before `paint`, so painting never compiles on the main thread.
   */
  compileFor(scene: Scene, liveCam: PerspectiveCamera): Promise<void> {
    this.r.setRenderTarget(this.target4x());
    const done = this.r.compileAsync(scene, this.paintCamera(liveCam));
    this.r.setRenderTarget(null);
    return done.then(() => undefined);
  }

  /**
   * Paint the scroll: the live view at the foot through a wider frustum (on the GPU: drawn into the
   * multisampled target, copied into the mipmapped painting), then, the first time, the name and seal.
   */
  paint(scene: Scene, liveCam: PerspectiveCamera, revealR: number) {
    const v = this.view();
    const { sx, sy } = this.target();
    const cam = this.paintCamera(liveCam);
    const keep = { res: shared.uRes.value.clone(), pp: shared.uPaperPx.value, rr: shared.uRevealR.value };
    shared.uRes.value.set(v.width * sx, v.height * sy);
    shared.uPaperPx.value = keep.pp * ((v.height * this.r.getPixelRatio() * sy) / PAINT_H);
    shared.uRevealR.value = revealR;
    const rt = this.target4x();
    this.r.setRenderTarget(rt);
    this.r.render(scene, cam);
    this.copy.mat.uniforms.uSrc.value = rt.texture;
    this.r.setRenderTarget(this.painting);
    this.r.render(this.copy.scene, this.copy.cam);
    this.r.setRenderTarget(null);
    this.copy.mat.uniforms.uSrc.value = null;
    // The multisampled target (~70 MB on the GPU) only lives while painting.
    rt.dispose();
    this.msaa = null;
    shared.uRes.value.copy(keep.res);
    shared.uPaperPx.value = keep.pp;
    shared.uRevealR.value = keep.rr;
    this.painting.texture.anisotropy = 8;
    this.u.uPaint.value = this.painting.texture;
    if (!this.painted) {
      // the name, brushed in the lower left, and the seal beside it
      const o = document.createElement('canvas');
      o.width = PAINT_W;
      o.height = PAINT_H;
      const og = o.getContext('2d')!;
      reseed(29);
      brushedName(og, 'Jesús García', PAINT_W * 0.08, PAINT_H * 0.925, 64);
      seal(og, PAINT_W * 0.08 + 470, PAINT_H * 0.925 - 58, 66);
      const ot = new CanvasTexture(o);
      ot.colorSpace = NoColorSpace;
      this.u.uOverlay.value = ot;
      this.owned.push(ot);
    }
    this.painted = true;
  }

  /** The scroll and the push: `push` 0 (the whole scroll) .. 1 (the live view's part of the painting fills the view). */
  render(push: number, dt: number) {
    this.open = unrollStep(this.open, { load: this.load, painted: this.painted, reduced: this.reduced, dt });
    this.u.uOpen.value = this.open;
    if (this.painted) this.inkIn = Math.min(1, this.reduced ? 1 : this.inkIn + dt / INK_IN_S);
    this.u.uInkIn.value = this.inkIn;
    this.roller.position.set(0, TOP - this.open * MH - 0.03, 0.03);
    // the push: from the whole scroll to the target rect filling the screen
    const T = this.target();
    const fov = (this.cam.fov * Math.PI) / 180;
    const fitAll = Math.max((MH + 0.5) / 2 / Math.tan(fov / 2), (MW + 0.4) / 2 / (Math.tan(fov / 2) * this.cam.aspect));
    const near = T.h / 2 / Math.tan(fov / 2);
    const e = push * push * (3 - 2 * push);
    const z = fitAll * Math.pow(near / fitAll, e) + 0.004;
    const cy = MathUtils.lerp(0, T.cy, Math.min(1, e * 1.4));
    this.cam.position.set(0, cy, z);
    this.cam.lookAt(0, cy, 0);
    this.u.uOverlayAmt.value = 1 - MathUtils.smoothstep(push, 0.55, 0.85);
    this.r.render(this.scene, this.cam);
  }

  dispose() {
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as Material).dispose();
    });
    for (const t of this.owned) t.dispose();
    this.painting.dispose();
    this.msaa?.dispose();
    this.copy.scene.traverse((o) => (o as Mesh).isMesh && (o as Mesh).geometry.dispose());
    this.copy.mat.dispose();
  }
}
