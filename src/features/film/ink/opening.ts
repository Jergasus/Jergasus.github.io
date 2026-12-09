/*
 * The opening (spec §8i), ported from the approved spike (art/realtime/ink/opening.js): a kakejiku on a
 * plaster wall (Task 8: an object of sumi-black silk with vermilion strips, a half-round top rod, a thick roller
 * with lacquered knobs, its shadow cast on the wall, settling on its nail). It is the loader: it unrolls downward while the world loads, never ahead of the load and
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
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  LatheGeometry,
  TorusGeometry,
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
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
  const fitAll = Math.max(FRAME.half / Math.tan(fov / 2), FRAME_W / 2 / (Math.tan(fov / 2) * (v.width / v.height)));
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
const TOP = MH / 2;            // the top rod's line
const PAINT_W = 1024, PAINT_H = 2048;   // the painting's pixels
/**
 * Where the live view sits in a painting taller than it (a wide view: the painting is the view and more sky
 * above and ground below): the share of the extra height that goes above it (Task 5d: more sky for the peaks
 * and the inscription, less paving).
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
/** The nail the cord hangs from (world y, above the top rod). */
const NAIL_Y = TOP + 0.28;
/** The top rod (hasso): a slim half-round, the cloth wrapped over it (radius, world units). */
const ROD_R = 0.022;
/** The bottom roller (jikugi): its radius, how far in front of the cloth its axis runs, below the cloth's end. */
const ROLL = { r: 0.04, z: 0.03, drop: 0.032 };
/** The room under the roller for the scroll cue (the brushed arrow, .film-cue in globals.css), world units. */
const CUE = { gap: 0.04, h: 0.2 };
/**
 * The opening's whole-scroll view: from the cue's room under the roller to a little above the nail (review 5d, m6: the
 * cord and its nail in view on a wide screen), its centre and half height (world units). Task 8: the cue under the
 * roller, no longer drawn over it. The CSS wall and cue (globals.css .film-canvas, .film-cue) are drawn in the same
 * units: `wallCss` gives their numbers, a test keeps the stylesheet in step.
 */
const FRAME = (() => {
  const top = NAIL_Y + 0.12, bottom = TOP - MH - ROLL.drop - ROLL.r - CUE.gap - CUE.h - 0.03;
  return { cy: (top + bottom) / 2, half: (top - bottom) / 2 };
})();
/** The whole scroll's width in view (the knobs and a margin): the frame on a narrow view. */
const FRAME_W = MW + 0.4;

/**
 * The wall (Task 8): a warm plaster, lighter than the scroll's black silk so its silhouette reads at once, with a pool of
 * light falling from just above the scroll's top. Its colour at a point: (BASE + POOL × light) × the plaster's mottle,
 * the light exp(-|d|² × 1.6), d its offset from the pool's heart scaled by FALL.
 */
const WALL = { base: [0.118, 0.096, 0.078], pool: [0.235, 0.18, 0.125], fall: [0.52, 0.3] } as const;

/**
 * The numbers the stylesheet draws the opening with before the scene's first frame, and the cue under the roller (CSS
 * lengths; the scene's unit is `unit`: the frame's height fills the view, or its width on a narrow one). Pure.
 */
export function wallCss() {
  const r = (x: number, d = 2) => Number(x.toFixed(d));
  const rgb = (l: number) => WALL.base.map((b, i) => Math.round((b + WALL.pool[i] * l) * 255)).join(' ');
  // the gradient's ellipse: where the light has fallen to its 100 % stop (a fiftieth of its peak: the plain wall), across and up/down
  const reach = Math.sqrt(Math.log(50) / 1.6);
  const rx = reach / WALL.fall[0], ry = reach / WALL.fall[1];
  return {
    unit: `min(${r(100 / (2 * FRAME.half))}lvh, ${r(100 / FRAME_W, 1)}vw)`,
    /** The pool's heart above the view's middle, and the gradient's radii (units). */
    light: r(LIGHT_Y - FRAME.cy),
    radii: [r(rx), r(ry)],
    stops: [0, 0.25, 0.5, 0.75, 1].map((f) => `rgb(${rgb(Math.exp(-1.6 * (f * reach) ** 2))}) ${f * 100}%`),
    edge: `rgb(${rgb(0)})`,
    /** The cue: its top under the view's middle and its height (units). */
    cueTop: r(FRAME.cy - (TOP - MH - ROLL.drop - ROLL.r - CUE.gap), 3),
    cueH: r(CUE.h, 3),
    /** Its top when it must rise (no room under the roller in what shows): just above the knobs, on the bottom silk. */
    cueAbove: r(rollerBox().top - 0.01 - CUE.h, 3),
  };
}

