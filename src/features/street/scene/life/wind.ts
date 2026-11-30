import { Vector3, type IUniform, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import { SIGHT_GLSL } from './sightline';

/*
 * The life layer's one clock (spec §8.4). Every animated material reads
 * `uTime` and `uGust` from these shared uniform objects, so one write per
 * frame (`tickLife`) moves the whole street, and a frozen clock (`?still=`)
 * freezes all of it.
 *
 * A `Motion` is a vertex displacement in object space. A moving mesh and its
 * inverted-hull outline (outline.ts) get the SAME Motion, injected right
 * before <project_vertex>: after the hull's push along `outlineNormal`, so the
 * ink line is displaced (and rotated) with the mesh and never detaches.
 */

export const windUniforms = { uTime: { value: 0 }, uGust: { value: 0 } };

/** Gust strength 0..1: a smooth, never-repeating swell of a few incommensurate sines. */
export function gustAt(time: number): number {
  const g = 0.45 + 0.3 * Math.sin(time * 0.21) + 0.18 * Math.sin(time * 0.37 + 1.3) + 0.1 * Math.sin(time * 0.83 + 0.4);
  return Math.min(Math.max(g, 0), 1);
}

/** Moves the life clock: called once per frame by the scene's heartbeat. */
export function tickLife(time: number): void {
  windUniforms.uTime.value = time;
  windUniforms.uGust.value = gustAt(time);
}

/** Shared GLSL: the clock, a hash and the world origin of the object or instance. */
export const LIFE_GLSL = /* glsl */ `
uniform float uTime;
uniform float uGust;
float lifeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 lifeAnchor() {
#ifdef USE_INSTANCING
  return (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#else
  return (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#endif
}
`;

/**
 * A lantern swings on its hook: a few degrees, out of phase per lantern (by
 * its hook position), wider and leaning when the gust swells. Its light
 * flickers ±8%. `swing` rotates a point about the hook (the kit origin).
 */
export const LANTERN_GLSL = /* glsl */ `
vec2 lanternSway(vec3 hook) {
  float ph = lifeHash(hook.xz) * 6.2831;
  float amp = 0.03 + 0.045 * uGust;
  return vec2(
    sin(uTime * 1.21 + ph) * amp + uGust * 0.035,
    sin(uTime * 0.93 + ph * 1.7) * amp * 0.55
  );
}
vec3 swing(vec3 p, vec2 a) {
  float cx = cos(a.x);
  float sx = sin(a.x);
  p = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  float cz = cos(a.y);
  float sz = sin(a.y);
  return vec3(p.x * cz - p.y * sz, p.x * sz + p.y * cz, p.z);
}
float lanternFlicker(vec3 hook) {
  float ph = lifeHash(hook.xz + 3.17) * 6.2831;
  float n = 0.5 * sin(uTime * 2.3 + ph) + 0.3 * sin(uTime * 5.9 + ph * 2.0) + 0.2 * sin(uTime * 12.7 + ph * 3.0);
  return 1.0 + 0.08 * n;
}
`;

export interface Motion {
  /** Part of the program cache key: the GLSL differs per key (uniform values may not). */
  key: string;
  uniforms: Record<string, IUniform>;
  /** Declarations after <common>. */
  header: string;
  /** Statements on `transformed` (object space), just before <project_vertex>. */
  body: string;
  /** Statements on `vColor`, after <color_vertex>: the mesh's own material only, never its outline. */
  color?: string;
  /**
   * Dissolve (ordered dither) within this distance of the camera, metres:
   * fully gone at [0], whole from [1]. Mesh and outline alike, so a passer-by
   * right beside the camera never fills the frame.
   */
  nearFade?: [number, number];
  /**
   * A further dissolve factor, 0 (gone) .. 1 (whole): a GLSL float expression
   * in the vertex shader (it may use the header's functions). Mesh and outline alike.
   */
  fade?: string;
}

/** A 4x4 Bayer threshold in 0..1 for the screen-door dissolve. */
const DITHER_GLSL = /* glsl */ `
varying float vLifeFade;
float lifeBayer(vec2 p) {
  ivec2 q = ivec2(mod(floor(p), 4.0));
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[q.x + q.y * 4]) + 0.5) / 16.0;
}
`;

/** Injects a Motion into a built-in material's shader (both the mesh and its hull call this). */
export function injectMotion(shader: WebGLProgramParametersWithUniforms, motion: Motion, withColor: boolean): void {
  Object.assign(shader.uniforms, windUniforms, motion.uniforms);
  let vertex = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${LIFE_GLSL}\n${motion.header}`)
    .replace('#include <project_vertex>', `${motion.body}\n#include <project_vertex>`);
  if (withColor && motion.color) vertex = vertex.replace('#include <color_vertex>', `#include <color_vertex>\n${motion.color}`);
  if (motion.nearFade || motion.fade) {
    const near = motion.nearFade
      ? `smoothstep(${motion.nearFade[0].toFixed(3)}, ${motion.nearFade[1].toFixed(3)}, length(mvPosition.xyz))`
      : '1.0';
    vertex = vertex
      .replace('#include <common>', '#include <common>\nvarying float vLifeFade;')
      .replace('#include <project_vertex>', `#include <project_vertex>\nvLifeFade = ${near} * (${motion.fade ?? '1.0'});`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DITHER_GLSL}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vLifeFade < 0.999 && lifeBayer(gl_FragCoord.xy) > vLifeFade) discard;');
  }
  shader.vertexShader = vertex;
}

