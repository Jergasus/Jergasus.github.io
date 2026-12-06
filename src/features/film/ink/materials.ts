/*
 * The ink materials (spec §8i), ported from the approved spike (art/realtime/ink/ink.js). Everything
 * is drawn in display values straight onto washi: there is no post-processing pass, so the paper,
 * the mist and the drawing-in front live in each material. None of these shaders tone-maps or
 * converts colour space, so the app's renderer settings leave them as authored.
 *
 * Shared uniforms (one object, updated once per frame by the scene):
 *   uSun        direction to the sun
 *   uPaper      the washi tile, sampled in SCREEN space so the grain never swims
 *   uPaperPx    1 / (tile size in device px)
 *   uRevealC/R  the drawing-in brush front: a sphere around the camera that grows with scroll;
 *               its edge is broken by brush-shaped noise and carries a wet, darker rim
 *   uMist       near, far (m): layered ink-wash mist bands toward the paper
 *   uCloud      0..1: the camera is inside the clouds, the world dissolves into the paper
 *   uPx         world size of one screen px at 1 m (lines keep a constant brush width)
 */
import {
  BackSide,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Side,
  type Texture,
} from 'three';
import { INK, PAPER } from './textures';

export const shared = {
  uSun: { value: new Vector3(0.6, 0.5, 0.6).normalize() },
  uPaper: { value: null as Texture | null },
  uPaperPx: { value: 1 / 512 },
  uInk: { value: new Vector3(...INK) },
  uPaperCol: { value: new Vector3(...PAPER) },
  uRevealC: { value: new Vector3() },
  uRevealR: { value: 0 },
  uMist: { value: new Vector2(20, 80) },
  uCloud: { value: 0 },
  uPx: { value: 0.001 },
  uTime: { value: 0 },
  uRes: { value: new Vector2(1, 1) }, // CSS px (strokes keep a px width)
  uBuf: { value: new Vector2(1, 1) }, // drawing-buffer px (screen-space cloud mask)
  uRise: { value: 0 }, // 1 while the clouds roll in from below
  uFogUp: { value: new Vector3(1e4, 10, 0) }, // the cloud sea: visible distance near, far (m), amount
  // the cursor in ink (spec §8h): the pointer (or finger) in drawing-buffer px (far off when none) and its reach
  uPointer: { value: new Vector2(-1e5, -1e5) },
  uPointerR: { value: 160 },
  // the stall under the cursor or finger: its centre on the paving, its facing (xz), its noren's top (y), how lit (0..1)
  uLitAt: { value: new Vector3(1e5, 0, 1e5) },
  uLitFwd: { value: new Vector2(0, 1) },
  uLitTop: { value: 0 },
  uLit: { value: 0 },
  // the pond dive (Task 5b): an ink drop falls into the pond and spreads (0 none .. 1 the water all ink)
  uDrop: { value: 0 },
  // under the pond's water (0 above .. 1 under): the ink-wash underwater view, and the water's surface height
  uUnder: { value: 0 },
  uSurface: { value: 0 },
  // the koi's gathering point (pond-relative x, z) and how strongly they gather there (0..1)
  uKoi: { value: new Vector3() },
};

/**
 * Under the pond's water (Task 5b, spec §8i): everything sinks into a deep blue-grey ink with distance, and
 * bands of light, rippling from the surface, play over what is near. Mixed in by uUnder (0 above the water).
 */
