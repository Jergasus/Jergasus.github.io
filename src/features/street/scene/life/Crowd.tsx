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
import { TINTS, makeCrowd, walkerPose, type Walker, type WalkerPose } from './crowd-paths';
import { applyMotion, personMotion, windUniforms } from './wind';

const VARIANTS: readonly KitMesh[] = ['person_a', 'person_b', 'person_c', 'person_d'];
const SEED = 20261130;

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
    return { root, bands: out };
  }, [kit, count, outline]);

  useEffect(() => {
    bands.current = built.bands;
    streetState.crowd = count;
    return () => {
      bands.current = [];
      streetState.crowd = 0;
    };
  }, [built, count]);

  useFrame(() => {
    const time = windUniforms.uTime.value;
    const s = scratch.current;
    for (const band of bands.current) {
      for (let i = 0; i < band.walkers.length; i++) {
        const pose = walkerPose(band.walkers[i], time, s.pose);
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