/** The knobs' reach (world units): their turned profile's widest radius, and how far each stands out past the roller. */
const KNOB = { r: 0.041 * (ROLL.r / 0.028), out: 0.07 * (ROLL.r / 0.028) };

/**
 * The bottom roller with its knobs as the opening frames it at rest (units below the view's middle: its top and bottom;
 * its half-width), the painting's foot, and the half-width of a narrow view (framed by the scroll's width). Pure.
 */
export function rollerBox() {
  const axis = TOP - MH - ROLL.drop;
  return {
    top: FRAME.cy - (axis + KNOB.r),
    bottom: FRAME.cy - (axis - KNOB.r),
    half: MW / 2 + 0.002 + KNOB.out,
    paintingBottom: FRAME.cy - (TOP - MH + M.bottom),
    narrowHalf: FRAME_W / 2,
  };
}

/** The arrival's settle (s): the scroll sways a hair about its nail once unrolled, still from this on. */
export const SWAY_S = 1.1;

/**
 * The hanging scroll's sway about its nail (rad) t s after it finished unrolling: a barely perceptible swing (the
 * roller's ~3 px at 1440 px) dying out in about a second, exactly 0 from SWAY_S on and under reduced motion. It is over
 * by time before any push (the film is ready only once the scroll hangs still: hangsStill), and exactly 0 at any push
 * (the painting's registration with the world is exact). Pure.
 */
export function swayAt(t: number, push: number, reduced: boolean): number {
  if (reduced || t <= 0 || t >= SWAY_S || push > 0) return 0;
  const end = 1 - (t / SWAY_S) ** 2;
  return 0.0042 * Math.exp(-t / 0.34) * Math.sin((2 * Math.PI * t) / 0.82) * end * end;
}

/** Whether the scroll hangs still: fully open, its arrival's sway over (at once under reduced motion). Pure. */
export function hangsStill(open: number, hung: number, reduced: boolean): boolean {
  return open === 1 && (reduced || hung >= SWAY_S);
}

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
 * The mounting's silks (q in world units on the scroll), Task 8: a warm sumi-black twill woven in a herringbone (its
 * diagonal turning every 12 mm: a figure only seen up close, tone on tone), and a vermilion silk for the two strips
 * (ichimonji) at the painting's head and foot. The thread-fine weave fades out by its size on screen (fwidth), so it
 * never shimmers far off and shows up close.
 */
