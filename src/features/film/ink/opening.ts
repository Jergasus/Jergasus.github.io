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
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  LatheGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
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
  WebGLRenderTarget,
  type Material,
  type WebGLRenderer,
} from 'three';
import { shared } from './materials';
import { dampSpring, type Spring } from '../progress';
import { brushedName, reseed, seal } from './textures';

/** The view the opening draws into (CSS px). */
export interface View {
  width: number;
  height: number;
}

/**
 * How far the scroll has unrolled next frame (0..1): never ahead of the load (it waits at 92 % for the
 * painting), easing to 1 as soon as the world is in; open at once under reduced motion. On a critically damped spring
 * (Task 6c, motion audit 15: a first-order lag jumped to full speed at each file loaded, so it unrolled in surges),
 * which never passes the furthest goal it was given. Fills `s` in place. Pure.
 */
export function unrollStep(s: Spring, { load, painted, reduced, dt }: { load: number; painted: boolean; reduced: boolean; dt: number }): number {
  if (reduced) {
    s.x = 1;
    s.v = 0;
    return 1;
  }
  const goal = painted ? 1 : Math.min(0.92, 0.1 + 0.82 * load);
  dampSpring(s, goal, painted ? 12 : 4, dt);
  if (painted && s.x > 0.995) {
    s.x = 1;
    s.v = 0;
  }
  return s.x;
}

/** The live view's part of the painting, for a view: its scale either way, its size and its centre (world units). */
export function targetRect(v: View): { sx: number; sy: number; w: number; h: number; cy: number } {
  const a = v.width / v.height;
  const [sx, sy] = a >= AP ? [1, a / AP] : [AP / a, 1];
  const h = PH / sy;
  return { sx, sy, w: PW / sx, h, cy: TOP - M.top - SKY * (PH - h) - h / 2 };
}

/** The slide up to the painting's live view is done by this share of the zoom (in log scale). */
const SLIDE_BY = 1 / 1.4;

/**
 * The push's camera at push p (0 the whole scroll .. 1 the live view filling the view), for a view and a vertical fov
 * (deg): its distance from the scroll (z) and its height (cy, it looks straight at it). The zoom is log-linear in the
 * eased share (pushEase, ending at `endRate`); the slide up to the live view eases in and out over the zoom's first
 * SLIDE_BY (Task 6c fix round 1, I3: it was clamped, stopping dead within 4 px of scroll). Pure.
 */
export function pushCamera(p: number, endRate: number, v: View, fovDeg: number): { z: number; cy: number; e: number } {
  const T = targetRect(v);
  const fov = (fovDeg * Math.PI) / 180;
  // the whole scroll in view, the cord and its nail included (headroom above), the roller below
  const fitAll = Math.max(FRAME.half / Math.tan(fov / 2), (MW + 0.4) / 2 / (Math.tan(fov / 2) * (v.width / v.height)));
  const near = T.h / 2 / Math.tan(fov / 2);
  const e = pushEase(p, endRate / Math.log(fitAll / near));
  const z = fitAll * Math.pow(near / fitAll, e) + 0.004;
  const k = Math.min(1, e / SLIDE_BY);
  const cy = FRAME.cy + (T.cy - FRAME.cy) * k * k * (3 - 2 * k);
  return { z, cy, e };
}

/**
 * The push's share of its zoom (in log scale) at push p: from rest, ending with slope `end` (0 a smoothstep; 1 the
 * mean rate) so the view still grows as the 3D world takes over. A cubic, monotone for end in 0..3. Pure.
 */
export function pushEase(p: number, end: number): number {
  const s = Math.max(0, Math.min(2.5, Number.isFinite(end) ? end : 0));
  return (3 - s) * p * p + (s - 2) * p * p * p;
}

/** How long the painting takes to soak into the paper once it is in (s): none under reduced motion. */
export const INK_IN_S = 0.6;

