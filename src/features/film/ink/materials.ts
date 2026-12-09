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
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  ZeroFactor,
  Vector2,
  Vector3,
  Vector4,
  type Side,
  type Texture,
} from 'three';
import { NOISE3_GLSL } from './noise';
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
  // the pond dive (Task 5f): how near the fall has come to the water (0 at rest .. 1 at it): its surface comes alive
  uDiveNear: { value: 0 },
  // under the pond's water (0 above .. 1 under): the ink-wash underwater view, and the water's surface height
  uUnder: { value: 0 },
  uSurface: { value: 0 },
  // the woken stall (Task 5e, wake.ts): its brush mark drawn in (0..1), its noren's swing (-1..1)
  uLitDraw: { value: 0 },
  // the pond woken (Task 5e): hovered or its key focused, it ripples (0..1)
  uPondWake: { value: 0 },
  // the view's layout (1 a phone's): the plaza's grove toned for the view it is seen in (review 5e, M5)
  uPhone: { value: 0 },
  // the pond dive (Task 5f): the ripple from where the water was struck (0..1 out), that point (pond-relative x, z),
  // and the light shafts under the water (1, 0 in the lite tier)
  uDiveRipple: { value: 0 },
  uDiveAt: { value: new Vector2() },
  uShafts: { value: 1 },
  // the dive settled under the water (0..1, Task 5f): the water's own view fills the screen behind its light
  uSettled: { value: 0 },
  /** How far the camera looks below (−) or above (+) the settled underwater view, in view heights (FilmScene). */
  uWaterTilt: { value: 0 },
  uLitSwing: { value: 0 },
  // the ground's canopy shade (Task 5e): a soft top-down map of the grove's shade over a box (x0, z0, w, d), and the mist's noise for its dapples
  uCanopy: { value: null as Texture | null },
  uShadeBox: { value: new Vector4(-70, -70, 140, 140) },
  uGroundNoise: { value: null as Texture | null },
  // the far mountains behind the torii (Task 5d), 0..1: while they show, the unpainted world beyond the
  // brush front is not drawn at all (it would cover them in paper), so they show over its hills
  uFar: { value: 0 },
  // the mountains' base height (m, x) in the world
  uFarBase: { value: new Vector2(0, 0) },
};

/**
 * Under the pond's water (Task 5b, spec §8i): everything sinks into a deep blue-grey ink with distance, and
 * bands of light, rippling from the surface, play over what is near. Mixed in by uUnder (0 above the water).
 */
/** The water's own colour as seen from in it (Task 5f): a function only, for a shader of its own. */
export const UNDER_WATER_GLSL = /* glsl */ `
// a deep ink blue-green below, lighter toward the surface above, by the height on the view (0 bottom .. 1 top),
// moved by how far the camera looks below or above the settled view (uWaterTilt, in view heights: Task 9, the dive
// looks straight down before it levels out, and there the whole view is the deep)
uniform float uWaterTilt;
vec3 waterDeep(float sy){
  sy += uWaterTilt;
  vec3 c = mix(vec3(0.05, 0.095, 0.105), vec3(0.17, 0.25, 0.26), smoothstep(0.0, 1.0, sy));
  return c + vec3(0.08, 0.1, 0.095) * smoothstep(0.7, 1.0, sy);
}`;

export const UNDER_GLSL = /* glsl */ `
uniform float uUnder, uSurface;
// what sinks into the distance under the water sinks into the water's own colour
${UNDER_WATER_GLSL}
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
  return mix(col, mix(lit, waterDeep(gl_FragCoord.y / uBuf.y), fog), uUnder);
}`;

const LIFT_GLSL = /* glsl */ `
// the woken stall's lift (Task 5e): about its base, near uLitAt (the same as inkMaterial's USE_LIFT)
vec3 woken(vec3 w, vec3 at, float lit){
  float n = 1.0 - smoothstep(3.0, 3.7, distance(w.xz, at.xz));
  float s = 1.0 + 0.04 * lit * n;
  return vec3(at.x + (w.x - at.x) * s, w.y * s, at.z + (w.z - at.z) * s);
}`;

const NOISE = NOISE3_GLSL;

/**
 * The cloud white-out, shared by every material: rolling ink-wash mist in screen space that
 * covers the page as uCloud goes 0 -> 1, rising from the bottom and the sides while uRise is on,
 * with a faint grey where its edge meets the drawing (the dried rim of a wash).
 */