export const UNDER_GLSL = /* glsl */ `
uniform float uUnder, uSurface;
const vec3 UNDER_DEEP = vec3(0.085, 0.11, 0.125);
float underBands(vec3 w, float t){
  float a = 0.5 + 0.5 * sin(w.x * 2.1 + sin(w.z * 1.3 + t * 0.6) * 1.8 + t * 0.9);
  float b = 0.5 + 0.5 * sin(w.z * 2.7 - t * 0.7 + sin(w.x * 1.1 + t * 0.3) * 1.5);
  return pow(a * b, 2.0);
}
vec3 underwater(vec3 col, vec3 w, float dist, float t){
  if (uUnder <= 0.0) return col;
  // nothing above the surface is seen from under it (the water's own edge hides it): all deep ink
  float fog = max(smoothstep(0.4, 6.5, dist), step(uSurface + 0.05, w.y));
  vec3 tint = col * vec3(0.42, 0.5, 0.52);
  vec3 lit = tint + vec3(0.5, 0.56, 0.55) * underBands(w, t) * 0.45 * (1.0 - fog);
  return mix(col, mix(lit, UNDER_DEEP, fog), uUnder);
}`;

const NOISE = /* glsl */ `
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

/**
 * The cloud white-out, shared by every material: rolling ink-wash mist in screen space that
 * covers the page as uCloud goes 0 -> 1, rising from the bottom and the sides while uRise is on,
 * with a faint grey where its edge meets the drawing (the dried rim of a wash).
 */
export const CLOUD_GLSL = /* glsl */ `
uniform float uCloud, uRise, uTime; uniform vec2 uBuf;
float cl_h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cl_n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cl_h(i), cl_h(i + vec3(1,0,0)), f.x), mix(cl_h(i + vec3(0,1,0)), cl_h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(cl_h(i + vec3(0,0,1)), cl_h(i + vec3(1,0,1)), f.x), mix(cl_h(i + vec3(0,1,1)), cl_h(i + vec3(1,1,1)), f.x), f.y), f.z); }
float cloudAmt(){
  vec2 sp = gl_FragCoord.xy / uBuf;
  vec2 q = sp * vec2(uBuf.x / uBuf.y, 1.0);
  float n = cl_n(vec3(q * 2.6 + vec2(0.0, -uTime * 0.05), uTime * 0.03)) * 0.65 + cl_n(vec3(q * 8.0, uTime * 0.06)) * 0.35;
  float bias = uRise * (0.6 * (1.0 - sp.y) + 0.5 * abs(sp.x - 0.5) * 2.0 - 0.45);
  return smoothstep(n - 0.12, n + 0.12, uCloud * 1.3 - 0.12 + bias * 0.55);
}
vec3 clouded(vec3 col, vec3 P){
  float a = cloudAmt();
  return mix(col, P, a) * (1.0 - 0.16 * a * (1.0 - a) * 4.0);
}`;

const COMMON = /* glsl */ `
${UNDER_GLSL}
uniform vec3 uSun, uInk, uPaperCol, uRevealC;
uniform sampler2D uPaper;
uniform float uPaperPx, uRevealR, uPx;
uniform vec2 uMist; uniform vec3 uFogUp;
${NOISE}
${CLOUD_GLSL}
// inside the cloud sea: everything further than uFogUp.x .. .y (m) sinks into the cloud's paper
// white, the cloud cards included, so nothing meets anything with a hard edge (amount uFogUp.z)
float fogUp(vec3 w, float dist){
  return uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, dist + (vn(w * 0.15) - 0.5) * 2.5);
}
// a dissolve that reads as dry brush on washi: a fine screen hash, clumped by the paper's grain
float grainHash(){
  vec2 f = floor(gl_FragCoord.xy);
  float h = fract(sin(dot(f, vec2(12.9898, 78.233))) * 43758.5453);
  return mix(h, vn(vec3(gl_FragCoord.xy * 0.08, 0.0)), 0.5);
}
vec3 paper(){ return texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb; }
// the drawing-in front: 1 painted, 0 blank paper
float reveal(vec3 w){
  float d = distance(w, uRevealC);
  float n = vn(w * 0.18) * 0.65 + vn(w * 0.9) * 0.25 + vn(w * 4.0) * 0.1;
  return smoothstep(uRevealR + 1.5, uRevealR - 1.5, d + (n - 0.5) * 9.0);
}
// layered mist: distance falls into three wash bands with ragged edges; above uFogUp.x the world
// sinks into the cloud sea (whatever climbs higher fades to paper)
float mist(vec3 w, float dist){
  float m = smoothstep(uMist.x, uMist.y, dist);

  float x = m * 3.0 + (vn(w * 0.07) - 0.5) * 0.9;
  return clamp((floor(x) + smoothstep(0.3, 0.7, fract(x))) / 3.0, 0.0, 1.0);
}`;

const VERT = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying float vDist;
#ifdef USE_SWAY
uniform vec3 uLitAt; uniform vec2 uLitFwd; uniform float uLit, uLitTop, uTime;
#endif
#ifdef USE_TONE
attribute float aTone; varying float vTone;
#endif
#ifdef MY_UV
varying vec2 vUv2;
#endif
void main(){
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
  M = modelMatrix * instanceMatrix;
  #endif
  vec4 w = M * vec4(position, 1.0);
  #ifdef USE_SWAY
  // the lit stall's noren sways as if in a gust: the cloth swings out from its rail, more the lower it hangs
  float near = 1.0 - smoothstep(2.2, 3.2, distance(w.xz, uLitAt.xz));
  float hang = clamp((uLitTop - w.y) / 1.1, 0.0, 1.0);
  float gust = 0.6 * sin(uTime * 3.1 + w.x * 1.7) + 0.4 * sin(uTime * 5.3 + w.z * 2.3);
  w.xz += uLitFwd * (0.3 + 0.2 * gust) * hang * hang * near * uLit;
  w.y += 0.06 * hang * near * uLit * (0.5 + 0.5 * gust);
  #endif
  vW = w.xyz;
  vN = normalize(mat3(M) * normal);
  vDist = distance(w.xyz, cameraPosition);
  #ifdef USE_TONE
  vTone = aTone;
  #endif
  #ifdef MY_UV
  vUv2 = uv;
  #endif
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * The fill. tone: how dark the thing is in ink (0 paper .. 1 sumi). shade: how much the light
 * adds. accent: a colour that replaces the ink (vermilion torii); map: a texture (the noren).
 */
export interface InkOptions {
  tone?: number;
  shade?: number;
  accent?: [number, number, number] | null;
  map?: Texture | null;
  vertexTone?: boolean;
  glow?: [number, number, number] | null;
  side?: Side;
  /** The noren: the lit stall's cloth sways (spec §8h, the cursor on the plaza). */
  sway?: boolean;
}

export function inkMaterial({ tone = 0.3, shade = 0.55, accent = null, map = null, vertexTone = false, glow = null, side = FrontSide, sway = false }: InkOptions = {}) {
  return new ShaderMaterial({
    uniforms: {
      ...shared,
      uTone: { value: tone },
      uShade: { value: shade },
      uAccent: { value: accent ? new Vector3(...accent) : new Vector3() },
      uMap: { value: map },
      uGlow: { value: glow ? new Vector3(...glow) : new Vector3() },
    },
    defines: { ...(accent ? { USE_ACCENT: '' } : {}), ...(map ? { USE_MAP: '' } : {}), ...(vertexTone ? { USE_TONE: '' } : {}),
      ...(map ? { MY_UV: '' } : {}), ...(glow ? { USE_GLOW: '' } : {}), ...(sway ? { USE_SWAY: '' } : {}) },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uTone, uShade, uLit; uniform vec3 uAccent, uGlow, uLitAt; uniform sampler2D uMap;
      varying vec3 vW; varying vec3 vN; varying float vDist;
      #ifdef USE_TONE
      varying float vTone;
      #endif
      #ifdef MY_UV
      varying vec2 vUv2;
      #endif
      void main(){
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        float l = dot(N, uSun) * 0.5 + 0.5;
        float tone = uTone;
        #ifdef USE_TONE
        tone = vTone;
        #endif
        float d = tone + (1.0 - l) * uShade;
        // three or four wash bands with soft, wandering edges
        float x = d * 3.4 + (vn(vW * 0.9) - 0.5) * 0.55;
        float band = (floor(x) + smoothstep(0.32, 0.68, fract(x))) / 3.4;
        // dry brush in the shadow bands: streaks the brush skipped
        float streak = vn(vec3(vW.x * 1.3 + vW.z * 0.7, vW.y * 9.0, vW.z * 1.3 - vW.x * 0.4));
        band *= mix(1.0, 0.72 + 0.4 * smoothstep(0.25, 0.75, streak), smoothstep(0.35, 0.7, band));
        float r = reveal(vW);
        float m = mist(vW, vDist);
        vec3 P = paper();
        float dens = clamp(band, 0.0, 1.0) * (1.0 - m) * r;
        float front = r * (1.0 - r) * 4.0 * (1.0 - m);          // the wet edge of the advancing brush
        dens = max(dens, front * 0.22);
        vec3 col = mix(P, uInk, dens);
        #ifdef USE_ACCENT
        vec3 acc = uAccent * (1.0 - 0.7 * smoothstep(0.12, 0.8, band)) * (0.88 + 0.2 * smoothstep(0.3, 0.7, streak));
        col = mix(P, acc * (P / uPaperCol), r * (1.0 - 0.9 * m));
        #endif
        #ifdef USE_MAP
        // bolder names: the lettering is the light colour on the dye, so a small max-filter thickens it
        vec2 px = vec2(1.0 / 1024.0, 1.0 / 2048.0) * 2.2;
        vec3 tc = texture2D(uMap, vUv2).rgb;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          vec3 s = texture2D(uMap, vUv2 + vec2(cos(a), sin(a)) * px).rgb;
          if (dot(s, vec3(0.3, 0.59, 0.11)) > dot(tc, vec3(0.3, 0.59, 0.11))) tc = s;
        }
        tc *= 1.0 - 0.3 * smoothstep(0.2, 0.9, band);
        col = mix(P, tc * (0.94 + 0.06 * P / uPaperCol), r * (1.0 - 0.9 * m));
        #endif
        #ifdef USE_GLOW
        col = mix(P, uGlow, r * (1.0 - 0.6 * m));
        // the lit stall's lantern: its paper glows brighter and warmer
        float lit = (1.0 - smoothstep(2.4, 3.4, distance(vW.xz, uLitAt.xz))) * uLit;
        col = mix(col, min(uGlow * 1.45 + vec3(0.32, 0.24, 0.1), vec3(1.0)), lit * r);
        #endif
        col = clouded(col, P);
        // sunk into the cloud: gone to paper by fog 0.55, then not drawn at all, so it stops
        // occluding the cloud masses behind it (no hard edge where a card meets a faded gate)
        col = mix(col, P, fogUp(vW, vDist));
        col = underwater(col, vW, vDist, uTime);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side,
  });
}

/** The inverted hull: the brush silhouette, its width wandering with noise along the outline. */
export function hullMaterial({ px = 2.6, freq = 0.7, dark = 1.0 }: { px?: number; freq?: number; dark?: number } = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uLinePx: { value: px }, uFreq: { value: freq }, uDark: { value: dark } },
    vertexShader: /* glsl */ `
      uniform float uLinePx, uFreq, uPx;
      ${NOISE}
      varying vec3 vW; varying float vDist;
      void main(){
        mat4 M = modelMatrix;
        #ifdef USE_INSTANCING
        M = modelMatrix * instanceMatrix;
        #endif
        vec4 w = M * vec4(position, 1.0);
        vec3 n = normalize(mat3(M) * normal);
        float dist = distance(w.xyz, cameraPosition);
        float press = 0.35 + 1.25 * smoothstep(0.25, 0.8, vn(w.xyz * uFreq));    // thick and thin
        w.xyz += n * uLinePx * press * uPx * dist;
        vW = w.xyz; vDist = dist;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uDark;
      varying vec3 vW; varying float vDist;
      void main(){
        float r = reveal(vW);
        float m = mist(vW, vDist);
        float dry = smoothstep(0.2, 0.55, vn(vW * vec3(2.0, 14.0, 2.0)));
        float a = r * (1.0 - m) * uDark * (0.7 + 0.3 * dry) * (1.0 - cloudAmt());
        a *= 1.0 - fogUp(vW, vDist);
        if (a < 0.02) discard;
        gl_FragColor = vec4(underwater(mix(paper(), uInk, a), vW, vDist, uTime), 1.0);
      }`,
    side: BackSide,
  });
}

/**
 * Brush strokes along polylines (torii beams, stair nosings, eaves): a ribbon expanded in screen
 * space so the brush keeps its width, textured with one stroke (pooled ends, dry body).
 */
export function strokeMaterial(brushTex: Texture, { px = 5 }: { px?: number } = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uBrush: { value: brushTex }, uLinePx: { value: px } },
    vertexShader: /* glsl */ `
      attribute vec3 aPrev, aNext; attribute float aSide, aU, aW, aSeed;
      uniform float uLinePx; uniform vec2 uRes;
      ${NOISE}
      varying vec3 vW; varying float vDist, vU, vSide, vSeed;
      vec2 scr(vec4 c){ return c.xy / c.w * uRes * 0.5; }
      void main(){
        vec4 c = projectionMatrix * viewMatrix * vec4(position, 1.0);
        vec4 cp = projectionMatrix * viewMatrix * vec4(aPrev, 1.0);
        vec4 cn = projectionMatrix * viewMatrix * vec4(aNext, 1.0);
        vec2 dir = scr(cn) - scr(cp);
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        vec2 nrm = vec2(-dir.y, dir.x);
        float press = 0.75 + 0.5 * vn(position * 0.8 + aSeed);
        float wob = (vn(position * 2.3 + aSeed * 3.0) - 0.5) * 1.6;
        vec2 off = nrm * (aSide * uLinePx * aW * press + wob);
        c.xy += off / (uRes * 0.5) * c.w;
        c.z -= 0.0006 * c.w;                         // sit on top of the edge it draws
        vW = position; vDist = distance(position, cameraPosition); vU = aU; vSide = aSide; vSeed = aSeed;
        gl_Position = c;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uBrush; uniform vec2 uPointer; uniform float uPointerR;
      varying vec3 vW; varying float vDist, vU, vSide, vSeed;
      void main(){
        float a = texture2D(uBrush, vec2(vU, vSide * 0.5 + 0.5)).a;
        // near the cursor (or finger) the brush lines take a little more ink
        a = min(1.0, a * (1.0 + 0.45 * (1.0 - smoothstep(0.25, 1.0, distance(gl_FragCoord.xy, uPointer) / uPointerR))));
        float r = reveal(vW);
        float m = mist(vW, vDist);
        a *= r * (1.0 - m) * (1.0 - cloudAmt()) * (1.0 - fogUp(vW, vDist)) * (1.0 - uUnder);
        if (a < 0.03) discard;
        gl_FragColor = vec4(uInk, a);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/** Build one geometry of ribbons from polylines [{p:[[x,y,z],..], w}]. */
export function strokeGeometry(lines: readonly { p: readonly (readonly [number, number, number])[]; w?: number }[], step = 0.18) {
  const P: number[] = [];
  const prev: number[] = [];
  const next: number[] = [];
  const side: number[] = [];
  const U: number[] = [];
  const W: number[] = [];
  const S: number[] = [];
  const idx: number[] = [];
  let base = 0;
  lines.forEach((ln, li) => {
    // resample the polyline at ~step metres
    const pts: Vector3[] = [];
    for (let i = 0; i < ln.p.length - 1; i++) {
      const a = new Vector3(...ln.p[i]);
      const b = new Vector3(...ln.p[i + 1]);
      const n = Math.max(1, Math.ceil(a.distanceTo(b) / step));
      for (let k = 0; k < n; k++) pts.push(a.clone().lerp(b, k / n));
    }
    pts.push(new Vector3(...ln.p[ln.p.length - 1]));
    let L = 0;
    const acc = [0];
    for (let i = 1; i < pts.length; i++) acc.push((L += pts[i].distanceTo(pts[i - 1])));
    pts.forEach((p, i) => {
      const pv = pts[Math.max(0, i - 1)];
      const nx = pts[Math.min(pts.length - 1, i + 1)];
      for (const s of [-1, 1]) {
        P.push(p.x, p.y, p.z);
        prev.push(pv.x, pv.y, pv.z);
        next.push(nx.x, nx.y, nx.z);
        side.push(s);
        U.push(L > 0 ? acc[i] / L : 0);
        W.push(ln.w ?? 1);
        S.push(li * 1.37);
      }
      if (i < pts.length - 1) {
        const v = base + i * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    });
    base += pts.length * 2;
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(P, 3));
  g.setAttribute('aPrev', new Float32BufferAttribute(prev, 3));
  g.setAttribute('aNext', new Float32BufferAttribute(next, 3));
  g.setAttribute('aSide', new Float32BufferAttribute(side, 1));
  g.setAttribute('aU', new Float32BufferAttribute(U, 1));
  g.setAttribute('aW', new Float32BufferAttribute(W, 1));
  g.setAttribute('aSeed', new Float32BufferAttribute(S, 1));
  g.setIndex(idx);
  return g;
}

/** A transparent ink-wash sheet (clouds, mist, splatters): paper-tinted or ink-tinted. */
export function washMaterial(map: Texture, { ink = 0.25, alpha = 0.8, paperTint = 1.0, reveal = true }: { ink?: number; alpha?: number; paperTint?: number; reveal?: boolean } = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uMap: { value: map }, uInkAmt: { value: ink }, uAlpha: { value: alpha }, uPT: { value: paperTint },
      uUseReveal: { value: reveal ? 1 : 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform sampler2D uMap; uniform float uInkAmt, uAlpha, uPT, uUseReveal;
      varying vec2 vUv; varying vec3 vW;
      void main(){
        float a = texture2D(uMap, vUv).a;
        float rim = smoothstep(0.15, 0.4, a) * (1.0 - smoothstep(0.4, 0.8, a));    // pigment pools at the rim
        vec3 P = paper();
        vec3 col = mix(P * uPT, uInk, uInkAmt * (0.6 + 0.8 * rim));
        float r = uUseReveal > 0.5 ? reveal(vW) : 1.0;
        float alpha = a * uAlpha * r * (1.0 - uUnder);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
}

/** The page behind everything: the washi itself, with a faint wash of sky. */
export function backgroundMaterial() {
  return new ShaderMaterial({
    uniforms: { ...shared, uSky: { value: 0.0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uSky;
      varying vec2 vUv;
      void main(){
        vec3 P = paper();
        float w = uSky * (0.06 + 0.1 * vn(vec3(vUv * vec2(3.0, 1.5), uTime * 0.01))) * smoothstep(0.3, 1.0, vUv.y);
        vec3 col = mix(P, uInk, w);
        // under the water: deep ink below, the light of the surface above, its bands rippling
        vec3 water = mix(UNDER_DEEP, vec3(0.3, 0.36, 0.38), smoothstep(0.2, 1.0, vUv.y));
        water += vec3(0.35, 0.4, 0.4) * underBands(vec3(vUv.x * 6.0, 0.0, vUv.y * 3.0), uTime) * smoothstep(0.45, 1.0, vUv.y) * 0.5;
        gl_FragColor = vec4(mix(col, water * mix(vec3(1.0), P / uPaperCol, 0.35), uUnder), 1.0);
      }`,
    depthWrite: false,
    depthTest: false,
  });
}
