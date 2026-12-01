/*
 * Beat 1's blueprint lens (spec §8e, item 1): a soft circle around the cursor
 * or the finger shows the chalk-blue blueprint under the night (the shop, the
 * ground, the dark behind it). Ambient interaction, never story state: the
 * scene steps it with its own clock, and only its availability (`frame.lens`)
 * comes from p.
 *
 * A mouse is followed closely. A finger is only a hint: the focus drifts
 * toward the last touch, a short trail follows the finger (~300 ms), and once
 * the finger has been idle the focus glides back to the centre.
 */

export type PointerKind = 'mouse' | 'touch';

export const LENS = {
  /** A finger idle this long (ms): the focus heads home. */
  idleMs: 1800,
  /** How long a trail point lasts (ms). */
  trailMs: 300,
  /** Damping rates (1/s): a mouse is followed closely, a touch drifts, home is a slow glide. */
  mouseRate: 18,
  touchRate: 3.2,
  homeRate: 1.3,
} as const;

/** The last pointer: NDC (-1..1, y up), its kind and when (ms, performance.now). */
export interface LensInput {
  x: number;
  y: number;
  kind: PointerKind;
  at: number;
}

export interface LensGoal {
  x: number;
  y: number;
  /** How fast the focus heads there (1/s). */
  rate: number;
}

/** Where the lens heads for now: the cursor; the last touch until the finger is idle; else the centre. */
export function lensGoal(input: LensInput | null, now: number, out: LensGoal): LensGoal {
  if (input && (input.kind === 'mouse' || now - input.at < LENS.idleMs)) {
    out.x = input.x;
    out.y = input.y;
    out.rate = input.kind === 'mouse' ? LENS.mouseRate : LENS.touchRate;
    return out;
  }
  out.x = 0;
  out.y = 0;
  out.rate = LENS.homeRate;
  return out;
}

/** One step of the focus toward its goal (frame-rate independent), in place. */
export function stepLens<T extends { x: number; y: number }>(lens: T, goal: LensGoal, dt: number): T {
  const k = 1 - Math.exp(-goal.rate * Math.max(dt, 0));
  lens.x += (goal.x - lens.x) * k;
  lens.y += (goal.y - lens.y) * k;
  return lens;
}

/** A trail point's strength at its age (ms): 1 when new, 0 after LENS.trailMs. */
export function trailStrength(ageMs: number): number {
  const t = 1 - Math.max(ageMs, 0) / LENS.trailMs;
  return t <= 0 ? 0 : t;
}

/** The lens's radius (CSS px): a wider share of a phone's narrow view. */
export function lensRadius(view: { width: number; height: number }): number {
  const short = Math.min(view.width, view.height);
  return short * (view.width < view.height ? 0.3 : 0.18);
}
