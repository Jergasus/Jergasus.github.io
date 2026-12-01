import { Color, MeshBasicMaterial, Vector3, type Texture } from 'three';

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
    shader.vertexShader = VERTEX_PARS + shader.vertexShader.replace(SHADER_ANCHORS.vertex, VERTEX_MAIN);
    shader.fragmentShader =
      FRAGMENT_PARS + shader.fragmentShader.replace(SHADER_ANCHORS.fragment, FRAGMENT_MAIN);
  };
  material.customProgramCacheKey = () => 'baked-clay-v1';
  return material;
}
