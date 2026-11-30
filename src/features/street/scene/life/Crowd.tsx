'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { streetState } from '../../state';
import { TIER_SETTINGS, type LiveTier } from '../../tier';
import type { Kit, KitMesh } from '../kit';
import { withOutline } from '../outline';
import { toonMaterial } from '../toon';
import { ONE, UP } from '../transform';
import { stalls, type StallId } from '@/content/stalls';
import { screenCenter } from '../../inspect';
import type { Vec3 } from '../../layout';
import { SIGHT, segmentDistanceXZ, sightFade } from './sightline';
import { SEED, TINTS, makeCrowd, walkerPose, type Walker, type WalkerPose } from './crowd-paths';
import { applyMotion, personMotion, windUniforms } from './wind';

const VARIANTS: readonly KitMesh[] = ['person_a', 'person_b', 'person_c', 'person_d'];

/** Festival yukata: indigo, plum, teal, ochre, cream (sRGB). */
const YUKATA = ['#34427a', '#7d3d63', '#3f7a72', '#c48d34', '#e6d8bb'] as const;

/** Metres per step: the head bobs once per step. */
const STEP = 0.36;

/** Linear luminance. */
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Per-vertex `robe`: how bright this vertex is relative to the yukata colour
 * (its shades: sleeves, collar), or 0 where it is not the yukata (skin, hair,
 * obi, geta). The yukata colour is the commonest colour of the skirt (weights
 * 0.1 to 0.45 of the height). Only the robe takes the per-walker tint.
 */
export function robeMask(geometry: BufferGeometry): Float32Array {
  const color = geometry.getAttribute('color');
  const motion = geometry.getAttribute('motion');
  const counts = new Map<string, { n: number; rgb: [number, number, number] }>();
  for (let i = 0; i < color.count; i++) {
    const m = motion.getX(i);
    if (m < 0.1 || m > 0.45) continue;
    const rgb: [number, number, number] = [color.getX(i), color.getY(i), color.getZ(i)];
    const key = rgb.map((c) => c.toFixed(3)).join(',');
    const entry = counts.get(key) ?? { n: 0, rgb };
    entry.n++;
    counts.set(key, entry);
  }
  let robe: [number, number, number] = [1, 1, 1];
  let best = -1;
  for (const { n, rgb } of counts.values()) {
    if (n > best) {
      best = n;
      robe = rgb;
    }
  }
  const len = Math.hypot(...robe) || 1;
  const robeLuma = luma(...robe) || 1;
  const out = new Float32Array(color.count);
  for (let i = 0; i < color.count; i++) {
    const r = color.getX(i);
    const g = color.getY(i);
    const b = color.getZ(i);
    const cos = (r * robe[0] + g * robe[1] + b * robe[2]) / ((Math.hypot(r, g, b) || 1) * len);
    const ratio = luma(r, g, b) / robeLuma;
    out[i] = cos > 0.995 && ratio > 0.4 && ratio < 1.15 ? ratio : 0;
  }
  return out;
}

/** Flags a buffer for upload (a call, so the frame loop never assigns into memoised objects). */
function touch(attribute: { needsUpdate: boolean }) {
  attribute.needsUpdate = true;
}

/** Writes a scalar uniform (a call, for the same reason as `touch`). */
function setUniform(uniform: { value: number }, value: number) {
  uniform.value = value;
}

/** Each stall's screen centre: the far end of the sight line kept clear of people. */
const SCREENS = Object.fromEntries(stalls.map((s) => [s.id, screenCenter(s.id)])) as Record<StallId, Vec3>;

interface Sight {
  uSightA: { value: Vector3 };
  uSightB: { value: Vector3 };
  uSightOn: { value: number };
}

interface Band {
  mesh: InstancedMesh;
  walk: InstancedBufferAttribute;
  walkers: Walker[];
}

/**
 * The festival-goers (spec §8.4): seeded walkers (crowd-paths.ts) strolling
 * both sides of the street, stopping at stalls. One InstancedMesh per figure
 * (plus its ink hull), the yukata tinted per walker. Each frame writes every
 * instance matrix and the step state (`aWalk`) once, allocation-free; the bob,
 * sway and breathing run in the vertex shader (wind.ts `personMotion`).
 */