/** Gives a material a Motion (chained after any onBeforeCompile it already has). */
export function applyMotion<T extends Material>(material: T, motion: Motion): T {
  const before = material.onBeforeCompile.bind(material);
  const base = material.type;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    injectMotion(shader, motion, true);
  };
  material.customProgramCacheKey = () => `street-life|${base}|${motion.key}`;
  material.needsUpdate = true;
  return material;
}

export interface WindOptions {
  /** Metres the most mobile vertex (motion = 1) travels at full gust. */
  amplitude: number;
  /** Base angular frequency, rad/s. */
  frequency: number;
  /**
   * `top`: hangs from its top (noren, shutter, paper): the `motion` weight is
   * 0 on the hang line and 1 at the hem; it ripples out of its plane (kit +X).
   * `bottom`: stands on its base: the weight grows with height; it sways.
   */
  anchor: 'top' | 'bottom';
}

const WIND_HEADER = /* glsl */ `
attribute float motion;
uniform float uWindAmp;
uniform float uWindFreq;
`;

const WIND_TOP = /* glsl */ `
{
  vec3 lifeA = lifeAnchor();
  float ph = lifeHash(lifeA.xz) * 6.2831;
  float w = motion * motion;
  float gust = 0.35 + 0.65 * uGust;
  float wave = sin(uTime * uWindFreq + position.z * 5.0 + ph) * gust + 0.4 * uGust;
  float flutter = 0.22 * sin(uTime * uWindFreq * 2.3 + position.z * 9.0 + ph * 1.3);
  transformed.x += w * uWindAmp * (wave + flutter);
  transformed.z += w * uWindAmp * 0.2 * sin(uTime * uWindFreq * 0.7 + ph);
  transformed.y += w * uWindAmp * 0.15 * abs(wave);
}
`;

const WIND_BOTTOM = /* glsl */ `
{
  vec3 lifeA = lifeAnchor();
  float ph = lifeHash(lifeA.xz) * 6.2831;
  float w = motion * motion;
  float gust = 0.4 + 0.6 * uGust;
  transformed.z += w * uWindAmp * sin(uTime * uWindFreq + ph) * gust;
  transformed.x += w * uWindAmp * 0.5 * sin(uTime * uWindFreq * 0.77 + ph * 1.9) * gust;
}
`;

/** The wind as a Motion, to share between a material and its outline. */
export function windMotion(opts: WindOptions): Motion {
  return {
    key: `wind-${opts.anchor}`,
    uniforms: { uWindAmp: { value: opts.amplitude }, uWindFreq: { value: opts.frequency } },
    header: WIND_HEADER,
    body: opts.anchor === 'top' ? WIND_TOP : WIND_BOTTOM,
  };
}

/** Wind on a material (onBeforeCompile), weighted by the kit's `motion` attribute. */
export function applyWind(material: Material, opts: WindOptions): void {
  applyMotion(material, windMotion(opts));
}

/** Lanterns: swing about the hook (rigid), light flicker on the lit material only. */
export function lanternMotion(): Motion {
  return {
    key: 'lantern',
    uniforms: {},
    header: LANTERN_GLSL,
    body: 'transformed = swing(transformed, lanternSway(lifeAnchor()));',
    color: 'vColor.rgb *= lanternFlicker(lifeAnchor());',
  };
}

/**
 * The masks on the Yokaido board: each swings from its peg (weight 0 at the
 * peg, 1 at the chin), along the board, on its own phase. A mask's phase comes
 * from which cell of the 3 x 2 board it hangs in.
 */
export function maskMotion(): Motion {
  return {
    key: 'masks',
    uniforms: {},
    header: 'attribute float motion;',
    body: /* glsl */ `
{
  vec2 cell = vec2(floor(position.z / 0.36 + 0.5), floor((position.y - 0.3) / 0.35 + 0.5));
  float ph = lifeHash(cell + lifeAnchor().xz) * 6.2831;
  float sw = sin(uTime * 1.05 + ph) * (0.55 + 0.6 * uGust);
  transformed.z += motion * 0.028 * sw;
  transformed.y += motion * 0.004 * sw * sw;
  transformed.x += motion * 0.008 * (0.5 + 0.5 * sin(uTime * 0.8 + ph));
}
`,
  };
}

