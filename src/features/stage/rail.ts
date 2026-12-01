import { SECTION_ORDER } from '@/content/showcase';

/** Plain tuple vector, three.js axes: +x right, +y up. */
export type Vec3 = [number, number, number];

/** One pose of the camera, keyed by the section it belongs to. */
export interface CameraStop {
  id: string;
  position: Vec3;
  target: Vec3;
}

/** A camera pose; `writePose` fills one in place. */
export interface Pose {
  position: Vec3;
  target: Vec3;
}

/**
 * Camera pose at `t` (smoothstep between `stops[floor(t)]` and `stops[ceil(t)]`),
 * written into `out`, which it returns. The per-frame form: no allocation.
 */
export function writePose<T extends Pose>(t: number, stops: readonly CameraStop[], out: T): T {
  const tc = Math.min(Math.max(t, 0), stops.length - 1);
  const lo = Math.floor(tc);
  const hi = Math.ceil(tc);
  const x = tc - lo;
  const f = x * x * (3 - 2 * x);
  const a = stops[lo];
  const b = stops[hi];
  for (let k = 0; k < 3; k++) {
    out.position[k] = a.position[k] + (b.position[k] - a.position[k]) * f;
    out.target[k] = a.target[k] + (b.target[k] - a.target[k]) * f;
  }
  return out;
}

/** Camera pose: smoothstep between `stops[floor(t)]` and `stops[ceil(t)]`. */
export function poseAt(t: number, stops: readonly CameraStop[]): Pose {
  return writePose(t, stops, { position: [0, 0, 0], target: [0, 0, 0] });
}

/** Index of the closest stop, clamped to the valid `SECTION_ORDER` range. */
export function nearestStop(t: number): number {
  return Math.min(Math.max(Math.round(t), 0), SECTION_ORDER.length - 1);
}
