/*
 * The camera's fly to a stall and back over the plaza (owner: "make it feel great"): one eased move over FLY_S
 * seconds, its position along a gentle arc (FilmScene.tsx). Pure.
 *
 * Task 6c (motion audit 8 and 14): a fly that starts from a moving camera (a fly turned round mid-way, a story's
 * end still drifting) carries that velocity on: the eased blend from where it left to where it goes, plus the
 * quintic Hermite velocity term (t − 6t³ + 8t⁴ − 3t⁵) scaled by its first velocity, which adds that velocity at its
 * start with no early decay (no acceleration of its own there) and nothing at its end (it still lands at rest). It
 * never restarts from a standstill, at any speed a fly reaches (fix round 1, I2: a 30 m/s cap clipped flies that
 * peak at 3·distance/FLY_S, 48+ m/s).
 */

export const FLY_S = 1.05;
/** No carried velocity faster than this (m/s, or look-point m/s): far above any fly (~100 m/s across the plaza), a
 * guard against a glitched frame only. */
export const FLY_CARRY_MAX = 250;

/** Ease in and out, a long soft landing (the camera arrives, it does not stop). */
export const flyEase = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** The carried velocity's share at t: slope 1 and no curvature at 0, nothing left (no slope, no curvature) at 1. */
export const flyCarry = (t: number): number => {
  const t3 = t * t * t;
  return t - 6 * t3 + 8 * t3 * t - 3 * t3 * t * t;
};

export interface Vec {
  x: number;
  y: number;
  z: number;
}

/**
 * Where the fly is at t (0..1 of FLY_S along the way, k its eased share): from `from` toward `to`, plus `v0` (per s,
 * the camera's velocity as it left) carried on. Written into `out`, which may be `to`.
 */
export function flyAt(t: number, k: number, from: Vec, v0: Vec, to: Vec, out: Vec, length = FLY_S): Vec {
  const c = flyCarry(Math.min(1, Math.max(0, t))) * length;
  out.x = from.x + (to.x - from.x) * k + v0.x * c;
  out.y = from.y + (to.y - from.y) * k + v0.y * c;
  out.z = from.z + (to.z - from.z) * k + v0.z * c;
  return out;
}

/** A velocity measured between two frames, capped (FLY_CARRY_MAX); nothing over no time. Written into `out`. */
export function carried(now: Vec, before: Vec, dt: number, out: Vec): Vec {
  if (!(dt > 0)) {
    out.x = out.y = out.z = 0;
    return out;
  }
  out.x = (now.x - before.x) / dt;
  out.y = (now.y - before.y) / dt;
  out.z = (now.z - before.z) / dt;
  const v = Math.hypot(out.x, out.y, out.z);
  if (v > FLY_CARRY_MAX) {
    out.x *= FLY_CARRY_MAX / v;
    out.y *= FLY_CARRY_MAX / v;
    out.z *= FLY_CARRY_MAX / v;
  }
  return out;
}
