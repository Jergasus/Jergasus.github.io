import { stalls, type StallId } from '@/content/stalls';
import { stallPlacement, type Vec3 } from './layout';

/*
 * Inspect a stall (spec §8.3b): the pure half. Where the camera stands to
 * look into a stall's counter screen, which stalls can be inspected, the
 * stall hit boxes and the ray test against them, and the tests that keep a
 * click on page UI or a scroll gesture from ever opening one.
 */

/**
 * The counter screen in kit space (the kit faces +X): `anchor_screen` from
 * street.glb (assets.test.ts guards it) plus half the slot height, so this is
 * the screen's centre. The slot is 1.0 m wide along kit z and 0.6 m tall.
 */
export const SCREEN = { anchor: [-0.4, 1.0, -0.42] as Vec3, width: 1.0, height: 0.6 } as const;

/** yatai_base bounds in kit space (street.glb), the hover and click box of a stall. */
const STALL_BOUNDS = { min: [-2.1, 0, -1.67] as Vec3, max: [0.52, 3.46, 1.67] as Vec3 };

/** How close the inspect camera may stand to the screen, metres. */
export const INSPECT_DISTANCE = { min: 0.9, max: 1.6 } as const;
/** Share of the view height the screen fills, and of the width it may take at most. */
const FILL = { height: 0.8, width: 0.9 } as const;

/** Stall-local point to world: the stall turns about +y by its placement rotation (0 or π). */
function toWorld(id: StallId, local: Vec3): Vec3 {
  const { position, rotationY } = stallPlacement(id);
  const c = Math.cos(rotationY);
  const s = Math.sin(rotationY);
  return [
    position[0] + local[0] * c + local[2] * s,
    position[1] + local[1],
    position[2] - local[0] * s + local[2] * c,
  ];
}

const clean = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);

/** The centre of a stall's counter screen, in world space. */
export function screenCenter(id: StallId): Vec3 {
  return toWorld(id, [SCREEN.anchor[0], SCREEN.anchor[1] + SCREEN.height / 2, SCREEN.anchor[2]]);
}

/** The direction the screen faces (toward the street), unit length. */
export function screenNormal(id: StallId): Vec3 {
  const { rotationY } = stallPlacement(id);
  return [clean(Math.cos(rotationY)), 0, clean(-Math.sin(rotationY))];
}

/** What a click on a stall shows: its clip, its still, or (no screen) its section. */
export function inspectable(id: StallId): 'clip' | 'still' | 'section' {
  const stall = stalls.find((s) => s.id === id);
  if (!stall) throw new Error(`Unknown stall: ${id}`);
  return stall.screen === 'video' ? 'clip' : stall.screen === 'still' ? 'still' : 'section';
}

/** The lens the pose is framed for: view aspect (width / height) and vertical fov in degrees. */
export interface InspectView {
  aspect: number;
  fov: number;
}

const DEFAULT_VIEW: InspectView = { aspect: 16 / 10, fov: 50 };

/**
 * Where the camera stands to look into a stall's screen: on the screen's
 * normal, at its height, looking at its centre. Far enough that the screen
 * fills ~80% of the view height and its full width fits (tall phones back
 * off), within INSPECT_DISTANCE.
 */
export function inspectPose(id: StallId, view: InspectView = DEFAULT_VIEW): { position: Vec3; target: Vec3 } {
  if (inspectable(id) === 'section') throw new Error(`Stall "${id}" has no screen`);
  const tan = Math.tan(((view.fov / 2) * Math.PI) / 180);
  const byHeight = SCREEN.height / FILL.height / (2 * tan);
  const byWidth = SCREEN.width / FILL.width / (2 * tan * view.aspect);
  const d = Math.min(Math.max(byHeight, byWidth, INSPECT_DISTANCE.min), INSPECT_DISTANCE.max);
  const target = screenCenter(id);
  const n = screenNormal(id);
  return { position: [target[0] + n[0] * d, target[1] + n[1] * d, target[2] + n[2] * d], target };
}

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** A stall's world-space hit box (axis-aligned: stalls only turn by 0 or π). */
export function stallBox(id: StallId): Box {
  const a = toWorld(id, STALL_BOUNDS.min);
  const b = toWorld(id, STALL_BOUNDS.max);
  return {
    min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
    max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
  };
}

