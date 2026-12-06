import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
  Vector4,
  type Camera,
  type Texture,
} from 'three';
import { HUD_COUNT, LAYOUTS, PIECE_COUNT, fitFov, PIECE_NAMES, landing, pageCentre, type FilmFrame, type Layout, type PieceName } from '../timeline';
import { COLORSPACE, own, seeded, type Owned } from './common';

/*
 * Beat 3, a website builds itself (spec §6, in ink §8i): past the glass, a
 * sheet of washi. The client's site is first SKETCHED on it in brush lines (a
 * painter's underdrawing: loose construction strokes, thick and thin, ink
 * pooling at their ends, dry where the brush runs out), its pieces (sliced
 * from a real screenshot of the live site) fly in as ink wash, settle into
 * place and the real colours flood in; the page turns to face you and settles. On a portrait phone the page is the
 * site's phone layout (the 390 px shot), filling most of the screen; on a
 * desktop, its desktop layout (spec §8d). All of it is driven by the frame.
 *
 * Spec §8e: it also finds where the blueprint HUD's labels point (each
 * piece's anchor on screen, `anchors`), and in beat 4 it disarms: a mouse
 * over the page (or a finger held on it) separates it into its layers, the
 * pieces lifting to different depths over the sketched frame, its outlines
 * back, the page turning a little toward the pointer. The disarm is
 * interaction state (damped by the scene), layered over the frame's pose.
 */

/** Washi and sumi, linear (the build's shaders write through three's colour management). */
const WASHI = [0.88, 0.81, 0.66] as const;
const SUMI = [0.006, 0.005, 0.004] as const;
/** The build's ground past the glass: washi (FilmScene's background there). */
export const BUILD_BG = new Color(...WASHI);
const glsl = (v: readonly number[]) => `vec3(${v.map((x) => x.toFixed(3)).join(', ')})`;
/** Shared by the build's shaders: a cheap value noise for paper, wash and dry brush. */
const INK_NOISE = /* glsl */ `
  float ihash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float inoise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ihash(i), ihash(i + vec2(1, 0)), f.x), mix(ihash(i + vec2(0, 1)), ihash(i + vec2(1, 1)), f.x), f.y);
  }`;

/**
 * The brush's press along one side of the underdrawing (its width, in units of the line's thickness), s 0 where
 * the brush lands .. 1 where it lifts: ink pooling at both ends, a little thinner in the middle, swelling and
 * thinning with `wobble` (-1..1, a slow noise along the stroke). The vertex shader opens each side to `max`; the
 * fragment shader cuts the stroke to this width (review 5c, I1: a width per vertex could only make a trapezoid).
 */
export const STROKE_PRESS = { base: 0.7, land: 0.9, landK: 9, lift: 0.6, liftK: 12, wobble: 0.35, max: 2.0 } as const;
export function strokePress(s: number, wobble = 0): number {
  const P = STROKE_PRESS;
  return P.base + P.land * Math.exp(-s * P.landK) + P.lift * Math.exp(-(1 - s) * P.liftK) + P.wobble * wobble;
}
const f1 = (x: number) => x.toFixed(2);

/** A rectangle of the shot as a share of it: [x0, y0, x1, y1], y down. */
export type Rect = [number, number, number, number];
export interface Shot {
  texture: Texture;
  slices: Record<PieceName, Rect>;
}