export const CLOUD_GLSL = /* glsl */ `
uniform float uCloud, uRise, uTime; uniform vec2 uBuf;
${NOISE3_GLSL}
float cloudAmt(){
  vec2 sp = gl_FragCoord.xy / uBuf;
  vec2 q = sp * vec2(uBuf.x / uBuf.y, 1.0);
  float n = vnoise3(vec3(q * 2.6 + vec2(0.0, -uTime * 0.05), uTime * 0.03)) * 0.65 + vnoise3(vec3(q * 8.0, uTime * 0.06)) * 0.35;
  float bias = uRise * (0.6 * (1.0 - sp.y) + 0.5 * abs(sp.x - 0.5) * 2.0 - 0.45);
  return smoothstep(n - 0.12, n + 0.12, uCloud * 1.3 - 0.12 + bias * 0.55);
}
vec3 clouded(vec3 col, vec3 P){
  float a = cloudAmt();
  return mix(col, P, a) * (1.0 - 0.16 * a * (1.0 - a) * 4.0);
}`;

const COMMON = /* glsl */ `
uniform vec3 uSun, uInk, uPaperCol, uRevealC;
uniform sampler2D uPaper;
uniform float uPaperPx, uRevealR, uPx;
uniform vec2 uMist; uniform vec3 uFogUp; uniform float uFar; uniform vec2 uFarBase;
${NOISE}
${CLOUD_GLSL}
${UNDER_GLSL}
// inside the cloud sea: everything further than uFogUp.x .. .y (m) sinks into the cloud's paper
// white, the cloud cards included, so nothing meets anything with a hard edge (amount uFogUp.z)
float fogUp(vec3 w, float dist){
  return uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, dist + (vnoise3(w * 0.15) - 0.5) * 2.5);
}
// a dissolve that reads as dry brush on washi: a fine screen hash, clumped by the paper's grain
float grainHash(){
  vec2 f = floor(gl_FragCoord.xy);
  float h = fract(sin(dot(f, vec2(12.9898, 78.233))) * 43758.5453);
  return mix(h, vnoise3(vec3(gl_FragCoord.xy * 0.08, 0.0)), 0.5);
}
vec3 paper(){ return texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb; }
// the drawing-in front: 1 painted, 0 blank paper
float reveal(vec3 w){
  float d = distance(w, uRevealC);
  float n = vnoise3(w * 0.18) * 0.65 + vnoise3(w * 0.9) * 0.25 + vnoise3(w * 4.0) * 0.1;
  return smoothstep(uRevealR + 1.5, uRevealR - 1.5, d + (n - 0.5) * 9.0);
}
// layered mist: distance falls into three wash bands with ragged edges; above uFogUp.x the world
// sinks into the cloud sea (whatever climbs higher fades to paper)
float mist(vec3 w, float dist){
  float m = smoothstep(uMist.x, uMist.y, dist);

  float x = m * 3.0 + (vnoise3(w * 0.07) - 0.5) * 0.9;
  return clamp((floor(x) + smoothstep(0.3, 0.7, fract(x))) / 3.0, 0.0, 1.0);
}`;

const VERT = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying float vDist;
#if defined(USE_SWAY) || defined(USE_LIFT)
uniform vec3 uLitAt; uniform vec2 uLitFwd; uniform float uLit, uLitTop, uLitSwing, uTime;
#endif
#ifdef USE_TONE
attribute float aTone; varying float vTone;
#endif
#ifdef MY_UV
varying vec2 vUv2;
#endif
#ifdef USE_ACCENT
varying vec3 vL; varying vec3 vLN;
#endif
void main(){
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
  M = modelMatrix * instanceMatrix;
  #endif
  vec4 w = M * vec4(position, 1.0);
  #ifdef USE_LIFT
  // the woken stall lifts a touch from its base (Task 5e): stall, noren, lanterns and contour together
  float lnear = 1.0 - smoothstep(3.0, 3.7, distance(w.xz, uLitAt.xz));
  float lift = 1.0 + 0.04 * uLit * lnear;
  w.xz = uLitAt.xz + (w.xz - uLitAt.xz) * lift;
  w.y *= lift;
  #endif
  #ifdef USE_SWAY
  // the woken stall's noren swings once from its rail (wake.ts), more the lower it hangs, then hangs a little out
  float near = 1.0 - smoothstep(2.2, 3.2, distance(w.xz, uLitAt.xz));
  float hang = clamp((uLitTop * (1.0 + 0.04 * uLit) - w.y) / 1.1, 0.0, 1.0);
  w.xz += uLitFwd * (0.08 * uLit + 0.4 * uLitSwing) * hang * hang * near;
  w.y += 0.06 * hang * near * abs(uLitSwing);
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
  #ifdef USE_ACCENT
  vL = position; vLN = normal;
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
  /** Stone paving (Task 5d): mostly paper, each stone its own light wash, a little darker toward its joints. */
  stone?: boolean;
  /** With an accent (the torii): where its beams start (m, in its own frame), so the brush runs along each member. */
  beamY?: number;
  /**
   * The terrain only (Task 5d): where it is not painted yet, it is not drawn while the far mountains show. A
   * define, so every other opaque draw keeps its early depth test (no discard in its program).
   */
  hole?: boolean;
  /** A stall's (Task 5e): it lifts when woken, and drops back a little while another is. */
  lift?: boolean;
  /** The ground (Task 5e): soft canopy shade and its dapples instead of the wash bands, and the woken stall's pool of light. */
  ground?: boolean;
}

