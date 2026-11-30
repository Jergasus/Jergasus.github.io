import { SECTION_ORDER } from '@/content/showcase';

/** Plain tuple vector, three.js axes: +x right, +y up. */
export type Vec3 = [number, number, number];

/** One pose of the camera, keyed by the section it belongs to. */
export interface CameraStop {
  id: string;
  position: Vec3;
  target: Vec3;
}

export interface AnchorRect {
  /** Anchor top relative to the viewport, as `getBoundingClientRect().top`. */
  top: number;
  height: number;
}

/**
 * Continuous rail position over the full `SECTION_ORDER` (index space).
 * Anchor i owns the viewport centre while its middle 50% crosses `viewportH / 2`
 * and returns exactly i there (dwell); between dwells it is linear from i to i+1.
 * Zero-height (hidden) anchors are ignored, yet `t` still indexes the original list.
 * Clamped to `[0, anchors.length - 1]`. Runs every frame, so it allocates nothing.
 */
export function railT(anchors: readonly AnchorRect[], viewportH: number): number {
  const c = viewportH / 2;
  let prev = -1;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (a.height <= 0) continue;
    const from = a.top + a.height * 0.25;
    const to = a.top + a.height * 0.75;
    if (prev < 0) {
      if (c <= from) return i;
    } else {
      const p = anchors[prev];
      const prevTo = p.top + p.height * 0.75;
      if (c < from) return prev + ((c - prevTo) / (from - prevTo)) * (i - prev);
    }
    if (c <= to) return i;
    prev = i;
  }
  return prev < 0 ? 0 : prev;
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