/** Where each piece flies in from (offset from its slot) and how it is turned, per layout. */
interface Flight {
  z: number;
  from: [number, number, number];
  rot: [number, number, number];
}
const FLIGHTS: Record<Layout, Record<PieceName, Flight>> = {
  desktop: {
    header: { z: 0.38, from: [0.5, 3.6, 3.0], rot: [-1.0, 0.1, 0.12] },
    hero: { z: 0.2, from: [7.5, -0.4, 2.0], rot: [0.05, -1.2, 0.18] },
    text: { z: 0.55, from: [-7.0, -1.2, 2.6], rot: [0.2, 1.0, -0.25] },
    btn1: { z: 0.75, from: [-1.2, -4.8, 3.4], rot: [1.3, 0.1, 0.5] },
    btn2: { z: 0.75, from: [2.2, -4.6, 4.2], rot: [1.1, 0.35, -0.6] },
  },
  // A phone sees a narrow page: the pieces come in from just outside its sides.
  mobile: {
    header: { z: 0.38, from: [0.3, 3.2, 2.4], rot: [-1.0, 0.1, 0.12] },
    hero: { z: 0.2, from: [3.4, -0.3, 2.0], rot: [0.05, -1.2, 0.18] },
    text: { z: 0.55, from: [-3.2, -1.0, 2.2], rot: [0.2, 1.0, -0.25] },
    btn1: { z: 0.75, from: [-1.1, -3.6, 2.6], rot: [1.3, 0.1, 0.5] },
    btn2: { z: 0.75, from: [1.5, -3.4, 3.0], rot: [1.1, 0.35, -0.6] },
  },
};

/**
 * The washi the build stands on: paper with a fibre tooth and soft ink-wash clouds, a wet bloom of wash
 * spreading from the landing point (the reveal), fading into the paper with distance. No grid, no lines.
 */
const washiMaterial = (wall: boolean) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uCam: { value: new Vector3() },
      uOrigin: { value: new Vector3() },
      uReveal: { value: 0 },
      uOpacity: { value: wall ? 0.35 : 1 },
      uFog: { value: wall ? 0.012 : 0.03 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main(){ vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCam, uOrigin; uniform float uReveal, uOpacity, uFog;
      varying vec3 vWorld;
      ${INK_NOISE}
      void main(){
        vec2 p = ${wall ? 'vWorld.xy' : 'vWorld.xz'};
        vec3 paper = ${glsl(WASHI)} * (0.96 + 0.05 * inoise(p * 9.0) + 0.03 * inoise(p * 40.0));
        // soft ink-wash clouds laid on the paper, and the reveal: a wet bloom spreading from the landing
        float wash = smoothstep(0.55, 0.9, inoise(p * 0.08) * 0.7 + inoise(p * 0.3) * 0.3);
        float rd = ${wall ? 'distance(vWorld.xy, uOrigin.xy) * 0.6 + 14.0' : 'distance(vWorld.xz, uOrigin.xz)'};
        float reveal = 1.0 - smoothstep(uReveal - 8.0, uReveal, rd + (inoise(p * 0.5) - 0.5) * 6.0);
        float edge = exp(-pow((rd - uReveal) * 0.25, 2.0)) * step(0.01, uReveal) * (1.0 - smoothstep(90.0, 140.0, uReveal));
        float d = distance(vWorld, uCam);
        float fog = exp(-pow(d * uFog, 1.5));
        float ink = (wash * 0.1 * reveal + edge * 0.12) * fog;
        gl_FragColor = vec4(mix(paper, ${glsl(SUMI)}, ink), uOpacity * (0.25 + 0.75 * reveal) * fog);
        ${COLORSPACE}
      }`,
  });

/** Ink spatter drifting between the glass and the page: small dark specks (the dust of the old blueprint). */
const dustMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uScale: { value: 300 }, uOpacity: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uScale, uTime; attribute float aSeed; varying float vSeed;
      void main(){
        vec3 p = position + vec3(sin(uTime * 0.3 + aSeed * 6.0), cos(uTime * 0.25 + aSeed * 4.0), 0.0) * 0.15;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uScale * (0.012 + 0.02 * aSeed) / -mv.z;
        vSeed = aSeed;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity; varying float vSeed;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.2, d) * uOpacity * (0.25 + 0.5 * vSeed);
        if (a < 0.01) discard;
        gl_FragColor = vec4(${glsl(SUMI)}, a);
        ${COLORSPACE}
      }`,
  });

const OUTLINES = PIECE_COUNT + 1;

/**
 * The underdrawing: brush strokes, one draw call for every rectangle, each drawn in with its own progress.
 * Each side is a quad opened to the brush's widest press; the fragment cuts it to the press at that point
 * (`strokePress`): ink pooling where the brush lands and lifts, thick and thin along it, a ragged edge, dry
 * bristle streaks running along the stroke toward its end, the wet head of the stroke darkest. Sumi on washi;
 * the disarm's glow is vermilion.
 */
const outlineMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uDraw: { value: new Array(OUTLINES).fill(0) },
      uGlow: { value: new Array(OUTLINES).fill(0) },
      uZ: { value: new Array(OUTLINES).fill(0) },
      uThick: { value: 0.03 },
      uFade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uDraw[${OUTLINES}]; uniform float uGlow[${OUTLINES}]; uniform float uZ[${OUTLINES}]; uniform float uThick;
      attribute vec2 aOff; attribute float aT; attribute float aId; attribute float aS;
      varying float vT; varying float vDraw; varying float vGlow; varying float vS; varying float vSide; varying float vId;
      void main(){
        int i = int(aId + 0.5);
        // opened to the widest press: the fragment shapes the stroke inside it
        vec3 p = position + vec3(aOff * uThick * 1.6 * ${f1(STROKE_PRESS.max)}, uZ[i]);
        vT = aT; vDraw = uDraw[i]; vGlow = uGlow[i]; vS = aS; vSide = sign(aOff.x + aOff.y + 1e-4); vId = aId;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFade; varying float vT; varying float vDraw; varying float vGlow; varying float vS; varying float vSide; varying float vId;
      ${INK_NOISE}
      void main(){
        if (vT > vDraw || vDraw <= 0.0) discard;
        // the press at this point of the side (strokePress): pooled at both ends, thick and thin between
        float pool = ${f1(STROKE_PRESS.land)} * exp(-vS * ${f1(STROKE_PRESS.landK)}) + ${f1(STROKE_PRESS.lift)} * exp(-(1.0 - vS) * ${f1(STROKE_PRESS.liftK)});
        float wob = inoise(vec2(vT * 22.0 + vId * 3.7, 0.5)) * 2.0 - 1.0;
        float press = ${f1(STROKE_PRESS.base)} + pool + ${f1(STROKE_PRESS.wobble)} * wob;
        // cut to it, the edge a little ragged where the bristles splay
        float edge = abs(vSide) + (inoise(vec2(vT * 260.0, vSide * 5.0 + vId)) - 0.5) * 0.12;
        if (edge > press / ${f1(STROKE_PRESS.max)}) discard;
        // dry brush: bristle streaks running along the stroke (long along it, fine across it), more toward its end
        float bristle = inoise(vec2(vT * 18.0 + vId * 5.1, vSide * 12.0 + vS * 2.0));
        if (bristle < 0.24 * smoothstep(0.35, 1.0, vS) * (0.6 + 0.4 * abs(vSide))) discard;
        float head = smoothstep(vDraw - 0.04, vDraw, vT) * step(vDraw, 0.999);
        vec3 col = mix(${glsl(SUMI)}, vec3(0.62, 0.09, 0.03), vGlow * 0.8);
        // the pooled ends hold more ink: darkest where the brush landed and lifted
        float a = uFade * (0.7 + 0.18 * min(pool, 1.0) + 0.22 * head) + vGlow * 0.5;
        gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
        ${COLORSPACE}
      }`,
  });

/** A slice of the real site. Ink wash on washi while flying, its real colour floods out from the centre when it settles. */
const pieceMaterial = (map: Texture, rect: Rect, holes: Rect[] = []) =>
  new ShaderMaterial({
    transparent: true,
    toneMapped: false,
    uniforms: {
      uMap: { value: map },
      uRect: { value: new Vector4(...rect) },
      uHoles: { value: Array.from({ length: PIECE_COUNT }, (_, i) => new Vector4(...(holes[i] ?? [2, 2, 2, 2]))) },
      uFlood: { value: 0 },
      uFlash: { value: 0 },
      uEdge: { value: 0 },
      uOpacity: { value: 0 },
      uScan: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec4 uRect; uniform vec4 uHoles[${PIECE_COUNT}];
      uniform float uFlood, uFlash, uEdge, uOpacity, uScan;
      varying vec2 vUv;
      ${INK_NOISE}
      void main(){
        vec2 img = vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
        vec3 c = texture2D(uMap, vec2(img.x, 1.0 - img.y)).rgb;
        bool hole = false;
        for (int i = 0; i < ${PIECE_COUNT}; i++) {
          vec4 h = uHoles[i];
          if (img.x > h.x && img.x < h.z && img.y > h.y && img.y < h.w) hole = true;
        }
        vec3 paper = ${glsl(WASHI)} * (0.97 + 0.04 * inoise(vUv * 300.0));
        if (hole) c = paper;
        // the ink-wash version of the site: its darks in sumi, its lights left as paper
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        vec3 mono = mix(paper, ${glsl(SUMI)}, pow(1.0 - lum, 1.4) * 0.82);
        // flood: the real colours spread from the centre like ink into wet paper, a darker wet front
        float r = length((vUv - 0.5) * vec2(1.6, 1.0)) + (inoise(vUv * 14.0) - 0.5) * 0.05;
        float R = uFlood * 1.15;
        float inside = 1.0 - smoothstep(R - 0.08, R, r);
        float front = exp(-pow((r - R) * 18.0, 2.0)) * step(0.001, uFlood) * (1.0 - uFlood);
        vec3 col = mix(mix(mono, c, inside), ${glsl(SUMI)}, front * 0.35);
        // the settle: its edge inked as it lands (and as it is disarmed)
        vec2 e = min(vUv, 1.0 - vUv);
        float edge = exp(-min(e.x * 1.6, e.y) * 40.0);
        col = mix(col, ${glsl(SUMI)}, clamp(edge * (uFlash * 0.9 + uEdge * 0.7), 0.0, 0.85));
        // the frame drawn in top to bottom, behind a wet line of ink
        float y = 1.0 - vUv.y;
        if (y > uScan) discard;
        col = mix(col, ${glsl(SUMI)}, exp(-pow((y - uScan) * 90.0, 2.0)) * step(uScan, 0.999) * 0.7);
        gl_FragColor = vec4(col, uOpacity);
        ${COLORSPACE}
      }`,
  });

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** A slice's rectangle on the page (page-local units, y up). */
const boxOf = (r: Rect, w: number, h: number): Box => ({
  x0: (r[0] - 0.5) * w,
  x1: (r[2] - 0.5) * w,
  y0: (0.5 - r[3]) * h,
  y1: (0.5 - r[1]) * h,
});