export function inkMaterial({ tone = 0.3, shade = 0.55, accent = null, map = null, vertexTone = false, glow = null, side = FrontSide, sway = false, stone = false, beamY = 2.2, hole = false, lift = false, ground = false }: InkOptions = {}) {
  return new ShaderMaterial({
    uniforms: {
      ...shared,
      uTone: { value: tone },
      uShade: { value: shade },
      uAccent: { value: accent ? new Vector3(...accent) : new Vector3() },
      uMap: { value: map },
      uGlow: { value: glow ? new Vector3(...glow) : new Vector3() },
      uBeamY: { value: beamY },
    },
    defines: { ...(accent ? { USE_ACCENT: '' } : {}), ...(map ? { USE_MAP: '' } : {}), ...(vertexTone ? { USE_TONE: '' } : {}),
      ...(map ? { MY_UV: '' } : {}), ...(glow ? { USE_GLOW: '' } : {}), ...(sway ? { USE_SWAY: '' } : {}), ...(stone ? { USE_STONE: '' } : {}), ...(hole ? { USE_HOLE: '' } : {}), ...(lift ? { USE_LIFT: '' } : {}), ...(ground ? { USE_GROUND: '' } : {}) },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uTone, uShade, uLit, uBeamY; uniform vec3 uAccent, uGlow, uLitAt; uniform vec2 uLitFwd; uniform sampler2D uMap, uCanopy, uGroundNoise; uniform vec4 uShadeBox;
      varying vec3 vW; varying vec3 vN; varying float vDist;
      #ifdef USE_ACCENT
      varying vec3 vL; varying vec3 vLN;
      #endif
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
        #ifdef USE_STONE
        // each stone (about 0.8 x 0.5 m, offset rows) its own pale wash, darker toward its joints
        vec2 sq = vec2(vW.x * 1.25 + floor(vW.z * 2.0) * 0.5, vW.z * 2.0);
        vec2 cell = floor(sq), f = fract(sq) - 0.5;
        float own = fract(sin(dot(cell, vec2(41.3, 289.1))) * 43758.5453);
        float joint = smoothstep(0.28, 0.5, max(abs(f.x) * 0.9, abs(f.y)));
        d += own * 0.08 + joint * 0.05 + (vnoise3(vW * 3.0) - 0.5) * 0.04;
        d += (1.0 - smoothstep(0.4, 0.8, abs(N.y))) * 0.13;   // the risers a shade deeper than the treads: the steps read
        #endif
        #ifdef USE_GROUND
        // the ground (Task 5e) is the plaza's only: round it (x within ±65 m, z -70 .. 45, an 8 m fade) and facing up
        // (review 5e, I1: the climb's hillside keeps its wash bands, as approved; the shade map is never read off its box)
        float region = (1.0 - smoothstep(57.0, 65.0, abs(vW.x))) * (1.0 - smoothstep(37.0, 45.0, vW.z)) * smoothstep(-70.0, -62.0, vW.z);
        float up = smoothstep(0.55, 0.85, N.y) * region;
        #else
        float up = 0.0;
        #endif
        float band = 0.0;
        float streak = 0.5;
        if (up < 0.999) {
          // three or four wash bands with soft, wandering edges
          float x = d * 3.4 + (vnoise3(vW * 0.9) - 0.5) * 0.55;
          band = (floor(x) + smoothstep(0.32, 0.68, fract(x))) / 3.4;
          // dry brush in the shadow bands: streaks the brush skipped
          streak = vnoise3(vec3(vW.x * 1.3 + vW.z * 0.7, vW.y * 9.0, vW.z * 1.3 - vW.x * 0.4));
          band *= mix(1.0, 0.72 + 0.4 * smoothstep(0.25, 0.75, streak), smoothstep(0.35, 0.7, band));
        }
        #ifdef USE_GROUND
        if (up > 0.001) {
          // no wash bands there (thresholded lattice noise read as square texels), but the grove's shade, soft and
          // filtered, broken into large dapples where the canopy lets light through; open paper elsewhere
          vec2 gq = (vW.xz - uShadeBox.xy) / uShadeBox.zw;
          float shade = texture2D(uCanopy, gq).r;
          float dap = dot(texture2D(uGroundNoise, vW.xz * 0.035).rg, vec2(0.6, 0.4)) * 0.6 + texture2D(uGroundNoise, vW.xz * 0.09 + 0.31).r * 0.4;
          float g = shade * (0.4 + 0.8 * smoothstep(0.38, 0.72, dap));
          band = mix(band, 0.3 * g + 0.03 * smoothstep(0.45, 0.8, dap), up);
        }
        #endif
        float r = reveal(vW);
        float m = mist(vW, vDist);
        #ifdef USE_HOLE
        // not painted yet (beyond the brush front, or lost in the mist) while the far mountains show: not drawn,
        // so the hills' paper never covers them (only the terrain has this: review 5d, I2, early-Z elsewhere)
        if (uFar > 0.0 && r * (1.0 - m) < 0.01) discard;
        #endif
        vec3 P = paper();
        float dens = clamp(band, 0.0, 1.0) * (1.0 - m) * r;
        float front = r * (1.0 - r) * 4.0 * (1.0 - m);          // the wet edge of the advancing brush
        dens = max(dens, front * 0.22);
        vec3 col = mix(P, uInk, dens);
        #ifdef USE_GROUND
        // the woken stall's lanterns pool warm light on the ground in front of it
        vec2 pc = uLitAt.xz + uLitFwd * 2.3;
        float pool = uLit * exp(-dot(vW.xz - pc, vW.xz - pc) / 5.5) * smoothstep(0.55, 0.85, N.y);
        col = mix(col, col * vec3(1.06, 0.86, 0.62), pool * 0.55);
        #endif
        #ifdef USE_ACCENT
        // vermilion laid on with a brush (Task 5d): the grain runs along each member (up a post, across a beam),
        // dry where the brush skipped, a darker wash pooling toward the feet and under the beams, a wet contour
        // where the surface turns away, and dappled light through the trees
        vec3 LN = normalize(vLN);
        bool beam = vL.y > uBeamY && (abs(LN.y) > 0.7 || abs(LN.z) > 0.85);
        vec3 gq = beam ? vec3(vL.x * 0.6, vL.y * 22.0, vL.z * 22.0) : vec3(vL.x * 22.0, vL.y * 0.55, vL.z * 22.0);
        float grain = vnoise3(gq) * 0.6 + vnoise3(gq * 2.7 + 3.1) * 0.4;
        float dry = smoothstep(0.62, 0.86, grain);                         // streaks the brush skipped: paper shows
        float wet = smoothstep(0.3, 0.05, grain);                          // where it pressed: deeper pigment
        float feet = beam ? 1.0 : mix(0.6, 1.0, smoothstep(0.0, 1.6, vL.y));
        float under = LN.y < -0.6 ? 0.68 : 1.0;
        vec3 V = normalize(cameraPosition - vW);
        float contour = smoothstep(0.42, 0.08, abs(dot(N, V)));
        float dapple = smoothstep(0.58, 0.8, vnoise3(vW * vec3(0.9, 0.5, 0.9) + vec3(0.0, 0.0, uTime * 0.02))) * step(0.0, dot(N, uSun));
        vec3 acc = uAccent * (1.0 - 0.62 * smoothstep(0.12, 0.8, band)) * (0.9 + 0.16 * smoothstep(0.3, 0.7, streak));
        acc *= feet * under * (1.0 - 0.3 * wet) * (1.0 + 0.14 * dapple);
        acc = mix(acc, uInk / uPaperCol * 1.4, 0.55 * contour);
        acc = mix(acc, uPaperCol, 0.4 * dry);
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
        #ifdef USE_LIFT
        // while another stall is woken, this one drops back a little toward the paper
        float other = smoothstep(3.0, 3.7, distance(vW.xz, uLitAt.xz)) * uLit;
        col = mix(col, P, 0.14 * other);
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
export function hullMaterial({ px = 2.6, freq = 0.7, dark = 1.0, lift = false }: { px?: number; freq?: number; dark?: number; lift?: boolean } = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uLinePx: { value: px }, uFreq: { value: freq }, uDark: { value: dark } },
    defines: lift ? { USE_LIFT: '' } : {},
    vertexShader: /* glsl */ `
      uniform float uLinePx, uFreq, uPx, uLit; uniform vec3 uLitAt;
      ${NOISE}
      ${LIFT_GLSL}
      varying vec3 vW; varying float vDist;
      void main(){
        mat4 M = modelMatrix;
        #ifdef USE_INSTANCING
        M = modelMatrix * instanceMatrix;
        #endif
        vec4 w = M * vec4(position, 1.0);
        #ifdef USE_LIFT
        w.xyz = woken(w.xyz, uLitAt, uLit);
        #endif
        vec3 n = normalize(mat3(M) * normal);
        float dist = distance(w.xyz, cameraPosition);
        float press = 0.35 + 1.25 * smoothstep(0.25, 0.8, vnoise3(w.xyz * uFreq));    // thick and thin
        w.xyz += n * uLinePx * press * uPx * dist;
        vW = w.xyz; vDist = dist;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uDark, uLit; uniform vec3 uLitAt;
      varying vec3 vW; varying float vDist;
      void main(){
        float r = reveal(vW);
        float m = mist(vW, vDist);
        float dry = smoothstep(0.2, 0.55, vnoise3(vW * vec3(2.0, 14.0, 2.0)));
        float a = r * (1.0 - m) * uDark * (0.7 + 0.3 * dry) * (1.0 - cloudAmt());
        #ifdef USE_LIFT
        a *= 1.0 - 0.14 * smoothstep(3.0, 3.7, distance(vW.xz, uLitAt.xz)) * uLit;   // the others drop back
        #endif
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
      uniform float uLinePx, uLit; uniform vec2 uRes; uniform vec3 uLitAt;
      ${NOISE}
      ${LIFT_GLSL}
      varying vec3 vW; varying float vDist, vU, vSide, vSeed;
      vec2 scr(vec4 c){ return c.xy / c.w * uRes * 0.5; }
      void main(){
        // the woken stall's roof lines lift with it (Task 5e)
        vec3 pos = woken(position, uLitAt, uLit);
        vec4 c = projectionMatrix * viewMatrix * vec4(pos, 1.0);
        vec4 cp = projectionMatrix * viewMatrix * vec4(woken(aPrev, uLitAt, uLit), 1.0);
        vec4 cn = projectionMatrix * viewMatrix * vec4(woken(aNext, uLitAt, uLit), 1.0);
        vec2 dir = scr(cn) - scr(cp);
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        vec2 nrm = vec2(-dir.y, dir.x);
        float press = 0.75 + 0.5 * vnoise3(position * 0.8 + aSeed);
        float wob = (vnoise3(position * 2.3 + aSeed * 3.0) - 0.5) * 1.6;
        vec2 off = nrm * (aSide * uLinePx * aW * press + wob);
        c.xy += off / (uRes * 0.5) * c.w;
        c.z -= 0.0006 * c.w;                         // sit on top of the edge it draws
        vW = pos; vDist = distance(pos, cameraPosition); vU = aU; vSide = aSide; vSeed = aSeed;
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

/**
 * The far mountains (Task 5d): ridge after ridge behind the torii, each a wet wash, darkest along its crest and
 * dissolving downward into the mist, lighter with distance, a few dry texture strokes down the near slopes.
 * One quad a layer (`aLayer` 0 near .. 2 far), each facing the climb; the crest is a function of world x.
 * Drawn over the paper, the nearer ridges over the farther (alpha, back to front), faded by uFar and the cloud sea.
 */
export function mountainMaterial() {
  return new ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute float aLayer; varying vec3 vW; varying float vLayer;
      void main(){ vLayer = aLayer; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec3 vW; varying float vLayer;
      float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
      float n1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
      // a crest line (m above the layer's base): soft ridges, a few sharper peaks, one tall one per layer
      float crest(float x, float k){
        float s = 0.0, a = 0.5, f = 1.0 / (220.0 + 160.0 * k);
        for (int i = 0; i < 5; i++) { float n = n1(x * f + k * 17.3); s += a * (1.0 - abs(n * 2.0 - 1.0)); a *= 0.5; f *= 2.13; }
        return s;
      }
      void main(){
        float k = vLayer;
        // per layer: the crest's height above the base (m), where its tallest peak stands (x), how dark its wash
        float amp = mix(130.0, 520.0, k * 0.5);
        float peakX = k < 0.5 ? 150.0 : k < 1.5 ? -260.0 : 90.0;
        float peakW = mix(150.0, 420.0, k * 0.5);
        float peak = exp(-pow((vW.x - peakX) / peakW, 2.0)) * mix(0.7, 1.25, k * 0.5);
        float base = uFarBase.x;
        // above the highest a crest can reach (0.35 + 0.65 + 1.25 amp, its wet edge): sky, nothing to compute
        if (vW.y > base + amp * 2.25 + 40.0 || uFar <= 0.0) discard;
        float top = base + amp * (0.35 + 0.65 * crest(vW.x, k)) + amp * peak;
        float y = vW.y + (vnoise3(vW * vec3(0.03, 0.03, 0.0)) - 0.5) * 9.0 * (1.0 + k);   // a wet, wandering edge
        float inside = smoothstep(top + 2.5 + 3.0 * k, top - 3.0 - 4.0 * k, y);
        // the wash: darkest just under the crest, fading down into the mist (wet into wet)
        float depth = clamp((top - y) / amp, 0.0, 1.0);
        float wash = mix(1.0, 0.12, smoothstep(0.0, 0.85, depth)) * (0.8 + 0.35 * vnoise3(vW * 0.012 + k * 5.0));
        // dry texture strokes down the near slopes (cun): broken vertical streaks under the crest
        float cun = smoothstep(0.62, 0.9, vnoise3(vec3(vW.x * 0.09, vW.y * 0.008, k * 3.0))) * smoothstep(0.55, 0.05, depth) * (1.0 - k * 0.45);
        float tone = mix(0.62, 0.17, k * 0.5) * wash + cun * 0.22;
        // the mist the bases sink into, a band that wanders
        float mistUp = smoothstep(base + 10.0, base + amp * 0.75, vW.y + (vnoise3(vW * 0.02) - 0.5) * 40.0);
        float a = inside * mistUp * uFar * (1.0 - uFogUp.z);
        if (a < 0.01) discard;
        gl_FragColor = vec4(mix(paper(), uInk, clamp(tone, 0.0, 0.85)), a);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * Sumi-e mist (Task 5d), shared by the cloud cards and the veil: a field of soft masses from the mist noise
 * (textures.ts `mistNoise`), domain-warped so its edges wander like wet ink on washi.
 */
const MIST_GLSL = /* glsl */ `
uniform sampler2D uNoise;
float mfbm(vec2 p){ return dot(texture2D(uNoise, p), vec4(0.5, 0.26, 0.15, 0.09)); }
float mistField(vec2 p){
  vec2 w = texture2D(uNoise, p * 0.41 + 0.17).ga - 0.5;
  return mfbm(p + w * 0.42);
}`;

/**
 * Clouds that live in the world (Task 5d): camera-facing cards, each a band of mist — a soft mass whose edge
 * is eroded by the noise (wet into the paper, never a drawn outline), paper-white, with only a faint grey wash
 * on its underside. Each card's own noise drifts slowly sideways. They fade as the camera comes within `near`
 * (nothing clips against the lens) and sink into the cloud sea with distance. (The plaza's clouds have their own:
 * plazaCloudMaterial.)
 */
export function cloudMaterial(noise: Texture, { near = [1.5, 8.0], drift = 0 }: { near?: [number, number]; drift?: number } = {}) {
  return new ShaderMaterial({
    uniforms: { ...shared, uNoise: { value: noise }, uVis: { value: 1 }, uNear: { value: new Vector2(...near) }, uDrift: { value: drift } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec2 iSize; attribute float iK, iSoft;
      uniform float uTime, uDrift;
      varying vec2 vUv; varying float vK, vDist, vSoft, vAsp;
      void main(){
        // a slow drift, never further than uDrift (clouds.ts keeps that much more clear of the gates)
        vec3 c = iPos + vec3(sin(uTime * 0.07 + iK * 6.283), 0.0, cos(uTime * 0.05 + iK * 4.0)) * uDrift * 0.7071;
        vec3 toCam = cameraPosition - c;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = normalize(cross(toCam, right));
        vec3 w = c + right * position.x * iSize.x + up * position.y * iSize.y;
        vUv = uv; vK = iK; vSoft = iSoft; vAsp = iSize.x / iSize.y; vDist = distance(w, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPaper; uniform vec3 uInk, uFogUp; uniform float uPaperPx, uVis, uTime; uniform vec2 uNear;
      ${MIST_GLSL}
      varying vec2 vUv; varying float vK, vDist, vSoft, vAsp;
      void main(){
        vec2 e = (vUv - 0.5) * 2.0;
        // the card's own patch of mist, scaled to its shape (a little stretched along the band), drifting
        vec2 np = vec2(vUv.x * vAsp * 0.55, vUv.y) * 0.42 + vK * vec2(7.31, 3.17) + vec2(uTime * 0.006, 0.0);
        float n = mistField(np);
        float body = 1.0 - length(e);
        float dens = body * 1.2 + (n - 0.48) * 1.35 - vSoft * 0.2;
        float a = smoothstep(0.0, 0.45, dens);
        // only the underside takes a faint grey wash
        float under = smoothstep(0.2, -0.75, e.y + (n - 0.5) * 0.7);
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        // inside, a pale mottle where the mist thins (never one flat white), and the underside's grey wash
        float thin = smoothstep(0.62, 0.3, n) * smoothstep(0.05, 0.5, dens);
        vec3 col = mix(P * 1.015, uInk, (0.012 + 0.018 * thin + 0.2 * under * smoothstep(0.05, 0.6, dens)) * (1.0 - 0.6 * vSoft));
        col = mix(col, P, uFogUp.z * smoothstep(uFogUp.x, uFogUp.y, vDist) * 0.85);   // the sea swallows the far ones too
        // a wisp between the pillars is felt near: far up the tunnel it is gone (never pasted on the gates ahead)
        float alpha = a * (1.0 - 0.35 * vSoft) * smoothstep(uNear.x, uNear.y, vDist) * (1.0 - vSoft * smoothstep(6.0, 12.0, vDist)) * uVis;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * The plaza's clouds (Task 8, point 4; clouds.ts `plazaClouds`): flat sheets of mist lying in the air, world-aligned (they
 * never turn with the camera), each parting on its own ramp of the descent (iPart: from, to in vh after the cut; its
 * slide x, z in m): thinning and sliding away from the view's axis as `uDescent` (vh after the cut) passes through it,
 * exactly as clouds.ts `plazaCloudAt` has it. They fade as the camera comes within `near` m (falling through a layer).
 *
 * Mist is the paper (review 8, I2, and its round 2; the owner saw the old grey modelling as dark smudges, and, before,
 * clouds that showed "como manchas blancas"): a cloud veils what it covers toward the scene's own paper (the washi the
 * ground and sky are painted with), never past it. Drawn premultiplied over what is behind, its source the paper less a
 * faint wash: dst × (1 − a) + a × P × (1 − w), w at most CLOUD_WASH. So it is never lighter than paper; over anything
 * darker than paper (the pond, the roofs, the trees, the fence) it only lightens, toward paper; and over bare paper it
 * shows only as that faint, low-frequency wash (at most CLOUD_WASH darker), so its forms read on open ground without
 * ever reading as a smudge or a white blot. One draw call. `plazaCloudInk` is what it writes (materials.test pins it).
 */
/** The most a plaza cloud's wash darkens bare paper (a share of it): faint, so a form reads, never a smudge. */
export const CLOUD_WASH = 0.04;

/**
 * What a plaza cloud writes for one channel (premultiplied), its paper channel `paper`, its coverage `a` and its wash
 * (capped at CLOUD_WASH): [colour, alpha]. The shader computes the same (plazaCloudMaterial). Pure.
 */
export function plazaCloudInk(paper: number, a: number, wash: number): [number, number] {
  const w = Math.min(wash, CLOUD_WASH);
  return [paper * (1 - w) * a, a];
}

export function plazaCloudMaterial(noise: Texture, near: [number, number] = [2.0, 9.0]) {
  return new ShaderMaterial({
    uniforms: { ...shared, uNoise: { value: noise }, uVis: { value: 1 }, uNear: { value: new Vector2(...near) }, uDescent: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec2 iSize; attribute float iK; attribute vec4 iPart;
      uniform float uDescent;
      varying vec2 vUv; varying float vK, vDist, vAsp, vLeft;
      void main(){
        float k = clamp((uDescent - iPart.x) / (iPart.y - iPart.x), 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        vec3 c = iPos + vec3(iPart.z, 0.0, iPart.w) * k;
        vec3 w = c + vec3(position.x * iSize.x, 0.0, -position.y * iSize.y);
        vUv = uv; vK = iK; vAsp = iSize.x / iSize.y; vLeft = 1.0 - k * k; vDist = distance(w, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPaper; uniform float uPaperPx, uVis, uTime; uniform vec2 uNear;
      ${MIST_GLSL}
      varying vec2 vUv; varying float vK, vDist, vAsp, vLeft;
      void main(){
        vec2 e = (vUv - 0.5) * 2.0;
        vec2 np = vec2(vUv.x * vAsp * 0.55, vUv.y) * 0.42 + vK * vec2(7.31, 3.17) + vec2(uTime * 0.004, 0.0);
        float n = mistField(np);
        float body = 1.0 - length(e);
        // parting, it thins from its edges in as well as fading
        float dens = body * 1.1 + (n - 0.5) * 1.8 - (1.0 - vLeft) * 0.3;
        // (and nothing at the sheet's own edge, whatever the noise: never a straight line)
        float a = smoothstep(0.0, 0.55, dens) * (1.0 - smoothstep(0.62, 0.98, length(e))) * vLeft * smoothstep(uNear.x, uNear.y, vDist) * uVis;
        // its wash: soft, a little more on one side of each form (away from the light), never a rim, and mottled by the
        // mist's own noise so a dense bank keeps a texture of its own (never a flat sheet of paper: Task 5d)
        float under = smoothstep(0.35, -0.75, e.y + (n - 0.5) * 0.35);
        // (the mottle a step finer than the form's own noise: a bank of mist over bare paper reads by it, Task 5d)
        float m = dot(texture2D(uNoise, np * 0.9 + 0.53).gb, vec2(0.6, 0.4));
        float wash = ${CLOUD_WASH.toFixed(3)} * smoothstep(0.38, 0.68, m + 0.35 * (n - 0.5) + 0.2 * under);
        // (and never quite opaque: what it veils still shows through it a little)
        a *= 0.88;
        if (a < 0.004) discard;
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        // premultiplied toward the paper less its wash (plazaCloudInk): never past paper, never more than the wash darker
        float w = min(wash, ${CLOUD_WASH.toFixed(3)});
        gl_FragColor = vec4(P * (1.0 - w) * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
  });
}

/**
 * The veil (Task 5d): flying through the cloud bank. A bright wash of paper over the whole view, a hint of light
 * ahead, and three layers of mist streaming outward from ahead at their own pace, as forward motion through
 * cloud does: each zooms from one to two and fades in and out (so the stream never ends), the farther a layer
 * the smaller its forms and the greyer its wash, the nearer the larger, near-white wisps over it; a grey wash
 * on each mass's underside (from its screen derivative: no second pass). Six noise fetches a pixel. Its phase
 * (uFlow) follows the scroll, so it runs on unbroken across the hidden cut it covers; uVeil is how much of the
 * view it takes (1: all of it, paper-bright, never a flat grey).
 */
export function veilMaterial(noise: Texture) {
  return new ShaderMaterial({
    uniforms: { ...shared, uNoise: { value: noise }, uVeil: { value: 0 }, uFlow: { value: 0 } },
    vertexShader: /* glsl */ `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPaper; uniform vec3 uInk; uniform float uPaperPx, uVeil, uFlow, uTime; uniform vec2 uBuf;
      ${MIST_GLSL}
      // one layer laid over (premultiplied colour c, coverage a)
      void over(inout vec3 c, inout float a, vec3 col, float k){ c = mix(c, col, k); a = k + a * (1.0 - k); }
      void main(){
        // in the view's shorter side, centred a little above the middle (where the climb looks)
        vec2 q = (gl_FragCoord.xy - uBuf * vec2(0.5, 0.52)) / min(uBuf.x, uBuf.y);
        float r = length(q);
        vec3 P = texture2D(uPaper, gl_FragCoord.xy * uPaperPx).rgb;
        // the bank's own light: paper-bright, brightest ahead, a breath of grey toward the edges
        vec3 c = P * mix(0.955, 1.03, exp(-r * r * 2.2));
        float a = smoothstep(0.0, 0.85, uVeil) * 0.85;
        // the three layers (each keeps its own patch of mist as it streams), then laid farthest first
        float ps[3]; vec3 cs[3]; float ks[3];
        for (int i = 0; i < 3; i++) {
          float p = fract(uFlow + float(i) / 3.0);
          float w = sin(p * 3.14159);
          vec2 pq = q / exp2(p) * vec2(0.42, 1.05) * 0.8 + vec2(float(i) * 0.37 + uTime * (0.003 + 0.004 * p), float(i) * 0.61);
          float d = mistField(pq);
          float mass = smoothstep(0.36, 0.68, d);
          float under = smoothstep(0.0, 0.25, dFdy(d) * min(uBuf.x, uBuf.y) * 0.07) * mass;
          // far: a pale grey wash; near: near-white wisps (the paper, brighter); undersides a little greyer
          ps[i] = p;
          cs[i] = mix(mix(P * 0.86, P * 1.05, p * p), uInk, 0.12 * under);
          ks[i] = mass * w * mix(0.6, 0.95, p) * clamp(uVeil * 1.4, 0.0, 1.0);
        }
        int i0 = ps[0] <= ps[1] && ps[0] <= ps[2] ? 0 : ps[1] <= ps[2] ? 1 : 2;
        int i2 = ps[0] > ps[1] && ps[0] > ps[2] ? 0 : ps[1] > ps[2] ? 1 : 2;
        int i1 = 3 - i0 - i2;
        for (int n = 0; n < 3; n++) {
          int i = n == 0 ? i0 : n == 1 ? i1 : i2;
          over(c, a, i == 0 ? cs[0] : i == 1 ? cs[1] : cs[2], i == 0 ? ks[0] : i == 1 ? ks[1] : ks[2]);
        }
        if (a < 0.01) discard;
        gl_FragColor = vec4(min(c, vec3(1.0)), a);
      }`,
    transparent: true,
    depthWrite: false,
    depthTest: false,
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
        float w = uSky * (0.06 + 0.1 * vnoise3(vec3(vUv * vec2(3.0, 1.5), uTime * 0.01))) * smoothstep(0.3, 1.0, vUv.y);
        vec3 col = mix(P, uInk, w);
        // under the water: its own colour, deep below, lighter toward the surface (its light: world.ts waterLight)
        vec3 water = waterDeep(vUv.y);
        gl_FragColor = vec4(mix(col, water * mix(vec3(1.0), P / uPaperCol, 0.35), uUnder), 1.0);
      }`,
    depthWrite: false,
    depthTest: false,
  });
}
