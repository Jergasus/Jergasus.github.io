'use client';

import { useMemo } from 'react';
import {
  AdditiveBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { stalls } from '@/content/stalls';
import { SHRINE_Z, TORII_Z } from '../../dressing';
import { stallPlacement } from '../../layout';
import { TIER_SETTINGS, type LiveTier } from '../../tier';
import type { Kit } from '../kit';
import { FOG } from '../palette';
import { LIFE_GLSL, windUniforms } from './wind';
import { propMatrix } from './StallLife';
import { random } from '../random';

/** View depth (m) over which a spark fades in from the camera: gone at [0], whole from [1]. */
const NEAR_FADE = [0.8, 2.2];

/** Kinds of spark, one additive draw for all of them. */
const KIND = { firefly: 0, ember: 1, glint: 2 } as const;

/**
 * The mask eyes on the Yokaido board, prop-local (from build_street.py MASKS:
 * Blender (y, peg z); the eye sits 0.115 m under the peg, on the face's front).
 */
const MASK_EYES: readonly [number, number][] = [
  [-0.36, 0.78],
  [0.0, 0.78],
  [0.36, 0.78],
  [-0.36, 0.43],
  [0.0, 0.43],
  [0.36, 0.43],
];

export interface Spark {
  position: [number, number, number];
  kind: number;
  seed: number;
  size: number;
}

/**
 * Where the fireflies hover: most around the stall fronts (|x| 2.4..4.4), a
 * cloud by the torii and the shrine (|x| 2.3..5.5), a few over the back rows.
 * The drift (VERTEX) swings a spark up to ~0.9 m in x, so they stay clear of
 * the camera's walk (|x| >= 1.4); one that still drifts near the lens fades
 * out (NEAR_FADE). About one in six is an ember rising from a stall instead.
 */
export function fireflySpots(count: number, seed: number): Spark[] {
  const next = random(seed);
  const out: Spark[] = [];
  for (let i = 0; i < count; i++) {
    const r = next();
    let x: number;
    let y: number;
    let z: number;
    if (r < 0.55) {
      const stall = stalls[Math.floor(next() * stalls.length)];
      const [sx, , sz] = stallPlacement(stall.id).position;
      x = Math.sign(sx) * (2.4 + next() * 2.0);
      y = 0.4 + next() * 2.6;
      z = sz + (next() - 0.5) * 4.4;
    } else if (r < 0.8) {
      const side = next() < 0.5 ? -1 : 1;
      x = side * (2.3 + next() * 3.2);
      y = 0.3 + next() * 3.0;
      z = SHRINE_Z + 1 + next() * (TORII_Z + 3 - SHRINE_Z - 1);
    } else {
      const side = next() < 0.5 ? -1 : 1;
      x = side * (4.6 + next() * 3.5);
      y = 0.6 + next() * 3.0;
      z = 2 + next() * (TORII_Z - 2);
    }
    const ember = r < 0.55 && next() < 0.3;
    out.push({
      position: [x, y, z],
      kind: ember ? KIND.ember : KIND.firefly,
      seed: next(),
      size: ember ? 0.05 : 0.07 + next() * 0.04,
    });
  }
  return out;
}

const VERTEX = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aData;
uniform vec2 uFog;
uniform vec2 uNear;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vGlint;
${LIFE_GLSL}
void main() {
  float kind = aData.x;
  float seed = aData.y;
  float size = aData.z;
  vec3 p = aOrigin;
  float alpha;
  vec3 color;
  vGlint = 0.0;
  if (kind < 0.5) {
    // Firefly: a slow lazy drift, nudged by the gust, and a warm blink now and then.
    float s = seed * 40.0;
    p += vec3(
      sin(uTime * 0.29 + s) * 0.42 + sin(uTime * 0.11 + s * 1.7) * 0.25 + uGust * 0.2,
      sin(uTime * 0.21 + s * 2.3) * 0.28,
      cos(uTime * 0.25 + s * 0.6) * 0.42
    );
    float blink = pow(max(sin(uTime * (0.32 + seed * 0.3) + s), 0.0), 10.0);
    alpha = 0.16 + 0.84 * blink;
    color = vec3(1.0, 0.78, 0.36);
    size *= 0.7 + 0.5 * blink;
  } else if (kind < 1.5) {
    // Ember: rises from the lantern height and fades, swaying.
    float life = fract(uTime / 6.5 + seed);
    p.y = 2.1 + life * 1.6;
    p.x += sin(life * 7.0 + seed * 20.0) * 0.12 + uGust * 0.3 * life;
    p.z += cos(life * 5.0 + seed * 11.0) * 0.1;
    alpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.5, 1.0, life)) * 0.85;
    color = vec3(1.0, 0.45, 0.16);
  } else {
    // Mask eye glint: a brief star, every 6 to 10 s.
    float period = 6.0 + 4.0 * seed;
    float t = mod(uTime + seed * 37.0, period);
    float g = smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.07, 0.42, t));
    alpha = g;
    color = vec3(1.0, 0.96, 0.85);
    size *= 0.5 + 0.5 * g;
    vGlint = 1.0;
  }
  vec4 view = viewMatrix * vec4(p, 1.0);
  float fog = 1.0 - smoothstep(uFog.x, uFog.y, -view.z);
  // Never a spark on the lens: fade out close to the camera.
  float near = smoothstep(uNear.x, uNear.y, -view.z);
  view.xy += position.xy * size;
  vUv = position.xy;
  vColor = color;
  vAlpha = alpha * fog * near;
  gl_Position = projectionMatrix * view;
  if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vGlint;
