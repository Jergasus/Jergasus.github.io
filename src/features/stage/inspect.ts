import type { Vec3 } from './director';

/*
 * Inspect (spec §8.2): the pure half. The hit-test and gesture helpers shared
 * by the shop window (Task 7 re-targets inspect onto it): the ray test, the
 * tests that keep a click on page UI or a scroll gesture from ever opening
 * it, and the camera lean and ease.
 */

export interface Box {
  min: Vec3;
  max: Vec3;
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

/** Page UI a pointer over it is meant for, never the stage behind. */
const NOT_SCENE = 'a,button,input,label,select,textarea,form,dialog,nav,header,[role=dialog],[data-card],[data-dock],[data-ui]';

/** True when a pointer event on `el` may go to the 3D stage (it is page background, not UI). */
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
 * look-around: positive yaw turns toward +x, positive pitch up.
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