/**
 * Festival-goers: the `motion` weight is height (0 at the feet). Per
 * instance, `aWalk` = (stride phase, walking 0..1, idle phase), written by
 * Crowd.tsx every frame. Walking: the head bobs with each step and the
 * shoulders rock; standing: a slow weight shift and breathing.
 * `aTint`/`robe` recolour the yukata only (Crowd.tsx). Passers-by dissolve
 * as they come within ~3 m of the camera, so nobody fills a stall stop's frame,
 * and anyone standing in the sight line to the stall's screen (uSight*,
 * sightline.ts, written by Crowd.tsx) dissolves too.
 */
export function personMotion(): Motion {
  return {
    key: 'person',
    uniforms: {
      uSightA: { value: new Vector3() },
      uSightB: { value: new Vector3() },
      uSightOn: { value: 0 },
    },
    nearFade: [2.4, 3.3],
    fade: 'lifeSightFade(lifeAnchor())',
    header: /* glsl */ `
${SIGHT_GLSL}
attribute float motion;
attribute vec3 aWalk;
attribute vec3 aTint;
attribute float robe;
`,
    body: /* glsl */ `
{
  float w = motion;
  float stride = sin(aWalk.x);
  float walking = aWalk.y;
  float idle = 1.0 - walking;
  transformed.y += w * (abs(stride) * 0.03 * walking + 0.006 * sin(uTime * 1.7 + aWalk.z) * idle);
  transformed.z += w * w * (0.035 * stride * walking + 0.016 * sin(uTime * 0.6 + aWalk.z) * idle);
  transformed.x += w * w * 0.035 * walking;
}
`,
    color: 'vColor.rgb = mix(vColor.rgb, aTint * robe, step(0.001, robe));',
  };
}

/**
 * Goldfish circling the tub. The instance origin is the tub centre at the
 * water line; `aFish` = (radius, angular speed rad/s, phase). The tail
 * (weight 1) beats; the fish turns to swim along its circle.
 */
export function fishMotion(): Motion {
  return {
    key: 'fish',
    uniforms: {},
    header: /* glsl */ `
attribute float motion;
attribute vec3 aFish;
`,
    body: /* glsl */ `
{
  float a = aFish.z + aFish.y * uTime;
  float sg = aFish.y < 0.0 ? -1.0 : 1.0;
  vec2 tng = vec2(-sin(a), cos(a)) * sg;
  vec3 p = transformed * 1.3;
  p.z += motion * motion * 0.025 * sin(uTime * 9.0 + aFish.z * 3.0);
  // Now and then (every 9 to 14 s, each on its own beat) a fish leaps a short
  // arc over the water, nose up then down: the rim hides the water from the street.
  float period = 9.0 + 5.0 * fract(aFish.z * 0.37);
  float u = mod(uTime + aFish.z * 5.0, period) / 0.75;
  float leap = step(u, 1.0) * sin(3.14159 * clamp(u, 0.0, 1.0));
  float pitch = step(u, 1.0) * (0.5 - clamp(u, 0.0, 1.0)) * 1.6;
  float cp = cos(pitch);
  float sp = sin(pitch);
  p.xy = vec2(p.x * cp - p.y * sp, p.x * sp + p.y * cp);
  transformed = vec3(
    p.x * tng.x - p.z * tng.y + aFish.x * cos(a),
    p.y + 0.004 * sin(uTime * 1.3 + aFish.z) + leap * 0.17,
    p.x * tng.y + p.z * tng.x + aFish.x * sin(a)
  );
}
`,
  };
}

/** Bounce period (s) and apex height (m) of the Rally Voley ball. */
export const BALL = { period: 0.9, height: 0.3, radius: 0.1 } as const;

/**
 * The ball bounces on the counter: a parabola per period, spinning, squashed
 * at contact and a little stretched as it leaves. Its origin is the contact
 * point on the counter.
 */
export function ballMotion(): Motion {
  return {
    key: 'ball',
    uniforms: {
      uBall: { value: [BALL.period, BALL.height, BALL.radius] },
    },
    header: 'uniform vec3 uBall;',
    body: /* glsl */ `
{
  float ph = fract(uTime / uBall.x);
  float h = 4.0 * ph * (1.0 - ph);
  float edge = min(ph, 1.0 - ph);
  float contact = 1.0 - smoothstep(0.0, 0.07, edge);
  float flight = smoothstep(0.05, 0.2, edge) * (1.0 - smoothstep(0.2, 0.45, edge));
  float sy = 1.0 - 0.24 * contact + 0.08 * flight;
  float sxz = 1.0 + 0.14 * contact - 0.04 * flight;
  float spin = uTime * 2.6;
  float c = cos(spin);
  float s = sin(spin);
  vec3 p = vec3(transformed.x * c - transformed.y * s, transformed.x * s + transformed.y * c, transformed.z);
  p.y *= sy;
  p.xz *= sxz;
  p.y += uBall.z * sy + h * uBall.y;
  transformed = p;
}
`,
  };
}