const AP = 0.5;               // the painting's aspect (width / height)
const PW = 1, PH = PW / AP;   // the painting, world units
const M = { top: 0.5, bottom: 0.24, side: 0.11 };   // the silk mounting around it
const MW = PW + 2 * M.side, MH = PH + M.top + M.bottom;
const TOP = MH / 2;            // the top roller's line
const PAINT_W = 1024, PAINT_H = 2048;   // the painting's pixels
/**
 * Where the live view sits in a painting taller than it (a wide view: the painting is the view and more sky
 * above and ground below): the share of the extra height that goes above it (Task 5d: more sky for the peaks,
 * the bough and the inscription, less paving).
 */
const SKY = 0.64;
/** The ways to paint, in order: multisampled at full size, then plain, then plain at half size (painting black). */
const PAINT_WAYS = [
  { samples: 4, scale: 1 },
  { samples: 0, scale: 1 },
  { samples: 0, scale: 0.5 },
] as const;
/** Where the pool of light on the wall is brightest (world y): just above the scroll's top. */
const LIGHT_Y = TOP + 0.2;
/** The nail the cord hangs from (world y, above the top roller). */
const NAIL_Y = TOP + 0.36;
/**
 * The opening's whole-scroll view: from just under the roller to a little above the nail (review 5d, m6: the cord
 * and its nail in view on a wide screen), its centre and half height (world units). The CSS wall the canvas
 * replaces (globals.css .film-canvas) is drawn in the same units: keep them in step.
 */
const FRAME = (() => {
  const top = NAIL_Y + 0.1, bottom = TOP - MH - 0.12;
  return { cy: (top + bottom) / 2, half: (top - bottom) / 2 + 0.06 };
})();

/** The wall's plaster: a soft mottle and faint trowel sweeps (value noise, 0..1). */
const PLASTER = /* glsl */ `
  float ph(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float pn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ph(i), ph(i + vec2(1, 0)), f.x), mix(ph(i + vec2(0, 1)), ph(i + vec2(1, 1)), f.x), f.y); }
  float plaster(vec2 p){
    float m = pn(p * 3.0) * 0.5 + pn(p * 9.0) * 0.3 + pn(p * 31.0) * 0.2;
    float sweep = pn(vec2(p.x * 1.4 + p.y * 0.9, p.y * 7.0 - p.x * 2.0));
    return m * 0.75 + smoothstep(0.55, 0.85, sweep) * 0.25;
  }`;

/**
 * The mounting's silks (q in world units on the scroll): an indigo twill with a gold-thread kikko lattice and
 * small four-petal flowers, and a gold brocade with a small diamond figure. The thread-fine weave fades out by
 * its size on screen (fwidth), so it never shimmers far off and shows up close.
 */
const WEAVE = /* glsl */ `
  float wh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  // threads: warp and weft, a twill's diagonal floats, each thread a little uneven
  float weave(vec2 q, float pitch){
    vec2 t = q / pitch;
    vec2 cell = floor(t), f = fract(t);
    float over = mod(cell.x + cell.y, 4.0) < 2.0 ? 1.0 : 0.0;          // 2/2 twill
    float warp = sin(f.x * 3.14159), weft = sin(f.y * 3.14159);
    float th = mix(weft, warp, over) * (0.85 + 0.3 * wh(over > 0.5 ? vec2(cell.x, 0.0) : vec2(0.0, cell.y)));
    float fw = fwidth(t.x) + fwidth(t.y);
    return mix(th, 0.62, smoothstep(0.35, 0.9, fw));                    // far off: the average sheen
  }
  vec3 indigoBrocade(vec2 q){
    vec3 ground = vec3(0.085, 0.1, 0.165) * (0.78 + 0.32 * weave(q, 0.0016));
    // the kikko lattice: hexagons ~5 cm across, outlined in a gold thread, a flower at each heart
    vec2 p = q / 0.066;
    const vec2 r = vec2(1.0, 1.7320508);
    vec2 a = mod(p, r) - r * 0.5, b = mod(p - r * 0.5, r) - r * 0.5;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    vec2 ag = abs(g);
    float hd = max(dot(ag, normalize(r)), ag.x);                            // 0.5 on the hexagon's edge
    float aa = fwidth(hd) * 1.2 + 0.004;
    float line = 1.0 - smoothstep(0.018, 0.018 + aa, abs(hd - 0.5));
    float ang = atan(g.y, g.x), rr = length(g);
    float petal = 0.11 * (0.55 + 0.45 * abs(cos(2.0 * ang)));
    float flower = 1.0 - smoothstep(petal - aa, petal + aa, rr);
    float heart = 1.0 - smoothstep(0.025, 0.025 + aa, rr);
    // the figure is woven tone on tone: a muted gold that sits in the indigo, not on it
    vec3 gold = vec3(0.42, 0.33, 0.18) * (0.7 + 0.45 * weave(q.yx, 0.0011));
    vec3 c = mix(ground, gold, max(line * 0.8, flower * 0.55));
    return mix(c, vec3(0.42, 0.14, 0.09) * (0.8 + 0.3 * weave(q, 0.0011)), heart * 0.8);   // a vermilion heart
  }
  vec3 goldBrocade(vec2 q){
    vec3 c = vec3(0.54, 0.41, 0.19) * (0.72 + 0.42 * weave(q, 0.0013));
    // a small figure of linked diamonds in a darker, browner thread
    vec2 p = q / 0.018;
    vec2 f = fract(p) - 0.5;
    float dmd = abs(f.x) + abs(f.y);
    float aa = fwidth(dmd) + 0.01;
    float ring = 1.0 - smoothstep(0.06, 0.06 + aa, abs(dmd - 0.32));
    return mix(c, vec3(0.34, 0.22, 0.1), ring * 0.55);
  }`;

