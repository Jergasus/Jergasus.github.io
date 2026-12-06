/*
 * The value noise every ink shader draws with (review 5c, m10: one chunk, not a copy per shader): paper tooth,
 * washes, dry brush, the clouds' mist, the water, the koi's markings. Each chunk guards itself, so a shader may
 * take it more than once (its own and through another chunk, CLOUD_GLSL) and compiles it once.
 */

/** 2D: `hash2(p)` in 0..1 per cell, and `vnoise2(p)`, smooth value noise in 0..1. */
export const NOISE2_GLSL = /* glsl */ `
#ifndef INK_NOISE2
#define INK_NOISE2
float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise2(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
#endif
`;

/** 3D: `hash3(p)` in 0..1 per cell, and `vnoise3(x)`, smooth value noise in 0..1. */
export const NOISE3_GLSL = /* glsl */ `
#ifndef INK_NOISE3
#define INK_NOISE3
float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise3(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
#endif
`;