const WEAVE = /* glsl */ `
  float wh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  // threads: warp and weft, a twill's diagonal floats (turning with dir), each thread a little uneven
  float weave(vec2 q, float pitch, float dir){
    vec2 t = q / pitch;
    vec2 cell = floor(t), f = fract(t);
    float over = mod(cell.x + dir * cell.y + 400.0, 4.0) < 2.0 ? 1.0 : 0.0;    // 2/2 twill
    float warp = sin(f.x * 3.14159), weft = sin(f.y * 3.14159);
    float th = mix(weft, warp, over) * (0.85 + 0.3 * wh(over > 0.5 ? vec2(cell.x, 0.0) : vec2(0.0, cell.y)));
    float fw = fwidth(t.x) + fwidth(t.y);
    return mix(th, 0.62, smoothstep(0.35, 0.9, fw));                    // far off: the average sheen
  }
  vec3 sumiSilk(vec2 q){
    // the herringbone: the twill's diagonal turns every 12 mm, each band catching the light a hair differently
    float b = q.x / 0.012;
    float band = mod(floor(b), 2.0);
    float near = 1.0 - smoothstep(0.15, 0.6, fwidth(b));               // only up close
    float w = weave(q, 0.0014, band > 0.5 ? 1.0 : -1.0);
    vec3 c = vec3(0.07, 0.061, 0.054) * (0.8 + 0.34 * w);
    return c * (1.0 + near * (band > 0.5 ? 0.05 : -0.04));
  }
  vec3 vermilionSilk(vec2 q){
    return vec3(0.62, 0.16, 0.085) * (0.8 + 0.3 * weave(q, 0.0011, 1.0));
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
  /** The whole hanging scroll, pivoting on its nail (its arrival's sway: swayAt). */
  private readonly hang = new Group();
  /** How long the scroll has hung fully open (s): the sway's clock. */
  private hung = 0;
  private stilled: () => void = () => undefined;
  /** Resolves once the scroll hangs still (hangsStill): the film reports ready no sooner, so no push meets its sway. */
  readonly still = new Promise<void>((done) => (this.stilled = done));
  /** The scroll's sway about its nail now (rad). */
  get sway() {
    return this.hang.rotation.z;
  }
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
    this.scene.background = new Color(...WALL.base);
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
    const f = (x: number) => x.toFixed(4);
    const v3 = (c: readonly number[]) => `vec3(${c.map(f).join(', ')})`;
    // the wall: warm plaster, a soft pool of light falling from above onto the scroll, and the scroll's own shadow:
    // close under the rod where the cloth touches, wider and softer toward the roller, where it hangs free (Task 8)
    const wall = new Mesh(new PlaneGeometry(20, 20), new ShaderMaterial({
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uOpen; varying vec2 vP;
        ${PLASTER}
        void main(){
          // the pool: brightest just above the scroll's top, falling off down and to the sides
          vec2 d = (vP - vec2(0.0, ${f(LIGHT_Y)})) * vec2(${f(WALL.fall[0])}, ${f(WALL.fall[1])});
          float l = exp(-dot(d, d) * 1.6) * (0.75 + 0.25 * smoothstep(-2.0, 1.5, vP.y));
          float n = plaster(vP);
          vec3 c = (${v3(WALL.base)} + ${v3(WALL.pool)} * l) * (0.9 + 0.2 * n);
          // the scroll's shadow, as far as it has unrolled (to the roller's foot), cast a little down and right
          float top = ${f(TOP + ROD_R)};
          float len = uOpen * ${f(MH)} + ${f(ROLL.drop + ROLL.r)};
          float k = clamp((top - vP.y) / len, 0.0, 1.0);          // 0 at the rod .. 1 at the roller
          float hw = ${f(MW / 2 + 0.004)} + 0.03 * k;
          float dx = abs(vP.x - (0.01 + 0.03 * k)) - hw - 0.03 * smoothstep(0.92, 1.0, k);   // the knobs reach wider
          float dy = max(vP.y - top, (top - len - 0.015 - 0.05 * k) - vP.y);
          float sd = length(max(vec2(dx, dy), 0.0)) + min(max(dx, dy), 0.0);
          float blur = 0.02 + 0.15 * k;
          float shadow = 1.0 - smoothstep(-0.3 * blur, blur, sd);
          gl_FragColor = vec4(c * (1.0 - 0.62 * shadow * (1.0 - 0.2 * k)), 1.0);
        }`,
      uniforms: this.u,
    }));
    wall.position.z = -0.08;
    this.scene.add(wall);
    // the nail, on the wall; the scroll hangs from it: all of it in one group that sways about the nail on arrival
    const nail = new Vector3(0, NAIL_Y, 0.0);
    this.hang.position.copy(nail);
    const body = new Group();
    body.position.y = -NAIL_Y;
    this.hang.add(body);
    this.scene.add(this.hang);
    /**
     * The mounting and the painting: strips that come off the bottom roller, curling into it, and down off the top
     * rod's front. The mount's long edges (`edges`, its half width) curl forward a hair and are not ruler lines.
     */
    const strip = (w: number, h: number, y0: number, frag: string, z: number, xs: readonly number[] = [0], edges = 0) => {
      // (one mesh however many strips: one draw call)
      const g = mergeGeometries(xs.map((x) => new PlaneGeometry(w, h, edges ? 24 : 1, 160).translate(x, y0 - h / 2, z)));
      const m = new Mesh(g, new ShaderMaterial({
        uniforms: this.u,
        vertexShader: `uniform float uOpen, uTop, uLen, uCurl; varying vec2 vUv; varying float vCurl, vY, vX;
          void main(){
            vUv = uv;
            vec3 p = position;
            float down = uTop - p.y;                 // distance down from the top rod
            float shown = uOpen * uLen;
            float past = down - shown;
            vCurl = 0.0;
            if (past > 0.0) { p.y = uTop - shown; p.z += ${f(ROLL.z + 0.005)}; vCurl = 1.0; }
            else {
              float c = smoothstep(uCurl, 0.0, -past);   // the soft curl onto the roller
              p.z += c * c * ${f(ROLL.z)};
              p.y += c * 0.004;
              vCurl = c;
              float t = smoothstep(${f(ROD_R * 2.5)}, 0.0, down);   // and down off the rod's front
              p.z += t * t * ${f(ROD_R * 0.9)};
            }
            ${edges ? `
            // the long edges: a forward curl of a few millimetres (none at the rod, which holds the cloth flat), and a
            // selvedge that is not a ruler line
            float e = ${f(edges)} - abs(p.x);
            float k = smoothstep(0.035, 0.0, e) * smoothstep(0.0, 0.5, down);
            p.z += k * k * 0.008;
            float j = sin(p.y * 41.0) * 0.6 + sin(p.y * 117.0 + 1.3) * 0.4;
            p.x += sign(p.x) * step(e, 0.001) * j * 0.0011;` : ''}
            vY = p.y;
            vX = p.x;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: frag,
      }));
      body.add(m);
      return m;
    };
    // the light from above on the silk: brighter at the top, a little dimmer toward the roller; and the faint lengthwise
    // folds of a hanging cloth (none at the rod), both easing off as the push nears the view (uLit)
    const LIT = `uniform float uLit;
      float lit(float y){ return mix(1.0, 0.84 + 0.24 * smoothstep(${f(TOP - MH)}, ${f(TOP + 0.1)}, y), uLit); }
      float folds(float x, float y, float amt){
        float a = smoothstep(${f(TOP)}, ${f(TOP - 0.7)}, y) * amt * uLit;
        return 1.0 + a * (0.05 * sin(x * 8.3 + 0.6) + 0.028 * sin(x * 21.0 + 2.1) + 0.012 * sin(x * 47.0 + 0.4));
      }
      float sheen(float x, float y){
        float a = smoothstep(${f(TOP + 0.02)}, ${f(TOP - 0.5)}, y) * (0.55 + 0.45 * smoothstep(${f(TOP - MH)}, ${f(TOP)}, y)) * uLit;
        float s = 0.5 + 0.5 * sin(x * 8.3 + 0.6 + 0.9 * sin(y * 1.7));
        float t = 0.5 + 0.5 * sin(x * 21.0 + 2.1 - 0.6 * sin(y * 2.3));
        return a * (0.55 * s * s * s + 0.3 * t * t * t * t);
      }`;
    const HEAD = M.top - 0.05, FOOT = M.top + PH + 0.034, FUTAI = { w: 0.05, len: M.top - 0.1, x: MW * 0.24 };
    // silk mounting: a sumi-black twill in a herringbone, the two vermilion strips (ichimonji) at the painting's head and
    // foot; the painting a paper's thickness above it, its soft shadow cast on the silk below and right of it
    strip(MW, MH, TOP, `uniform float uOpen; varying vec2 vUv; varying float vCurl, vY, vX;
      ${WEAVE}
      ${LIT}
      void main(){
        vec2 q = vUv * vec2(${f(MW)}, ${f(MH)});
        float y = (1.0 - vUv.y) * ${f(MH)};
        float x = vX;
        // (the ichimonji are as wide as the painting, as on a mounted scroll: the side borders run past them)
        bool red = abs(x) < ${f(PW / 2)} && ((y > ${f(HEAD)} && y < ${f(M.top)}) || (y > ${f(M.top + PH)} && y < ${f(FOOT)}));
        vec3 c = red ? vermilionSilk(q) : sumiSilk(q);
        // a fine darker seam where the silks meet
        float seam = abs(x) < ${f(PW / 2)} ? min(abs(y - ${f(HEAD)}), abs(y - ${f(FOOT)})) : 1.0;
        if (y > ${f(HEAD)} && y < ${f(FOOT)}) seam = min(seam, abs(abs(x) - ${f(PW / 2)}));
        c *= 0.68 + 0.32 * smoothstep(0.0, 0.0022, seam);
        // the selvedge: woven tighter and a hair lighter along each long edge, the edge itself in shade
        float e = ${f(MW / 2)} - abs(x);
        c *= 1.0 + 0.3 * smoothstep(0.0012, 0.0028, e) * (1.0 - smoothstep(0.005, 0.0075, e)) - 0.4 * (1.0 - smoothstep(0.0, 0.0016, e));
        // the painting's shadow on the silk (the light from above, a little left)
        vec2 pq = abs(vec2(x - 0.0035, y - ${f(M.top + PH / 2)} - 0.005)) - vec2(${f(PW / 2)}, ${f(PH / 2)});
        float ps = length(max(pq, 0.0)) + min(max(pq.x, pq.y), 0.0);
        c *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.008, ps));
        // the hanging strips' (futai) shadows on the upper silk
        float fx = abs(abs(x) - ${f(FUTAI.x)} - 0.004) - ${f(FUTAI.w / 2)};
        float fy = y - ${f(FUTAI.len)} - 0.004;
        float fs = length(max(vec2(fx, fy), 0.0)) + min(max(fx, fy), 0.0);
        c *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.007, fs));
        c *= 1.0 - 0.35 * vCurl;
        // the rod stands proud of the silk hanging from it: a soft shade just under it
        c *= 1.0 - 0.4 * (1.0 - smoothstep(${f(ROD_R * 0.7)}, ${f(ROD_R * 2.2)}, y));
        // the silk's sheen: the folds' crests catch the light from above (on black silk the sheen is what shows them),
        // and the left edge, turned a hair toward the light, a fine rim
        float rimL = (1.0 - smoothstep(0.0015, 0.006, e)) * smoothstep(0.003, -0.003, x) * 0.7 + (1.0 - smoothstep(0.0015, 0.004, e)) * 0.3;
        vec3 sh = vec3(0.105, 0.095, 0.085) * (sheen(x, vY) * (red ? 0.4 : 1.0) + rimL * smoothstep(${f(TOP - MH)}, ${f(TOP)}, vY) * 0.8);
        gl_FragColor = vec4(c * lit(vY) * folds(x, vY, 1.0) + sh * (1.0 - vCurl), 1.0);
      }`, 0, [0], MW / 2);
    // the two hanging strips (futai) over the upper mounting: the same sumi silk, a satin a little brighter in the
    // light, their long edges folded under, their ends turned in
    strip(FUTAI.w, FUTAI.len, TOP, `varying vec2 vUv; varying float vCurl, vY, vX;
        ${WEAVE}
        ${LIT}
        void main(){
          vec2 q = vec2(vX, vUv.y * ${f(FUTAI.len)});
          vec3 c = sumiSilk(q.yx) * 1.3;
          float edge = min(vUv.x, 1.0 - vUv.x) * ${f(FUTAI.w)};
          c *= 0.6 + 0.55 * smoothstep(0.0, 0.0035, edge) - 0.15 * smoothstep(0.0035, 0.012, edge);   // the folded edges catch the light
          float end = vUv.y * ${f(FUTAI.len)};
          c *= 0.75 + 0.25 * smoothstep(0.0, 0.012, end);
          gl_FragColor = vec4(c * (1.0 - 0.35 * vCurl) * lit(vY) * folds(vX, vY, 1.0) + vec3(0.1, 0.09, 0.08) * sheen(vX, vY) * 0.7, 1.0);
        }`, 0.006, [-FUTAI.x, FUTAI.x]);
    // the painting on washi: its clouded tone, a hair of thickness at the edge (lit along the top, cut dark along the foot), the
    // ink soaking in; the light from above and the cloth's folds ease off as the push nears the view (the painting is
    // then the live view, colour for colour)
    strip(PW, PH, TOP - M.top, `uniform sampler2D uPaint, uWashi, uOverlay; uniform float uInkIn, uOverlayAmt;
      varying vec2 vUv; varying float vCurl, vY, vX;
      ${LIT}
      void main(){
        vec3 w = texture2D(uWashi, vUv * vec2(1.6, 3.2)).rgb;
        vec3 paint = texture2D(uPaint, vUv).rgb;
        vec3 c = mix(w, paint, uInkIn);
        vec4 o = texture2D(uOverlay, vUv);
        c = mix(c, o.rgb, o.a * uOverlayAmt * uInkIn);
        vec2 px = vec2(vUv.x * ${f(PW)}, vUv.y * ${f(PH)});
        float edge = min(min(px.x, ${f(PW)} - px.x), min(px.y, ${f(PH)} - px.y));
        c *= 0.9 + 0.1 * smoothstep(0.0, 0.006, edge);
        c *= 1.0 + 0.08 * uLit * (1.0 - smoothstep(0.0, 0.0015, ${f(PH)} - px.y)) - 0.18 * uLit * (1.0 - smoothstep(0.0, 0.0015, px.y));
        c *= 1.0 - 0.3 * vCurl;
        gl_FragColor = vec4(c * lit(vY) * folds(vX, vY, 0.45), 1.0);
      }`, 0.004);
    // the light the turned and wrapped pieces are lit by (from above, a little left and in front), and their shading
    const SHADE = `varying vec3 vN; varying vec3 vP;
      vec3 L = normalize(vec3(-0.25, 0.9, 0.5));
      float diffuse(){ return max(dot(normalize(vN), L), 0.0); }
      float gloss(float k){ return pow(max(dot(reflect(-L, normalize(vN)), vec3(0.0, 0.0, 1.0)), 0.0), k); }
      float rim(){ return pow(1.0 - max(normalize(vN).z, 0.0), 3.0); }`;
    const VERT = 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
    /** Silk wrapped round a cylinder along x (the top rod, the roller): the weave runs round it, a soft sheen along it. */
    const wrapped = (r: number) => new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: `${SHADE}
        ${WEAVE}
        void main(){
          vec2 q = vec2(vP.x, atan(vP.y, vP.z) * ${f(r)});
          vec3 c = sumiSilk(q);
          // the light from above along its top, a soft sheen band, the far side in shade
          float up = max(normalize(vN).y, 0.0);
          vec3 lightTop = vec3(0.2, 0.18, 0.16) * pow(up, 3.0) + vec3(0.07, 0.064, 0.058) * pow(up, 0.8);
          gl_FragColor = vec4(c * (0.25 + 1.05 * diffuse()) + lightTop + vec3(0.11, 0.1, 0.09) * gloss(6.0) + vec3(0.04, 0.036, 0.032) * rim(), 1.0);
        }`,
    });
    // the top rod (hasso): a slim half-round, flat to the wall, the silk wrapped over it
    const rod = new Mesh(new CylinderGeometry(ROD_R, ROD_R, MW + 0.004, 28, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2), wrapped(ROD_R));
    rod.position.set(0, TOP - ROD_R * 0.35, 0);
    body.add(rod);
    /** Turned, lacquered pieces: black lacquer, a deep gloss; vermilion lacquer between `ring` (along x, from the inner end). */
    const lacquer = (ring: readonly [number, number], at = 0) => new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: `${SHADE}
        void main(){
          float a = abs(vP.x) - ${f(at)};
          float red = smoothstep(${f(ring[0])}, ${f(ring[0] + 0.0012)}, a) * (1.0 - smoothstep(${f(ring[1])}, ${f(ring[1] + 0.0012)}, a));
          vec3 base = mix(vec3(0.03, 0.026, 0.024), vec3(0.6, 0.14, 0.07), red);
          gl_FragColor = vec4(base * (0.35 + 0.9 * diffuse()) + vec3(0.75, 0.68, 0.6) * gloss(70.0) + vec3(0.16, 0.14, 0.12) * gloss(9.0) + vec3(0.06, 0.05, 0.045) * rim(), 1.0);
        }`,
    });
    // the cord's two metal eyes (kan) on the rod, and the cord from them up to the nail: dark silk, a slight sag
    body.add(new Mesh(mergeGeometries([-1, 1].map((s) => new TorusGeometry(0.0095, 0.0024, 8, 20).translate(s * MW * 0.3, TOP + ROD_R * 0.75, ROD_R * 0.3))), lacquer([1, 1])));
    const lift = TOP + ROD_R * 0.75 + 0.008;
    const cordPath = new CatmullRomCurve3([
      new Vector3(-MW * 0.3, lift, 0.006), new Vector3(-MW * 0.15, lift + (NAIL_Y - lift) * 0.53, 0.004), nail,
      new Vector3(MW * 0.15, lift + (NAIL_Y - lift) * 0.53, 0.004), new Vector3(MW * 0.3, lift, 0.006),
    ], false, 'centripetal', 0.2);
    const cord = new Mesh(new TubeGeometry(cordPath, 64, 0.0042, 8, false), new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: `${SHADE}
        void main(){
          float twist = 0.5 + 0.5 * sin(vP.x * 900.0 + vP.y * 900.0);
          gl_FragColor = vec4(vec3(0.05, 0.042, 0.036) * (0.4 + 0.9 * diffuse()) + vec3(0.12, 0.1, 0.085) * gloss(8.0) * twist, 1.0);
        }`,
    }));
    body.add(cord);
    const head = new Mesh(new CylinderGeometry(0.011, 0.011, 0.012, 16).rotateX(Math.PI / 2), lacquer([1, 1]));
    head.position.copy(nail).add(new Vector3(0, 0.004, 0.006));
    this.scene.add(head);
    // the bottom roller (jikugi): the silk rolled round a thick wooden core, and its knobs (jiku), turned black
    // lacquer with a vermilion ring at the collar
    this.roller.add(new Mesh(new CylinderGeometry(ROLL.r, ROLL.r, MW + 0.004, 40).rotateZ(Math.PI / 2), wrapped(ROLL.r)));
    const k = ROLL.r / 0.028;
    const prof = [[0, 0], [0.034, 0], [0.036, 0.006], [0.03, 0.012], [0.038, 0.024], [0.041, 0.04], [0.036, 0.056], [0.022, 0.066], [0, 0.07]]
      .map(([r, y]) => new Vector2(r * k, y * k));
    const knobs = [-1, 1].map((s) => new LatheGeometry(prof, 40).rotateZ((-s * Math.PI) / 2).translate(s * (MW / 2 + 0.002), 0, 0));
    this.roller.add(new Mesh(mergeGeometries(knobs), lacquer([0.006 * k, 0.012 * k], MW / 2 + 0.002)));
    body.add(this.roller);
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
    this.roller.position.set(0, TOP - this.open * MH - ROLL.drop, ROLL.z);
    // on arrival, a hair of sway about the nail, dying out, over before the film is ready (swayAt, hangsStill)
    this.hung = this.open === 1 ? this.hung + dt : 0;
    this.hang.rotation.z = swayAt(this.hung, push, this.reduced);
    if (hangsStill(this.open, this.hung, this.reduced)) this.stilled();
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
