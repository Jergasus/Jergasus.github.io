import type { Vec3 } from './layout';

const rad = (d: number) => (d * Math.PI) / 180;

/** Desktop look-around: how far the pointer can turn the view, and how fast it follows (1/s). */
export const LOOK = { yaw: rad(4), pitch: rad(2.5), lambda: 3.5 } as const;

const clamp1 = (v: number) => Math.min(Math.max(v, -1), 1);

/** Goal yaw/pitch (radians) for a normalised pointer, -1..1 (pass `out` to reuse an object per frame). Right looks right, low looks down. Centred is exactly 0. */
export function lookGoal(
  pointer: { x: number; y: number },
  out: { yaw: number; pitch: number } = { yaw: 0, pitch: 0 },
): { yaw: number; pitch: number } {
  out.yaw = clamp1(pointer.x) * LOOK.yaw;
  out.pitch = -clamp1(pointer.y) * LOOK.pitch + 0; // + 0: never -0
  return out;
}

/**
 * Turns the look-at point around `from` by `yaw` (positive towards +x) and
 * `pitch` (positive up), keeping its distance. Written into `out`, which it
 * returns: the per-frame form, no allocation. A zero offset returns `to`.
 */
export function rotateLook(out: Vec3, from: Vec3, to: Vec3, yaw: number, pitch: number): Vec3 {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len = Math.hypot(dx, dy, dz);
  if (len === 0) {
    out[0] = to[0];
    out[1] = to[1];
    out[2] = to[2];
    return out;
  }
  const heading = Math.atan2(dx, -dz) + yaw;
  const elevation = Math.asin(dy / len) + pitch;
  const flat = Math.cos(elevation);
  out[0] = from[0] + len * Math.sin(heading) * flat;
  out[1] = from[1] + len * Math.sin(elevation);
  out[2] = from[2] - len * Math.cos(heading) * flat;
  return out;
}
