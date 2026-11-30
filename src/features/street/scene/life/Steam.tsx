'use client';

import { useMemo } from 'react';
import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { stalls } from '@/content/stalls';
import { TIER_SETTINGS, type LiveTier } from '../../tier';
import type { Kit } from '../kit';
import { FOG } from '../palette';
import { INCENSE, INCENSE_TIPS, propMatrix } from './StallLife';
import { LIFE_GLSL, windUniforms } from './wind';

/** Le Tigre's pastries that steam, prop-local (the tops of two front and two back pastries). */
const PASTRIES: readonly [number, number, number][] = [
  [0.13, 0.14, 0.24],
  [0.13, 0.14, -0.08],
  [-0.13, 0.26, 0.07],
  [-0.13, 0.26, -0.21],
];
const PUFFS_PER_PASTRY = 3;
const INCENSE_PUFFS = 12;

const KIND = { steam: 0, smoke: 1 } as const;

const VERTEX = /* glsl */ `
attribute vec3 aOrigin;
attribute vec2 aData;
uniform vec2 uFog;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
${LIFE_GLSL}
void main() {
  float smoke = aData.x;
  float seed = aData.y;
  // Steam: short wisps off the pastries. Smoke: a slow column off the incense.
  float lifespan = mix(3.2, 7.0, smoke);
  float life = fract(uTime / lifespan + seed);
  float rise = mix(0.42, 1.7, smoke);
  vec3 p = aOrigin;
  p.y += life * rise;
  float curl = mix(0.035, 0.12, smoke);
  p.x += sin(life * 5.0 + seed * 20.0) * curl * life + uGust * mix(0.06, 0.3, smoke) * life * life;
  p.z += cos(life * 4.2 + seed * 9.0) * curl * life;
  float size = mix(mix(0.05, 0.17, life), mix(0.07, 0.5, life), smoke);
  float alpha = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.4, 1.0, life)) * mix(0.34, 0.2, smoke);
  vec4 view = viewMatrix * vec4(p, 1.0);
  float fog = 1.0 - smoothstep(uFog.x, uFog.y, -view.z);
  // A slow turn so the puffs never read as flat cards.
  float a = seed * 6.2831 + life * 1.5;
  vec2 q = vec2(position.x * cos(a) - position.y * sin(a), position.x * sin(a) + position.y * cos(a));
  view.xy += q * size;
  vUv = position.xy;
  vAlpha = alpha * fog;
  vColor = mix(vec3(1.0, 0.93, 0.82), vec3(0.78, 0.76, 0.86), smoke);
  gl_Position = projectionMatrix * view;
  if (vAlpha < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
  float r2 = dot(vUv, vUv);
  float puff = exp(-r2 * 3.2) * (1.0 - smoothstep(0.7, 1.0, r2));
  gl_FragColor = vec4(vColor, puff * vAlpha);
  #include <colorspace_fragment>
}`;

/**
 * Soft rising puffs (spec §8.4): steam off Le Tigre's pastries and incense
 * smoke before the shrine. Instanced quads moved in the vertex shader by the
 * shared clock, one draw call. The lite tier (`life: 'reduced'`) has neither.
 */
export function Steam({ kit, tier }: { kit: Kit; tier: LiveTier }) {
  const reduced = TIER_SETTINGS[tier].life === 'reduced';
  const mesh = useMemo(() => {
    if (reduced) return null;
    const origins: number[] = [];
    const data: number[] = [];
    const sweets = stalls.find((s) => s.theme === 'sweets');
    if (sweets) {
      const base = propMatrix(kit, sweets);
      PASTRIES.forEach(([x, y, z], i) => {
        const o = new Vector3(x, y, z).applyMatrix4(base);
        for (let k = 0; k < PUFFS_PER_PASTRY; k++) {
          origins.push(o.x, o.y, o.z);
          data.push(KIND.steam, (k / PUFFS_PER_PASTRY + i * 0.29) % 1);
        }
      });
    }
    const tips = INCENSE.clone().add(INCENSE_TIPS);
    for (let k = 0; k < INCENSE_PUFFS; k++) {
      origins.push(tips.x, tips.y, tips.z);
      data.push(KIND.smoke, k / INCENSE_PUFFS);
    }
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('aOrigin', new InstancedBufferAttribute(new Float32Array(origins), 3));
    geometry.setAttribute('aData', new InstancedBufferAttribute(new Float32Array(data), 2));
    geometry.instanceCount = data.length / 2;
    const material = new ShaderMaterial({
      uniforms: { ...windUniforms, uFog: { value: [FOG.near, FOG.far] } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      blending: NormalBlending,
      transparent: true,
      depthWrite: false,
    });
    const out = new Mesh(geometry, material);
    out.name = 'steam';
    out.frustumCulled = false;
    out.renderOrder = 3;
    return out;
  }, [kit, reduced]);

  return mesh ? <primitive object={mesh} /> : null;
}
