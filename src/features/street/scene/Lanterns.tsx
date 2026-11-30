'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { stalls } from '@/content/stalls';
import { LANTERN_DROP, SHRINE_Z, TORII_Z, WIRE, catenaryY, createLightPool, wireLanterns, wireZs } from '../dressing';
import { streetState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import type { Kit } from './kit';
import { withOutline } from './outline';
import { FOG, PALETTE } from './palette';
import { stallPoint } from './StallKit';
import { paint, toonMaterial } from './toon';
import { LANTERN_GLSL, LIFE_GLSL, applyMotion, lanternMotion, windUniforms } from './life/wind';

/** Lantern paper lit from inside: linear tints above 1 read as emissive. */
const LIT_WHITE = new Color(1.25, 1.02, 0.7);
const LIT_RED = new Color(1.7, 0.36, 0.17);
const GLOW_WHITE = new Color(PALETTE.lantern);
const GLOW_RED = new Color(PALETTE.redGlow);

interface Hang {
  hook: Vector3;
  red: boolean;
  glow: number;
}

/** Every lantern in the street: on the wires, at the stall corners, on the torii and the shrine. */
function hangs(kit: Kit): Hang[] {
  const out: Hang[] = wireLanterns().map((l) => ({ hook: new Vector3(...l.position), red: l.red, glow: 0.62 }));
  for (const stall of stalls) {
    out.push({ hook: stallPoint(stall, kit.anchors.anchor_lantern_0), red: false, glow: 0.68 });
    out.push({ hook: stallPoint(stall, kit.anchors.anchor_lantern_1), red: true, glow: 0.68 });
  }
  // Under the torii's tie beam, outside the pillars.
  for (const x of [-2.45, 2.45]) out.push({ hook: new Vector3(x, 3.55, TORII_Z), red: false, glow: 1.15 });
  // At the shrine's veranda corners.
  for (const x of [-1.35, 1.35]) out.push({ hook: new Vector3(x, 2.38, SHRINE_Z + 2.15), red: true, glow: 1.0 });
  return out;
}

/** The glow sits this far below its lantern's hook (see the glow matrices). */
const GLOW_DROP = LANTERN_DROP * 0.55;

/*
 * The glow swings and flickers with its lantern: the same hook (its xz is the
 * lantern's), the same sway and the same flicker (life/wind.ts LANTERN_GLSL).
 */
const GLOW_VERTEX = /* glsl */ `
uniform float uNearRange;
uniform vec2 uFog;
uniform float uDrop;
varying vec2 vUv;
varying vec3 vTint;
varying float vFade;
${LIFE_GLSL}
${LANTERN_GLSL}
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 hook = world.xyz + vec3(0.0, uDrop, 0.0);
  vec3 hang = vec3(0.0, -uDrop, 0.0);
  world.xyz += swing(hang, lanternSway(hook)) - hang;
  float size = length(instanceMatrix[0].xyz);
  vec4 view = viewMatrix * world;
  float fog = 1.0 - smoothstep(uFog.x, uFog.y, -view.z);
  float near = 1.0 - smoothstep(uNearRange * 0.8, uNearRange, -view.z);
  vFade = fog * near;
  // Billboard, nudged toward the camera so the lantern sits inside its own glow.
  view.xyz += normalize(-view.xyz) * 0.3;
  view.xy += position.xy * size;
  vUv = position.xy;
  vTint = instanceColor * lanternFlicker(hook);
  gl_Position = projectionMatrix * view;
  if (vFade < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const GLOW_FRAGMENT = /* glsl */ `
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vTint;
varying float vFade;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float a = pow(max(1.0 - r, 0.0), 2.2) * vFade * uIntensity;
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <colorspace_fragment>
}`;

/** Where the lantern light pool can shine from: each stall's front, the torii, the shrine. */
function lightSources(): Vector3[] {
  const front = new Vector3(1.6, 2.05, 0);
  return [
    ...stalls.map((stall) => stallPoint(stall, front)),
    new Vector3(0, 3.2, TORII_Z + 1.5),
    new Vector3(0, 2.6, SHRINE_Z + 3.6),
  ];
}

const SOURCES = lightSources();

/**
 * Lite tier: glow only within this view depth, which takes in the two nearest
 * wires in view (the one overhead is above the frame) and the stalls beside them.
 */
const NEAR_GLOW = WIRE.spacing * 2.6;

const LIGHT = { near: 3, far: 10, intensity: 6.5, distance: 9, decay: 2 } as const;

/** A hovered stall's lanterns burn this much brighter (spec §8.3b), easing in and out at this rate (1/s). */
const HOVER = { gain: 1.3, lambda: 8 } as const;

/** The instances that belong to each stall: its white and its red corner lantern (see `hangs`). */
function stallInstances(): number[][] {
  const first = wireLanterns().length;
  return stalls.map((_, i) => [first + i * 2, first + i * 2 + 1]);
}

interface Brighten {
  lanterns: InstancedMesh;
  glow: InstancedMesh;
  /** The lit colour of every instance, as built. */
  base: { lantern: Color[]; glow: Color[] };
  /** Each stall's current gain (1 = as built). */
  gain: number[];
  slots: number[][];
  color: Color;
}

/**
 * Lantern wires across the street, their poles, every lantern (emissive,
 * instanced, inked) and an additive glow sprite on each. A small pool of point
 * lights follows the camera and lights the nearest stalls (dressing.ts
 * `poolLights`, so lights fade in and out instead of popping).
 */
export function Lanterns({ kit, tier, outline }: { kit: Kit; tier: LiveTier; outline: boolean }) {
  const settings = TIER_SETTINGS[tier];
  const slots = tier === 'full' ? 4 : 3;
  const lights = useRef<(PointLight | null)[]>([]);
  const sources = SOURCES;
  const scratch = useRef({
    focus: new Vector3(),
    dir: new Vector3(),
    distances: SOURCES.map(() => 0),
    pool: createLightPool(SOURCES.length, slots),
  });

  const brighten = useRef<Brighten | null>(null);

  const group = useMemo(() => {
    const root = new Group();
    root.name = 'lanterns';
    const all = hangs(kit);

    // Every lantern swings on its hook and flickers (life/wind.ts); its ink hull swings with it.
    const sway = lanternMotion();
    const lanternMaterial = applyMotion(new MeshBasicMaterial({ vertexColors: true, fog: true }), sway);
    const lanterns = new InstancedMesh(kit.geometry.lantern, lanternMaterial, all.length);
    lanterns.name = 'lantern';
    const m = new Matrix4();
    all.forEach((h, i) => {
      lanterns.setMatrixAt(i, m.makeTranslation(h.hook.x, h.hook.y, h.hook.z));
      lanterns.setColorAt(i, h.red ? LIT_RED : LIT_WHITE);
    });
    root.add(lanterns);

    const glow = new InstancedMesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: {
          uIntensity: { value: 0.5 },
          uFog: { value: [FOG.near, FOG.far] },
          uNearRange: { value: settings.glowSprites === 'near' ? NEAR_GLOW : 1e5 },
          uDrop: { value: GLOW_DROP },
          ...windUniforms,
        },
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
      all.length,
    );
    glow.name = 'lantern-glow';
    glow.frustumCulled = false;
    all.forEach((h, i) => {
      const size = h.glow;
      glow.setMatrixAt(i, m.makeScale(size, size, size).setPosition(h.hook.x, h.hook.y - GLOW_DROP, h.hook.z));
      glow.setColorAt(i, h.red ? GLOW_RED : GLOW_WHITE);
    });
    glow.renderOrder = 2;
    root.add(glow);

    // Wires: one merged tube mesh. Poles: one instanced post per wire end.
    const tubes = wireZs().map((z) => {
      const points = Array.from({ length: 17 }, (_, k) => {
        const x = -WIRE.poleX + (k * 2 * WIRE.poleX) / 16;
        return new Vector3(x, catenaryY(x), z);
      });
      return new TubeGeometry(new CatmullRomCurve3(points), 32, 0.012, 3, false);
    });
    const wires = new Mesh(mergeGeometries(tubes), new MeshBasicMaterial({ color: PALETTE.ink, fog: true }));
    wires.name = 'wires';
    for (const tube of tubes) tube.dispose();
    root.add(wires);

    const poleHeight = WIRE.endY + 0.2;
    const poleGeometry = paint(new CylinderGeometry(0.06, 0.08, poleHeight, 6).translate(0, poleHeight / 2, 0), [
      0.12, 0.06, 0.03,
    ]);
    const zs = wireZs();
    const poles = new InstancedMesh(poleGeometry, toonMaterial(), zs.length * 2);
    poles.name = 'poles';
    zs.forEach((z, i) => {
      poles.setMatrixAt(i * 2, m.makeTranslation(-WIRE.poleX, 0, z));
      poles.setMatrixAt(i * 2 + 1, m.makeTranslation(WIRE.poleX, 0, z));
    });
    root.add(poles);

    if (outline) {
      withOutline(lanterns, 0.012, sway);
      withOutline(poles, 0.015);
    }
    return root;
  }, [kit, outline, settings.glowSprites]);

  // Keep what the hover brightening rewrites: the two instanced meshes and their lit colours.
  useEffect(() => {
    const lanterns = group.getObjectByName('lantern') as InstancedMesh | undefined;
    const glow = group.getObjectByName('lantern-glow') as InstancedMesh | undefined;
    if (!lanterns?.instanceColor || !glow?.instanceColor) return;
    const read = (mesh: InstancedMesh) => Array.from({ length: mesh.count }, (_, i) => mesh.getColorAt(i, new Color()));
    brighten.current = {
      lanterns,
      glow,
      base: { lantern: read(lanterns), glow: read(glow) },
      gain: stalls.map(() => 1),
      slots: stallInstances(),
      color: new Color(),
    };
    return () => {
      brighten.current = null;
    };
  }, [group]);

  useFrame(({ camera }, delta) => {
    const b = brighten.current;
    if (b) {
      const dt = Math.min(delta, 1 / 20);
      let changed = false;
      for (let i = 0; i < stalls.length; i++) {
        const goal = streetState.hovered === stalls[i].id ? HOVER.gain : 1;
        const was = b.gain[i];
        if (was === goal) continue;
        let next = MathUtils.damp(was, goal, HOVER.lambda, dt);
        if (Math.abs(next - goal) < 0.002) next = goal;
        b.gain[i] = next;
        for (const k of b.slots[i]) {
          b.lanterns.setColorAt(k, b.color.copy(b.base.lantern[k]).multiplyScalar(next));
          b.glow.setColorAt(k, b.color.copy(b.base.glow[k]).multiplyScalar(next));
        }
        changed = true;
      }
      if (changed) {
        b.lanterns.instanceColor!.needsUpdate = true;
        b.glow.instanceColor!.needsUpdate = true;
      }
    }

    const s = scratch.current;
    camera.getWorldDirection(s.dir);
    s.focus.copy(camera.position).addScaledVector(s.dir, 3);
    for (let i = 0; i < sources.length; i++) s.distances[i] = s.focus.distanceTo(sources[i]);
    const pool = s.pool.update(s.distances, LIGHT.near, LIGHT.far);
    for (let k = 0; k < slots; k++) {
      const light = lights.current[k];
      if (!light) continue;
      const slot = pool[k];
      if (slot.index >= 0) light.position.copy(sources[slot.index]);
      light.intensity = slot.index >= 0 ? LIGHT.intensity * slot.intensity : 0;
    }
  });

  return (
    <>
      <primitive object={group} />
      {Array.from({ length: slots }, (_, k) => (
        <pointLight
          key={k}
          ref={(light) => {
            lights.current[k] = light;
          }}
          color={PALETTE.lanternLight}
          intensity={0}
          distance={LIGHT.distance}
          decay={LIGHT.decay}
        />
      ))}
    </>
  );
}