export function Crowd({ kit, tier, outline }: { kit: Kit; tier: LiveTier; outline: boolean }) {
  const count = TIER_SETTINGS[tier].crowd;
  const bands = useRef<Band[]>([]);
  const sight = useRef<Sight | null>(null);
  const scratch = useRef({
    pose: { position: [0, 0, 0], yaw: 0, walking: 0, stride: 0 } as WalkerPose,
    matrix: new Matrix4(),
    quaternion: new Quaternion(),
    position: new Vector3(),
  });

  const built = useMemo(() => {
    const root = new Group();
    root.name = 'crowd';
    const walkers = makeCrowd(count, SEED);
    const motion = personMotion();
    const material = applyMotion(toonMaterial(), motion);
    const tint = new Color();
    const out: Band[] = [];
    VARIANTS.forEach((name, v) => {
      const mine = walkers.filter((w) => w.variant === v);
      if (mine.length === 0) return;
      // Own geometry (sharing the kit's buffers) so the per-instance attributes stay ours.
      const source = kit.geometry[name];
      const geometry = new BufferGeometry();
      for (const key of Object.keys(source.attributes)) geometry.setAttribute(key, source.getAttribute(key));
      geometry.setIndex(source.getIndex());
      geometry.setAttribute('robe', new BufferAttribute(robeMask(source), 1));
      const walk = new InstancedBufferAttribute(new Float32Array(mine.length * 3), 3);
      walk.setUsage(DynamicDrawUsage);
      geometry.setAttribute('aWalk', walk);
      const tints = new Float32Array(mine.length * 3);
      mine.forEach((w, i) => {
        tint.set(YUKATA[w.tint % TINTS]);
        tints.set([tint.r, tint.g, tint.b], i * 3);
        // The idle phase never changes: write it once.
        walk.setZ(i, (i * 2.399 + v * 1.7) % (Math.PI * 2));
      });
      geometry.setAttribute('aTint', new InstancedBufferAttribute(tints, 3));
      const mesh = new InstancedMesh(geometry, material, mine.length);
      mesh.name = `crowd-${name}`;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      // They walk the whole street: never cull on a stale bounding sphere.
      mesh.frustumCulled = false;
      if (outline) withOutline(mesh, 0.014, motion);
      root.add(mesh);
      out.push({ mesh, walk, walkers: mine });
    });
    return { root, bands: out, sight: motion.uniforms as unknown as Sight };
  }, [kit, count, outline]);

  useEffect(() => {
    bands.current = built.bands;
    sight.current = built.sight;
    streetState.crowd = count;
    return () => {
      bands.current = [];
      sight.current = null;
      streetState.crowd = 0;
      streetState.sight.stall = null;
      streetState.sight.inCorridor = 0;
      streetState.sight.opaque = 0;
    };
  }, [built, count]);

  useFrame(({ camera }) => {
    const time = windUniforms.uTime.value;
    const s = scratch.current;
    // Keep the screen of the stall in view (or being flown into) clear of people.
    const u = sight.current;
    const stall = streetState.inspect ?? streetState.nearStall;
    if (u) {
      if (stall) {
        const c = SCREENS[stall];
        u.uSightA.value.copy(camera.position);
        u.uSightB.value.set(c[0], c[1], c[2]);
      }
      setUniform(u.uSightOn, stall ? 1 : 0);
    }
    const report = streetState.sight;
    report.stall = u && stall ? stall : null;
    report.inCorridor = 0;
    report.opaque = 0;
    for (const band of bands.current) {
      for (let i = 0; i < band.walkers.length; i++) {
        const pose = walkerPose(band.walkers[i], time, s.pose);
        if (u && u.uSightOn.value > 0.5) {
          // The shader's test, on the values it was given (sightline.ts): who stands in the line, and is any still whole?
          const a = u.uSightA.value;
          const b = u.uSightB.value;
          const d = segmentDistanceXZ(pose.position[0], pose.position[2], a.x, a.z, b.x, b.z);
          if (d < SIGHT.clear) {
            report.inCorridor++;
            if (sightFade(d) > 0.001) report.opaque++;
          }
        }
        s.position.set(pose.position[0], 0, pose.position[2]);
        s.quaternion.setFromAxisAngle(UP, pose.yaw);
        band.mesh.setMatrixAt(i, s.matrix.compose(s.position, s.quaternion, ONE));
        band.walk.setX(i, (pose.stride / STEP) * Math.PI);
        band.walk.setY(i, pose.walking);
      }
      touch(band.mesh.instanceMatrix);
      touch(band.walk);
    }
  });

  return <primitive object={built.root} />;
}
