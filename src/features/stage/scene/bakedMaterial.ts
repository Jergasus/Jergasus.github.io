import { Color, MeshBasicMaterial, Vector2, Vector3, type Texture } from 'three';

/*
 * The clay look (spec §7): an unlit material whose light is the Blender bake
 * (art/blender/SHOP_CONTRACT.md). The lightmap stores irradiance / K on UV2 (three's
 * channel 1), sRGB-encoded, so MeshBasicMaterial (which divides its light map
 * term by π) gets `lightMapIntensity = K·π`, and lit colour = albedo × texel × K.
 *
 * Two terms are added in the shader, shared by every baked part:
 * - `ambient`: a per-material RGB multiplier of the baked light. The hero is
 *   night (a cool, dim multiplier) and the shop lights up to 1 with `lights`.
 * - the cursor light (spec §8.2): a warm pool around a point on the facade,
 *   lambert-shaded from a source in front of it. The bake cannot react to a
 *   real three.js light, so it is a cheap analytic term. One set of uniforms
 *   for the whole scene (`cursorLight`), driven by CursorLight.tsx.
 */

/** The warm pool that follows the pointer. World space; `strength` 0 switches it off. */
export const cursorLight = {
  /** Centre of the pool, on the facade. */
  point: { value: new Vector3() },
  /** Where the light comes from (in front of and above the pool). */
  source: { value: new Vector3(0, 0, 10) },
  /** Linear RGB, already scaled by the strength. */
  color: { value: new Color(0, 0, 0) },
  /** Radius of the pool (m). */
  radius: { value: 1.8 },
};

/**
 * The film's blueprint lens (spec §8e, item 1): a soft circle on screen around
 * the cursor or the finger where every baked surface shows the chalk-blue
 * blueprint under the clay. Screen space, in drawing-buffer pixels
 * (gl_FragCoord, y up); `on` 0 switches it off (the stage never turns it on).
 * One set of uniforms for the whole scene, driven by the film's night.
 */
export const blueprintLens = {
  point: { value: new Vector2(-1e4, -1e4) },
  radius: { value: 0 },
  on: { value: 0 },
  /**
   * A finger's short trail, one tapered stroke: from its newest point (x, y,
   * radius) back to its oldest still alive (x, y, radius), in buffer px. Radius
   * 0 draws nothing.
   */
  trailHead: { value: new Vector3() },
  trailTail: { value: new Vector3() },
};

/** The lens's GLSL: its uniforms, its mask, its chalk ring and the world-space blueprint grid (25 cm, 1 m). */
export const LENS_GLSL = /* glsl */ `
uniform vec2 uLensPoint;
uniform float uLensRadius;
uniform float uLensOn;
uniform vec3 uTrailHead;
uniform vec3 uTrailTail;
float lensMask() {
  vec2 p = gl_FragCoord.xy;
  float m = 1.0 - smoothstep(uLensRadius * 0.6, uLensRadius, distance(p, uLensPoint));
  // The finger's trail: the distance to a stroke whose radius tapers from its head to its tail.
  vec2 ab = uTrailTail.xy - uTrailHead.xy;
  float h = clamp(dot(p - uTrailHead.xy, ab) / max(dot(ab, ab), 1.0), 0.0, 1.0);
  float r = mix(uTrailHead.z, uTrailTail.z, h);
  m = max(m, (1.0 - smoothstep(r * 0.3, r + 1.0, distance(p, uTrailHead.xy + ab * h))) * step(0.5, r));
  return m * uLensOn;
}
float lensRing() {
  float w = max(uLensRadius * 0.01, 1.0);
  float d = distance(gl_FragCoord.xy, uLensPoint) - uLensRadius * 0.985;
  return exp(-d * d / (w * w)) * uLensOn;
}
float blueprintGrid(vec3 w, vec3 n) {
  vec3 tang = 1.0 - smoothstep(0.55, 0.9, abs(n));
  vec3 q = w * 4.0;
  vec3 fq = max(fwidth(q), vec3(1e-4));
  vec3 g = 1.0 - min(abs(fract(q - 0.5) - 0.5) / fq, 1.0);
  vec3 G = 1.0 - min(abs(fract(w - 0.5) - 0.5) / (fq * 0.4), 1.0);
  return max(max(g.x * tang.x, g.y * tang.y), g.z * tang.z) * 0.35 + max(max(G.x * tang.x, G.y * tang.y), G.z * tang.z) * 0.9;
}
const vec3 LENS_PAPER = vec3(0.003, 0.008, 0.026);
const vec3 LENS_CHALK = vec3(0.42, 0.62, 1.0);
`;

