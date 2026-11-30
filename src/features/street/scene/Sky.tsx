'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  Points,
  PointsMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { TIER_SETTINGS } from '../tier';
import { PALETTE } from './palette';

type Tier = keyof typeof TIER_SETTINGS;

/** Where the moon hangs: ahead and to the left of the walk, low over the stalls. */
export const MOON_DIRECTION = new Vector3(-0.42, 0.3, -1).normalize();
const SKY_RADIUS = 150;
const STAR_RADIUS = 140;

/** Seeded PRNG (mulberry32), so the star field is the same on every load. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uMoon;
uniform vec3 uMoonDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.42, h));
  float m = dot(d, uMoonDir);
  col += uMoon * pow(max(m, 0.0), 260.0) * 0.22;
  col = mix(col, uMoon, smoothstep(0.99935, 0.99955, m));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function makeStars(count: number): Points {
  const next = random(20261130);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Uniform on the upper sky, thinning toward the hazy horizon.
    const y = 0.12 + 0.88 * Math.sqrt(next());
    const phi = next() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    positions.set([Math.cos(phi) * r * STAR_RADIUS, y * STAR_RADIUS, Math.sin(phi) * r * STAR_RADIUS], i * 3);
    const b = 0.35 + 0.65 * next() ** 2;
    colors.set([b, b * 0.97, b * 0.9], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  const stars = new Points(
    geometry,
    new PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }),
  );
  stars.name = 'stars';
  stars.frustumCulled = false;
  stars.renderOrder = -9;
  return stars;
}

/**
 * The night sky: a gradient dome (indigo zenith down to the hazy horizon,
 * which is also the fog colour, so the street dissolves into it), a moon and
 * a few stars. It travels with the camera, so it is always infinitely far.
 */
export function Sky({ tier }: { tier: Tier }) {
  const group = useRef<Group>(null);
  const dome = useMemo(() => {
    const mesh = new Mesh(
      new SphereGeometry(SKY_RADIUS, 32, 16),
      new ShaderMaterial({
        uniforms: {
          uZenith: { value: new Color(PALETTE.night) },
          uHorizon: { value: new Color(PALETTE.horizon) },
          uMoon: { value: new Color('#f3ecd8') },
          uMoonDir: { value: MOON_DIRECTION },
        },
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    mesh.name = 'sky';
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }, []);
  const stars = useMemo(() => makeStars(tier === 'full' ? 420 : 220), [tier]);

  useFrame(({ camera }) => {
    group.current?.position.copy(camera.position);
  });

  return (
    <group ref={group}>
      <primitive object={dome} />
      <primitive object={stars} />
    </group>
  );
}