void main() {
  float r2 = dot(vUv, vUv);
  float core = exp(-r2 * 9.0) + 0.6 * exp(-r2 * 40.0);
  float rays = exp(-abs(vUv.x) * 26.0) * exp(-abs(vUv.y) * 2.6) + exp(-abs(vUv.y) * 26.0) * exp(-abs(vUv.x) * 2.6);
  float shape = mix(core, 0.5 * core + rays, vGlint) * (1.0 - smoothstep(0.85, 1.0, sqrt(r2)));
  gl_FragColor = vec4(vColor * shape * vAlpha, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The air (spec §8.4): fireflies drifting with a warm blink, embers rising
 * from the stalls, and the glint in a Yokaido mask's eye every 6 to 10 s.
 * One instanced additive quad per spark, all moved in the vertex shader by
 * the shared clock: one draw call. The lite tier has fewer fireflies.
 */
export function Fireflies({ kit, tier }: { kit: Kit; tier: LiveTier }) {
  const count = TIER_SETTINGS[tier].fireflies;
  const mesh = useMemo(() => {
    const sparks = fireflySpots(count, 1130);
    const masks = stalls.find((s) => s.theme === 'masks');
    if (masks) {
      const base = propMatrix(kit, masks);
      MASK_EYES.forEach(([y, peg], i) => {
        const eye = new Vector3(-0.125, peg - 0.115, -(y + 0.035)).applyMatrix4(base);
        sparks.push({ position: [eye.x, eye.y, eye.z], kind: KIND.glint, seed: (i * 0.618 + 0.13) % 1, size: 0.09 });
      });
    }
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('aOrigin', new InstancedBufferAttribute(new Float32Array(sparks.flatMap((s) => s.position)), 3));
    geometry.setAttribute('aData', new InstancedBufferAttribute(new Float32Array(sparks.flatMap((s) => [s.kind, s.seed, s.size])), 3));
    geometry.instanceCount = sparks.length;
    const material = new ShaderMaterial({
      uniforms: { ...windUniforms, uFog: { value: [FOG.near, FOG.far] }, uNear: { value: NEAR_FADE } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const out = new Mesh(geometry, material);
    out.name = 'sparks';
    out.frustumCulled = false;
    out.renderOrder = 3;
    return out;
  }, [kit, count]);

  return <primitive object={mesh} />;
}