/**
 * The material's own uniforms, written per frame by the shop: `ambient`
 * multiplies the bake; `lift` (0..1) eases it toward an even light, for
 * surfaces the bake saw covered (the plinth under the body, when it floats
 * apart in the explode).
 */
export interface BakedMaterial extends MeshBasicMaterial {
  userData: { ambient: { value: Color }; lift: { value: number } };
}

/** The two strings of three's MeshBasicMaterial shaders that this file replaces; a test checks they still exist. */
export const SHADER_ANCHORS = {
  vertex: '#include <project_vertex>',
  fragment: 'vec3 outgoingLight = reflectedLight.indirectDiffuse;',
} as const;

const VERTEX_PARS = /* glsl */ `
varying vec3 vCursorWorld;
varying vec3 vCursorNormal;
`;

const VERTEX_MAIN = /* glsl */ `
#include <project_vertex>
vCursorWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vCursorNormal = normalize( mat3( modelMatrix ) * normal );
`;

const FRAGMENT_PARS = /* glsl */ `
${LENS_GLSL}
uniform vec3 uAmbient;
uniform float uLift;
uniform vec3 uCursorPoint;
uniform vec3 uCursorSource;
uniform vec3 uCursorColor;
uniform float uCursorRadius;
varying vec3 vCursorWorld;
varying vec3 vCursorNormal;
`;

/** Baked light × ambient, plus the cursor pool on the albedo (soft edge, lambert from the source). */
const FRAGMENT_MAIN = /* glsl */ `
vec3 outgoingLight = mix( reflectedLight.indirectDiffuse, diffuseColor.rgb * 2.2, uLift ) * uAmbient;
{
  float pool = 1.0 - smoothstep( 0.0, uCursorRadius, distance( vCursorWorld, uCursorPoint ) );
  vec3 toSource = normalize( uCursorSource - vCursorWorld );
  float facing = max( dot( normalize( vCursorNormal ), toSource ), 0.0 );
  // The bake's own occlusion and soft shadow shape the pool too (≈1 on an open wall).
  float occlusion = 1.0;
  #ifdef USE_LIGHTMAP
    occlusion = clamp( dot( lightMapTexel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * lightMapIntensity * RECIPROCAL_PI / 3.0, 0.15, 1.25 );
  #endif
  outgoingLight += diffuseColor.rgb * uCursorColor * ( pool * pool * facing * occlusion );
}
{
  // The blueprint lens: inside it the clay gives way to the plan (grid lines, chalk silhouettes), ringed in chalk.
  float lens = lensMask();
  vec3 n = normalize( vCursorNormal );
  float rim = 1.0 - abs( dot( n, normalize( cameraPosition - vCursorWorld ) ) );
  vec3 plan = LENS_PAPER + LENS_CHALK * ( blueprintGrid( vCursorWorld, n ) * 0.55 + rim * rim * rim * 0.45 ) + outgoingLight * 0.05;
  outgoingLight = mix( outgoingLight, plan, lens ) + LENS_CHALK * lensRing() * 0.4;
}
`;

/**
 * A baked clay material: `color` is the albedo (a dressing colour, linear),
 * `lightMap` the shared atlas. `k` is the scene's `lightmapIntensity`.
 * Every baked material shares one program (same cache key).
 */
export function bakedMaterial(color: Color | string, lightMap: Texture, k: number): BakedMaterial {
  const material = new MeshBasicMaterial({ color, lightMap, lightMapIntensity: k * Math.PI }) as BakedMaterial;
  const ambient = { value: new Color(1, 1, 1) };
  const lift = { value: 0 };
  material.userData.ambient = ambient;
  material.userData.lift = lift;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAmbient = ambient;
    shader.uniforms.uLift = lift;
    shader.uniforms.uCursorPoint = cursorLight.point;
    shader.uniforms.uCursorSource = cursorLight.source;
    shader.uniforms.uCursorColor = cursorLight.color;
    shader.uniforms.uCursorRadius = cursorLight.radius;
    shader.uniforms.uLensPoint = blueprintLens.point;
    shader.uniforms.uLensRadius = blueprintLens.radius;
    shader.uniforms.uLensOn = blueprintLens.on;
    shader.uniforms.uTrailHead = blueprintLens.trailHead;
    shader.uniforms.uTrailTail = blueprintLens.trailTail;
    shader.vertexShader = VERTEX_PARS + shader.vertexShader.replace(SHADER_ANCHORS.vertex, VERTEX_MAIN);
    shader.fragmentShader =
      FRAGMENT_PARS + shader.fragmentShader.replace(SHADER_ANCHORS.fragment, FRAGMENT_MAIN);
  };
  material.customProgramCacheKey = () => 'baked-clay-v2';
  return material;
}
