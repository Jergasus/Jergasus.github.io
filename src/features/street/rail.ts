import { STOP_ORDER } from '@/content/stalls';
import type { CameraStop, Vec3 } from './layout';

export interface AnchorRect {
  /** Anchor top relative to the viewport, as `getBoundingClientRect().top`. */
  top: number;
  height: number;
}

/**
 * Continuous rail position over the full `STOP_ORDER` (index space).
 * Anchor i owns the viewport centre while its middle 50% crosses `viewportH / 2`
 * and returns exactly i there (dwell); between dwells it is linear from i to i+1.
 * Zero-height (hidden) anchors are ignored, yet `t` still indexes the original list.
 * Clamped to `[0, anchors.length - 1]`.
 */
export function railT(anchors: readonly AnchorRect[], viewportH: number): number {
  const c = viewportH / 2;
  const live = anchors
    .map((a, index) => ({ index, from: a.top + a.height * 0.25, to: a.top + a.height * 0.75, h: a.height }))
    .filter((a) => a.h > 0);
  if (live.length === 0) return 0;
  if (c <= live[0].from) return live[0].index;
  for (let k = 0; k < live.length; k++) {
    const a = live[k];
    if (c <= a.to) return a.index;
    const next = live[k + 1];
    if (!next) return a.index;
    if (c < next.from) {
      const f = (c - a.to) / (next.from - a.to);
      return a.index + f * (next.index - a.index);
    }
  }
  return live[live.length - 1].index;
}

const lerp3 = (a: Vec3, b: Vec3, f: number): Vec3 => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
  a[2] + (b[2] - a[2]) * f,
];

/** Camera pose: smoothstep between `stops[floor(t)]` and `stops[ceil(t)]`. */
export function poseAt(t: number, stops: readonly CameraStop[]): { position: Vec3; target: Vec3 } {
  const tc = Math.min(Math.max(t, 0), stops.length - 1);
  const lo = Math.floor(tc);
  const hi = Math.ceil(tc);
  const x = tc - lo;
  const f = x * x * (3 - 2 * x);
  return {
    position: lerp3(stops[lo].position, stops[hi].position, f),
    target: lerp3(stops[lo].target, stops[hi].target, f),
  };
}

/** Index of the closest stop, clamped to the valid `STOP_ORDER` range. */
export function nearestStop(t: number): number {
  return Math.min(Math.max(Math.round(t), 0), STOP_ORDER.length - 1);
}