/**
 * Slab test: the distance along a unit ray to where it enters `box`, or null
 * when it misses (or the box is behind). A ray starting inside hits at 0.
 * Allocation-free: it runs on every hover frame.
 */
export function rayBox(origin: Vec3, dir: Vec3, box: Box): number | null {
  let near = 0;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(dir[k]) < 1e-12) {
      if (origin[k] < box.min[k] || origin[k] > box.max[k]) return null;
      continue;
    }
    const inv = 1 / dir[k];
    let t0 = (box.min[k] - origin[k]) * inv;
    let t1 = (box.max[k] - origin[k]) * inv;
    if (t0 > t1) {
      const swap = t0;
      t0 = t1;
      t1 = swap;
    }
    if (t0 > near) near = t0;
    if (t1 < far) far = t1;
    if (near > far) return null;
  }
  return near;
}

/** The stall a ray hits first, or null. */
export function pickStall(hits: readonly { id: StallId; distance: number }[]): StallId | null {
  let best: StallId | null = null;
  let distance = Infinity;
  for (const hit of hits) {
    if (hit.distance < distance) {
      distance = hit.distance;
      best = hit.id;
    }
  }
  return best;
}

/** Page UI a pointer over it is meant for, never the street behind. */
const NOT_SCENE = 'a,button,input,label,select,textarea,form,dialog,nav,header,[role=dialog],[data-card],[data-dock],[data-ui]';

/** True when a pointer event on `el` may go to the 3D street (it is page background, not UI). */
export function isSceneTarget(el: Element | null): boolean {
  if (!el || typeof el.closest !== 'function') return false;
  return el.closest(NOT_SCENE) === null;
}

/** A press that barely moved and was short: a tap or a click, never the start of a scroll. */
export const TAP = { distance: 8, ms: 300 } as const;

export function isTap({ dx, dy, ms }: { dx: number; dy: number; ms: number }): boolean {
  return Math.hypot(dx, dy) < TAP.distance && ms < TAP.ms;
}

/** Heading (about +y, 0 down -z) and elevation of a direction, radians. */
const heading = (x: number, z: number) => Math.atan2(x, -z);
const elevation = (x: number, y: number, z: number) => Math.atan2(y, Math.hypot(x, z));

/**
 * The yaw and pitch (radians) that turn the view aimed from `from` at `aim`
 * toward `point`, each capped at ±`max`. Same sign convention as the
 * look-around (lookAround.ts): positive yaw turns toward +x, positive pitch up.
 * Written into `out`, which it returns: the per-frame form.
 */
export function leanToward(
  out: { yaw: number; pitch: number },
  from: Vec3,
  aim: Vec3,
  point: Vec3,
  max: number,
): { yaw: number; pitch: number } {
  const ax = aim[0] - from[0];
  const ay = aim[1] - from[1];
  const az = aim[2] - from[2];
  const px = point[0] - from[0];
  const py = point[1] - from[1];
  const pz = point[2] - from[2];
  let yaw = heading(px, pz) - heading(ax, az);
  if (yaw > Math.PI) yaw -= 2 * Math.PI;
  if (yaw < -Math.PI) yaw += 2 * Math.PI;
  const pitch = elevation(px, py, pz) - elevation(ax, ay, az);
  out.yaw = Math.min(Math.max(yaw, -max), max) + 0;
  out.pitch = Math.min(Math.max(pitch, -max), max) + 0;
  return out;
}

/** Ease in and out (cubic), 0..1 to 0..1. */
export function easeInOut(k: number): number {
  const x = Math.min(Math.max(k, 0), 1);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}