function outlineGeometry(rects: Box[], over: number): BufferGeometry {
  const pos: number[] = [];
  const off: number[] = [];
  const ts: number[] = [];
  const ids: number[] = [];
  const sides: number[] = [];
  const index: number[] = [];
  rects.forEach((r, id) => {
    const pts = [
      [r.x0, r.y1],
      [r.x1, r.y1],
      [r.x1, r.y0],
      [r.x0, r.y0],
      [r.x0, r.y1],
    ];
    const lens = [0, 1, 2, 3].map((i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) + 2 * over);
    const total = lens.reduce((a, b) => a + b, 0);
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const dx = (bx - ax) / len;
      const dy = (by - ay) / len;
      const nx = -dy;
      const ny = dx;
      const t0 = acc / total;
      const t1 = (acc + lens[i]) / total;
      acc += lens[i];
      const base = pos.length / 3;
      for (const [x, y, t, side, s0] of [
        [ax - dx * over, ay - dy * over, t0, 1, 0],
        [ax - dx * over, ay - dy * over, t0, -1, 0],
        [bx + dx * over, by + dy * over, t1, 1, 1],
        [bx + dx * over, by + dy * over, t1, -1, 1],
      ]) {
        pos.push(x, y, 0);
        off.push(nx * side * 0.5, ny * side * 0.5);
        ts.push(t);
        ids.push(id);
        sides.push(s0);
      }
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aOff', new BufferAttribute(new Float32Array(off), 2));
  g.setAttribute('aT', new BufferAttribute(new Float32Array(ts), 1));
  g.setAttribute('aId', new BufferAttribute(new Float32Array(ids), 1));
  g.setAttribute('aS', new BufferAttribute(new Float32Array(sides), 1));
  g.setIndex(index);
  return g;
}

const DUST = 420;
/** Where each HUD label points, on its piece (x, y as a share of its half size; the buttons' label on the first button). */
const HUD_ANCHORS: readonly { piece: number; x: number; y: number }[] = [
  { piece: 0, x: 1, y: 0 },
  { piece: 1, x: -1, y: 0.35 },
  { piece: 2, x: 1, y: 0 },
  { piece: 3, x: -1, y: 1 },
];
/** How far each piece lifts off the page when disarmed (world units at a 5-unit page). */
const LIFT = [0.55, 0.3, 0.8, 1.05, 1.15];
/** The outlines come in just before the landing (the last eighth of a story's dive), and stay through the build, the hold and the way out. */
const outlinesOn = (f: FilmFrame) => f.beat === 'build' || f.beat === 'alive' || f.beat === 'exit' || (f.beat === 'dive' && f.local >= 0.875);

interface Page {
  group: Group;
  outline: Mesh<BufferGeometry, ShaderMaterial>;
  frame: Mesh<PlaneGeometry, ShaderMaterial>;
  pieces: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; flight: Flight; centre: Vector3 }[];
  owned: Owned;
}

export interface Build {
  group: Group;
  layout: Layout;
  /** (Re)builds the page for a layout from its shot. */
  setLayout(layout: Layout, shot: Shot): void;
  /** The view's height (CSS px), device pixel ratio and aspect, for the outline's and the dust's sizes. */
  resize(heightPx: number, dpr: number, aspect: number): void;
  /** `disarm` 0..1 (beat 4) and `tilt` (the pointer over the page, -1..1 each way) are interaction state. */
  update(frame: FilmFrame, time: number, camera: { position: Vector3 }, lite: boolean, disarm: number, tilt: { x: number; y: number }): void;
  /** Writes the HUD's anchors on screen (CSS px) into `out` (filmState.hudAnchors): after update, with a current camera. */
  anchors(camera: Camera, view: { width: number; height: number }, out: Float32Array): void;
  /** Shows everything once, so the renderer can compile it before the dive. */
  showAll(on: boolean): void;
  dispose(): void;
}

export function createBuild(initial: Layout, shot: Shot): Build {
  const owned: Owned = [];
  const group = new Group();
  group.name = 'sketch';
  group.visible = false;

  const ground = new Mesh(own(owned, new PlaneGeometry(700, 700)), own(owned, washiMaterial(false)));
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = -2;
  const wall = new Mesh(own(owned, new PlaneGeometry(400, 160)), own(owned, washiMaterial(true)));
  wall.renderOrder = -2;
  group.add(ground, wall);
  const grids = [ground.material, wall.material] as const;

  const random = seeded(20261201);
  const dustGeo = own(owned, new BufferGeometry());
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST);
  const dustSpot = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    dustSeed[i] = random();
    dustSpot[i * 3] = random() - 0.5;
    dustSpot[i * 3 + 1] = random();
    dustSpot[i * 3 + 2] = random();
  }
  dustGeo.setAttribute('position', new BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSeed', new BufferAttribute(dustSeed, 1));
  const dustMat = own(owned, dustMaterial());
  const dust = new Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  let page: Page | null = null;
  const view = { heightPx: 800, dpr: 1, aspect: 1 };
  const centre = new Vector3();
  const origin = new Vector3();
  const tmp: [number, number, number] = [0, 0, 0];
  const point = new Vector3();
  /** The pointer's tilt, eased (ambient). */
  const lean = { x: 0, y: 0 };
  let lastTime = 0;
  const pieceSize = new Float32Array(PIECE_COUNT * 2);
  /** `point` (world) on screen, CSS px, into out[k], out[k + 1]; left NaN behind the camera. */
  const toScreen = (camera: Camera, view: { width: number; height: number }, out: Float32Array, k: number) => {
    point.project(camera);
    if (point.z > 1) return;
    out[k] = ((point.x + 1) / 2) * view.width;
    out[k + 1] = ((1 - point.y) / 2) * view.height;
  };

  const makePage = (layout: Layout, s: Shot): Page => {
    const L = LAYOUTS[layout];
    const { w, h } = L.page;
    const pageOwned: Owned = [];
    const g = new Group();
    const slices = PIECE_NAMES.map((n) => s.slices[n]);
    const outline = new Mesh(
      own(pageOwned, outlineGeometry([boxOf([0, 0, 1, 1], w, h), ...slices.map((r) => boxOf(r, w, h))], 0.22 * (h / 5))),
      own(pageOwned, outlineMaterial()),
    );
    outline.renderOrder = 20;
    outline.frustumCulled = false;
    const frame = new Mesh(own(pageOwned, new PlaneGeometry(w, h)), own(pageOwned, pieceMaterial(s.texture, [0, 0, 1, 1], slices)));
    frame.material.depthWrite = false;
    frame.renderOrder = 5;
    g.add(outline, frame);
    const pieces = PIECE_NAMES.map((name, i) => {
      const b = boxOf(s.slices[name], w, h);
      const mesh = new Mesh(own(pageOwned, new PlaneGeometry(b.x1 - b.x0, b.y1 - b.y0)), own(pageOwned, pieceMaterial(s.texture, s.slices[name])));
      mesh.renderOrder = 6 + i;
      pieceSize[i * 2] = (b.x1 - b.x0) / 2;
      pieceSize[i * 2 + 1] = (b.y1 - b.y0) / 2;
      g.add(mesh);
      return { mesh, flight: FLIGHTS[layout][name], centre: new Vector3((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0) };
    });
    return { group: g, outline, frame, pieces, owned: pageOwned };
  };

  const placeWorld = (layout: Layout) => {
    const L = LAYOUTS[layout];
    landing(layout, tmp);
    origin.set(tmp[0], tmp[1], tmp[2]);
    pageCentre(layout, tmp);
    centre.set(tmp[0], tmp[1], tmp[2]);
    ground.position.set(origin.x, origin.y - 2.6, origin.z);
    wall.position.set(origin.x, origin.y - 2.6 + 80, centre.z - 26);
    for (const m of grids) m.uniforms.uOrigin.value.copy(origin);
    // Dust between the glass and the page.
    const depth = L.d2 + L.page.dist + 10;
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] = origin.x + dustSpot[i * 3] * 26;
      dustPos[i * 3 + 1] = origin.y - 2.4 + dustSpot[i * 3 + 1] * 9;
      dustPos[i * 3 + 2] = origin.z + L.d2 - dustSpot[i * 3 + 2] * depth;
    }
    dustGeo.attributes.position.needsUpdate = true;
  };

  const sizeOutline = () => {
    if (!page) return;
    const L = LAYOUTS[api.layout];
    const tanV = Math.tan(((fitFov(L.fov, api.layout, view.aspect) / 2) * Math.PI) / 180);
    // About 1.6 css px wide at the page.
    const worldPerPx = (2 * L.page.dist * tanV) / Math.max(view.heightPx, 1);
    page.outline.material.uniforms.uThick.value = Math.max(worldPerPx * 1.7, 0.008);
    dustMat.uniforms.uScale.value = view.heightPx * view.dpr;
  };

  const api: Build = {
    group,
    layout: initial,
    setLayout(layout, s) {
      if (page) {
        group.remove(page.group);
        for (const d of page.owned) d.dispose();
      }
      api.layout = layout;
      page = makePage(layout, s);
      group.add(page.group);
      placeWorld(layout);
      sizeOutline();
    },
    resize(heightPx, dpr, aspect) {
      view.heightPx = heightPx;
      view.dpr = dpr;
      view.aspect = aspect;
      sizeOutline();
    },
    update(f, time, camera, lite, disarm, tilt) {
      group.visible = f.crossed;
      if (!f.crossed || !page) return;
      const step = Math.min(Math.max(time - lastTime, 0), 0.1);
      lastTime = time;
      const ease = 1 - Math.exp(-step * 6);
      lean.x += (tilt.x * disarm - lean.x) * ease;
      lean.y += (tilt.y * disarm - lean.y) * ease;
      // Not explorable (back in the build): no lean at all, so the build is exactly the frame's.
      if (f.explore < 0.5) lean.x = lean.y = 0;
      const unit = LAYOUTS[api.layout].page.h / 5;
      for (const m of grids) {
        m.uniforms.uCam.value.copy(camera.position);
        m.uniforms.uReveal.value = f.grid;
      }
      // Lite: the washi fades out at half the distance (fewer fragments) and half the spatter.
      ground.material.uniforms.uFog.value = lite ? 0.06 : 0.03;
      wall.material.uniforms.uFog.value = lite ? 0.024 : 0.012;
      dustGeo.setDrawRange(0, lite ? DUST / 2 : DUST);
      dustMat.uniforms.uOpacity.value = f.dust;
      dustMat.uniforms.uTime.value = time;

      // Beats 4-7 are not built yet: the finished page dims while the camera holds.
      const dim = 1 - 0.65 * f.placeholder;
      const g = page.group;
      g.position.set(centre.x, centre.y, centre.z - 0.18 * f.kick);
      // Disarmed, the page turns a little toward the pointer, so its layers part in depth.
      g.rotation.set(f.pageRot[0] + 0.16 * lean.y - 0.04 * disarm, f.pageRot[1] + 0.3 * lean.x - 0.1 * disarm, 0);

      const om = page.outline.material.uniforms;
      page.outline.visible = outlinesOn(f);
      for (let i = 0; i < OUTLINES; i++) {
        om.uDraw.value[i] = f.draw[i];
        om.uGlow.value[i] = f.glow[i];
        om.uZ.value[i] = i === 0 ? 0.035 : page.pieces[i - 1].flight.z * f.depth + 0.035 + disarm * LIFT[i - 1] * unit;
      }
      // The wireframe comes back as the page disarms.
      om.uFade.value = Math.max(f.outline * dim, 0.85 * disarm);

      const fu = page.frame.material.uniforms;
      page.frame.visible = f.scan > 0;
      fu.uScan.value = f.scan;
      fu.uOpacity.value = dim;
      // Disarmed, the frame drains back to the ink sketch (a wet front sweeping in), its empty slots showing.
      fu.uFlood.value = 2 * (1 - disarm);

      for (let i = 0; i < PIECE_COUNT; i++) {
        const { mesh, flight, centre: c } = page.pieces[i];
        const e = f.snap[i];
        const u = mesh.material.uniforms;
        mesh.visible = f.appear[i] > 0;
        mesh.position.set(c.x + flight.from[0] * (1 - e), c.y + flight.from[1] * (1 - e), flight.z * f.depth + 0.02 + flight.from[2] * (1 - e) + disarm * LIFT[i] * unit);
        mesh.rotation.set(flight.rot[0] * (1 - e), flight.rot[1] * (1 - e), flight.rot[2] * (1 - e));
        u.uOpacity.value = f.appear[i] * dim;
        u.uFlood.value = f.flood[i];
        u.uFlash.value = f.pieceFlash[i];
        u.uEdge.value = 0.9 * disarm;
      }
    },
    anchors(camera, view, out) {
      out.fill(Number.NaN);
      if (!page || !group.visible) return;
      page.group.updateMatrixWorld(true);
      for (let i = 0; i < HUD_ANCHORS.length; i++) {
        const a = HUD_ANCHORS[i];
        const mesh = page.pieces[a.piece].mesh;
        point.set(a.x * pieceSize[a.piece * 2], a.y * pieceSize[a.piece * 2 + 1], 0).applyMatrix4(mesh.matrixWorld);
        toScreen(camera, view, out, i * 2);
      }
      // The size label: the frame's top edge, end to end.
      const { w, h } = LAYOUTS[api.layout].page;
      point.set(-w / 2, h / 2, 0.035).applyMatrix4(page.group.matrixWorld);
      toScreen(camera, view, out, (HUD_COUNT - 1) * 2);
      point.set(w / 2, h / 2, 0.035).applyMatrix4(page.group.matrixWorld);
      toScreen(camera, view, out, HUD_COUNT * 2);
    },
    showAll(on) {
      group.visible = on;
      if (!page) return;
      page.frame.visible = on;
      page.outline.visible = on;
      for (const { mesh } of page.pieces) mesh.visible = on;
    },
    dispose() {
      if (page) for (const d of page.owned) d.dispose();
      for (const d of owned) d.dispose();
    },
  };
  api.setLayout(initial, shot);
  return api;
}