export class Opening {
  readonly scene = new Scene();
  readonly cam: PerspectiveCamera;
  /** How far unrolled (0..1), how much of the painting has soaked in (0..1), the load's share in (0..1). */
  open: number;
  /** The unroll's spring (unrollStep): where it is and how fast it goes. */
  private unroll: Spring = { x: 0, v: 0 };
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
  /**
   * How the last painting went, every way tried in order (samples x scale): `ok`, `unread` (no readback), `black` or
   * `fb:<status>` (its framebuffer incomplete), with the GL errors of a failed way, then `washi` if none came out.
   * E.g. `4x1 fb:0x8cd6 gl:0 > 0x1 ok`. Shown on the film's canvas root ([data-film-canvas] data-paint) so a real failing load tells its cause.
   */
  trail = '';
  /** The paint under way (a newer one supersedes it). */
  private gen = 0;
  /** Disposed: a paint that was under way never resumes. */
  private disposed = false;

  constructor(renderer: WebGLRenderer, paperCanvas: HTMLCanvasElement, { reduced, view }: { reduced: boolean; view: () => View }) {
    this.r = renderer;
    this.reduced = reduced;
    this.view = view;
    this.scene.background = new Color(0.075, 0.062, 0.055);
    const v = view();
    this.cam = new PerspectiveCamera(30, v.width / v.height, 0.01, 50);
    this.open = reduced ? 1 : 0.0;
    this.unroll.x = this.open;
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
      uLit: { value: 1 },
    };
    // the wall: warm dark plaster, a soft pool of light falling from above onto the scroll, and the scroll's
    // own soft shadow, as long as it has unrolled
    const wall = new Mesh(new PlaneGeometry(20, 20), new ShaderMaterial({
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uOpen; varying vec2 vP;
        ${PLASTER}
        void main(){
          // the pool: brightest just above the scroll's top, falling off down and to the sides
          vec2 d = (vP - vec2(0.0, ${LIGHT_Y.toFixed(3)})) * vec2(0.52, 0.3);
          float l = exp(-dot(d, d) * 1.6) * (0.75 + 0.25 * smoothstep(-2.0, 1.5, vP.y));
          float n = plaster(vP);
          vec3 c = (vec3(0.066, 0.053, 0.045) + vec3(0.135, 0.1, 0.068) * l) * (0.9 + 0.2 * n);
          // the scroll's shadow: soft, a little below and right of it, as long as it hangs
          float len = uOpen * ${MH.toFixed(3)};
          vec2 h = vec2(${(MW / 2 + 0.02).toFixed(3)}, len / 2.0 + 0.02);
          vec2 q = abs(vP - vec2(0.035, ${TOP.toFixed(3)} - len / 2.0 - 0.06)) - h;
          float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
          float shadow = 1.0 - smoothstep(-0.05, 0.22, sd);
          gl_FragColor = vec4(c * (1.0 - 0.55 * shadow), 1.0);
        }`,
      uniforms: this.u,
    }));
    wall.position.z = -0.08;
    this.scene.add(wall);
    // the mounting and the painting: strips that come off the bottom roller, curling into it
    const strip = (w: number, h: number, y0: number, frag: string, z: number, x = 0) => {
      const g = new PlaneGeometry(w, h, 1, 120).translate(x, y0 - h / 2, z);
      const m = new Mesh(g, new ShaderMaterial({
        uniforms: this.u,
        vertexShader: `uniform float uOpen, uTop, uLen, uCurl; varying vec2 vUv; varying float vCurl, vY;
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
            vY = p.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: frag,
      }));
      this.scene.add(m);
      return m;
    };
    // the light from above on the silk: brighter at the top, a little dimmer toward the roller
    const LIT = `uniform float uLit; float lit(float y){ return mix(1.0, 0.84 + 0.24 * smoothstep(${(TOP - MH).toFixed(3)}, ${(TOP + 0.1).toFixed(3)}, y), uLit); }`;
    // silk mounting: an indigo brocade, a twill ground with a gold-thread tortoiseshell (kikko) figure, each cell
    // holding a small four-petal flower; gold brocade bands (ichimonji) above and below the painting
    strip(MW, MH, TOP, `uniform float uOpen; varying vec2 vUv; varying float vCurl, vY;
      ${WEAVE}
      ${LIT}
      void main(){
        vec2 q = vUv * vec2(${MW.toFixed(3)}, ${MH.toFixed(3)});
        float y = (1.0 - vUv.y) * ${MH.toFixed(3)};
        float band = step(${(M.top - 0.09).toFixed(3)}, y) * step(y, ${(M.top - 0.02).toFixed(3)})
                   + step(${(M.top + PH + 0.02).toFixed(3)}, y) * step(y, ${(M.top + PH + 0.07).toFixed(3)});
        vec3 c = band > 0.5 ? goldBrocade(q) : indigoBrocade(q);
        // a fine darker seam where the silks meet
        float seam = min(min(abs(y - ${(M.top - 0.09).toFixed(3)}), abs(y - ${(M.top - 0.02).toFixed(3)})), min(abs(y - ${(M.top + PH + 0.02).toFixed(3)}), abs(y - ${(M.top + PH + 0.07).toFixed(3)})));
        c *= 0.7 + 0.3 * smoothstep(0.0, 0.0025, seam);
        c *= 1.0 - 0.35 * vCurl;
        gl_FragColor = vec4(c * lit(vY), 1.0);
      }`, 0);
    // the two hanging strips (futai) over the upper mounting, gold brocade, their ends turned in
    for (const x of [-MW * 0.24, MW * 0.24]) {
      strip(0.052, M.top - 0.1, TOP, `varying vec2 vUv; varying float vCurl, vY;
        ${WEAVE}
        ${LIT}
        void main(){
          vec2 q = vUv * vec2(0.052, ${(M.top - 0.1).toFixed(3)}) + vec2(${x.toFixed(3)}, 0.0);
          vec3 c = goldBrocade(q);
          float edge = min(vUv.x, 1.0 - vUv.x) * 0.052;
          c *= 0.62 + 0.38 * smoothstep(0.0, 0.004, edge);              // the folded edges, a hair darker
          c *= 0.8 + 0.2 * smoothstep(0.0, 0.03, vUv.y * ${(M.top - 0.1).toFixed(3)});
          gl_FragColor = vec4(c * (1.0 - 0.35 * vCurl) * lit(vY), 1.0);
        }`, 0.006, x);
    }
    // the painting on washi: fibres, a hair of thickness at the edge, the ink soaking in; the light from above
    // eases off as the push nears the view (the painting is then the live view, colour for colour)
    strip(PW, PH, TOP - M.top, `uniform sampler2D uPaint, uWashi, uOverlay; uniform float uInkIn, uOverlayAmt;
      varying vec2 vUv; varying float vCurl, vY;
      ${LIT}
      void main(){
        vec3 w = texture2D(uWashi, vUv * vec2(1.6, 3.2)).rgb;
        vec3 paint = texture2D(uPaint, vUv).rgb;
        vec3 c = mix(w, paint, uInkIn);
        vec4 o = texture2D(uOverlay, vUv);
        c = mix(c, o.rgb, o.a * uOverlayAmt * uInkIn);
        float edge = min(min(vUv.x, 1.0 - vUv.x) * ${PW.toFixed(2)}, min(vUv.y, 1.0 - vUv.y) * ${PH.toFixed(2)});
        c *= 0.9 + 0.1 * smoothstep(0.0, 0.006, edge);
        c *= 1.0 - 0.3 * vCurl;
        gl_FragColor = vec4(c * lit(vY), 1.0);
      }`, 0.004);
    // the rollers: a slim top bar (hasso) and the weighted bottom roller (jiku) with its turned bone knobs
    const wood = (tone: string, spec = 0.25, grainK = 90) => new ShaderMaterial({
      vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vN; varying vec3 vP;
        void main(){
          vec3 L = normalize(vec3(-0.2, 0.9, 0.5));
          vec3 N = normalize(vN);
          float d = max(dot(N, L), 0.0);
          float grain = 0.5 + 0.5 * sin(vP.x * ${grainK.toFixed(1)} + sin(vP.x * 7.0 + vP.y * 40.0) * 2.0);
          vec3 base = vec3(${tone}) * (0.85 + 0.15 * grain);
          float spec = pow(max(dot(reflect(-L, N), vec3(0, 0, 1)), 0.0), 24.0) * ${spec.toFixed(2)};
          gl_FragColor = vec4(base * (0.3 + 0.8 * d) + spec, 1.0);
        }`,
    });
    const top = new Mesh(new BoxGeometry(MW + 0.03, 0.03, 0.026), wood('0.2, 0.12, 0.07'));
    top.position.set(0, TOP + 0.015, 0.011);
    this.scene.add(top);
    // the hanging cord: from the top bar's two eyes up to a nail, a slight sag in each run
    const nail = new Vector3(0, NAIL_Y, 0.0);
    const cordPath = new CatmullRomCurve3([
      new Vector3(-MW * 0.33, TOP + 0.03, 0.006), new Vector3(-MW * 0.17, TOP + 0.19, 0.004), nail,
      new Vector3(MW * 0.17, TOP + 0.19, 0.004), new Vector3(MW * 0.33, TOP + 0.03, 0.006),
    ], false, 'centripetal', 0.2);
    this.scene.add(new Mesh(new TubeGeometry(cordPath, 64, 0.0045, 6, false), wood('0.52, 0.4, 0.24', 0.15, 600)));
    const head = new Mesh(new CylinderGeometry(0.012, 0.012, 0.012, 16).rotateX(Math.PI / 2), wood('0.12, 0.1, 0.09', 0.5, 1));
    head.position.copy(nail).add(new Vector3(0, 0.004, 0.006));
    this.scene.add(head);
    const rod = new Mesh(new CylinderGeometry(0.028, 0.028, MW + 0.02, 24).rotateZ(Math.PI / 2), wood('0.17, 0.1, 0.06'));
    this.roller.add(rod);
    // the knobs (jiku-saki): turned, a collar, a swell and a rounded end
    const prof = [[0, 0], [0.034, 0], [0.036, 0.006], [0.03, 0.012], [0.038, 0.024], [0.041, 0.04], [0.036, 0.056], [0.022, 0.066], [0, 0.07]]
      .map(([r, y]) => new Vector2(r, y));
    for (const s of [-1, 1]) {
      const knob = new Mesh(new LatheGeometry(prof, 28).rotateZ((-s * Math.PI) / 2), wood('0.66, 0.58, 0.45', 0.35, 30));
      knob.position.x = s * (MW / 2 + 0.008);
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
    return targetRect(this.view());
  }

  /** The live camera seen through the painting's wider frustum (the painting's aspect). */
  private paintCamera(liveCam: PerspectiveCamera): PerspectiveCamera {
    const { sy } = this.target();
    const cam = liveCam.clone();
    cam.fov = (2 * Math.atan(Math.tan((liveCam.fov * Math.PI) / 360) * sy) * 180) / Math.PI;
    cam.aspect = AP;
    cam.updateProjectionMatrix();
    // the live view's band, SKY of the extra height above it: an off-centre frustum (the same lines, moved)
    const t = Math.tan((liveCam.fov * Math.PI) / 360);
    const top = t * (1 + 2 * SKY * (sy - 1));
    const bottom = -t * (1 + 2 * (1 - SKY) * (sy - 1));
    const half = ((top - bottom) * AP) / 2;
    const n = cam.near;
    cam.projectionMatrix.makePerspective(-half * n, half * n, top * n, bottom * n, n, cam.far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    return cam;
  }

  /** A small target of the painting's kind: its programs compile for it (they do not depend on its size or samples). */
  private target4x(): WebGLRenderTarget {
    this.msaa ??= new WebGLRenderTarget(8, 16, { samples: 4 });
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
   * Paint the scroll: the live view at the foot through a wider frustum (on the GPU: drawn into a target, copied into
   * the mipmapped painting), then, the first time, the name and seal.
   *
   * The 4x multisampled target is ~64 MB: on a busy GPU its storage can fail to allocate, the framebuffer is then
   * incomplete, every draw into it is dropped and the painting would stay black for the whole visit (the black
   * painting, Task 5d). So each way's framebuffer is checked before drawing, and the painting after: a few of its pixels
   * read back without blocking (the GPU's fence polled, never a stall on the main thread). Failing either, it is
   * painted again without multisampling, then at half size; if every way failed the scroll shows its plain washi.
   * Resolves (once the verdict is in) with whether a painting is on the scroll; `trail` tells how it went. A newer
   * paint (a resize) supersedes one under way.
   */
  async paint(scene: Scene, liveCam: PerspectiveCamera, revealR: number): Promise<boolean> {
    if (this.disposed) return false;
    const gen = ++this.gen;
    const v = this.view();
    const { sx, sy } = this.target();
    const cam = this.paintCamera(liveCam);
    const gl = this.r.getContext();
    /** Draws one way into the painting; returns its framebuffer's status. The shared uniforms only change meanwhile. */
    const draw = (samples: number, scale: number) => {
      const keep = { res: shared.uRes.value.clone(), pp: shared.uPaperPx.value, rr: shared.uRevealR.value };
      shared.uRes.value.set(v.width * sx, v.height * sy);
      shared.uRevealR.value = revealR;
      shared.uPaperPx.value = keep.pp * ((v.height * this.r.getPixelRatio() * sy) / (PAINT_H * scale));
      const rt = new WebGLRenderTarget(PAINT_W * scale, PAINT_H * scale, { samples });
      // (a throw mid-draw must not leave the renderer drawing into a dead target, or the world's uniforms changed:
      // Task 6d, item 16)
      try {
        this.r.setRenderTarget(rt);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        if (status === gl.FRAMEBUFFER_COMPLETE) {
          this.r.render(scene, cam);
          this.copy.mat.uniforms.uSrc.value = rt.texture;
          this.r.setRenderTarget(this.painting);
          this.r.render(this.copy.scene, this.copy.cam);
        }
        return status;
      } finally {
        this.copy.mat.uniforms.uSrc.value = null;
        this.r.setRenderTarget(null);
        // the drawing target only lives while painting
        rt.dispose();
        shared.uRes.value.copy(keep.res);
        shared.uPaperPx.value = keep.pp;
        shared.uRevealR.value = keep.rr;
      }
    };
    /** The GL errors raised so far (read only when a way failed: reading them costs a round trip). */
    const errors = () => {
      const out: string[] = [];
      for (let e = gl.getError(), n = 0; e !== gl.NO_ERROR && n < 8; e = gl.getError(), n++) out.push(`0x${e.toString(16)}`);
      return out.join('+') || '0';
    };
    const trail: string[] = [];
    let ok = false;
    for (const { samples, scale } of PAINT_WAYS) {
      const way = `${samples}x${scale}`;
      const status = draw(samples, scale);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        trail.push(`${way} fb:0x${status.toString(16)} gl:${errors()}`);
        continue;
      }
      const seen = await this.paperBright();
      if (gen !== this.gen) return false;
      if (seen !== false) {
        trail.push(`${way} ${seen ? 'ok' : 'unread'}`);
        ok = true;
        break;
      }
      trail.push(`${way} black gl:${errors()}`);
    }
    this.msaa?.dispose();
    this.msaa = null;
    this.trail = ok ? trail.join(' > ') : [...trail, 'washi'].join(' > ');
    this.painting.texture.anisotropy = 8;
    // a painting on the scroll, or (every way failed) its plain washi: never a black one
    this.u.uPaint.value = ok ? this.painting.texture : this.u.uWashi.value;
    if (!this.painted) {
      // the inscription: the name brushed in two lines in the empty sky at the top left (never on the path),
      // the red seal under it, as a painter signs a hanging scroll
      const o = document.createElement('canvas');
      o.width = PAINT_W;
      o.height = PAINT_H;
      const og = o.getContext('2d')!;
      reseed(29);
      const [nx, ny, px] = [PAINT_W * 0.085, PAINT_H * 0.075, 96];
      brushedName(og, 'Jesús', nx, ny, px);
      brushedName(og, 'García', nx + px * 0.42, ny + px * 1.12, px);
      seal(og, nx + px * 0.55, ny + px * 1.62, 76);
      const ot = new CanvasTexture(o);
      ot.colorSpace = NoColorSpace;
      this.u.uOverlay.value = ot;
      this.owned.push(ot);
    }
    this.painted = true;
    return ok;
  }

  /**
   * Whether the painting came out: five of its pixels read back asynchronously (the copies queued now, read once the
   * GPU's fence has passed), at least two paper-bright. `null` if they could not be read (then it is trusted).
   */
  private async paperBright(): Promise<boolean | null> {
    const at = [[0.5, 0.92], [0.12, 0.6], [0.88, 0.6], [0.5, 0.35], [0.3, 0.08]] as const;
    try {
      const px = await Promise.all(
        at.map(([u, w]) => this.r.readRenderTargetPixelsAsync(this.painting, Math.floor(u * PAINT_W), Math.floor(w * PAINT_H), 1, 1, new Uint8Array(4))),
      );
      return px.filter((p) => 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] > 80).length >= 2;
    } catch {
      return null;
    }
  }

  /**
   * The scroll and the push: `push` 0 (the whole scroll) .. 1 (the live view's part of the painting fills the view).
   * `endRate`: how fast the view should still be growing as the push ends (d ln(size) per unit of push: the climb's
   * first rate, InkPath.handover), so the hand-over to the 3D world never stops (Task 6c, motion audit 6).
   */
  render(push: number, dt: number, endRate = 0) {
    this.open = unrollStep(this.unroll, { load: this.load, painted: this.painted, reduced: this.reduced, dt });
    this.u.uOpen.value = this.open;
    if (this.painted) this.inkIn = Math.min(1, this.reduced ? 1 : this.inkIn + dt / INK_IN_S);
    this.u.uInkIn.value = this.inkIn;
    this.roller.position.set(0, TOP - this.open * MH - 0.03, 0.03);
    // the push: from the whole scroll to the target rect filling the screen (pushCamera)
    const pc = pushCamera(push, endRate, this.view(), this.cam.fov);
    this.cam.position.set(0, pc.cy, pc.z);
    this.cam.lookAt(0, pc.cy, 0);
    this.u.uOverlayAmt.value = 1 - MathUtils.smoothstep(push, 0.55, 0.85);
    this.u.uLit.value = 1 - MathUtils.smoothstep(push, 0.45, 0.85);
    this.r.render(this.scene, this.cam);
  }

  dispose() {
    // a paint still under way (its readback pending) stops where it is: nothing drawn or made after disposal
    this.gen++;
    this.disposed = true;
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
