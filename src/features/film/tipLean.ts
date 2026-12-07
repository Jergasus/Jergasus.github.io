/*
 * The ink cursor's brush tip leaning into its travel (Task 6c, motion audit 5). It leaned per pointer event (so twice
 * as much at 60 Hz as at 120 Hz) and froze at its angle when the mouse stopped. Now: the pointer's velocity in px/s
 * (from the events' own timestamps), a lean wanted from it while it moves and 0 once it has rested LEAN.rest, and the
 * drawn lean following that on a critically damped spring per frame. Pure: inkCursor.ts runs it in a small rAF loop
 * that stops once the tip is upright and still.
 */
import { dampSpring, type Spring } from './progress';

export const LEAN = { omega: 18, gain: 0.015, max: 28, rest: 0.06, smooth: 0.025 } as const;

export interface TipLean {
  lean: Spring;
  vx: number;
  vy: number;
  /** The last move (s and CSS px), -1 none yet. */
  t: number;
  x: number;
  y: number;
}

export const createTipLean = (): TipLean => ({ lean: { x: 0, v: 0 }, vx: 0, vy: 0, t: -1, x: 0, y: 0 });

/** A pointer move at (x, y) at time t (s): the velocity, smoothed over ~25 ms of moves (the same at any event rate). */
export function leanMove(s: TipLean, x: number, y: number, t: number): void {
  const dt = t - s.t;
  if (s.t >= 0 && dt > 0 && dt < 0.1) {
    const k = 1 - Math.exp(-dt / LEAN.smooth);
    s.vx += ((x - s.x) / dt - s.vx) * k;
    s.vy += ((y - s.y) / dt - s.vy) * k;
  } else {
    s.vx = s.vy = 0;
  }
  s.t = t;
  s.x = x;
  s.y = y;
}

/** The lean the travel asks for (deg): right and up lean it, capped. */
export const leanWanted = (vx: number, vy: number): number => Math.max(-LEAN.max, Math.min(LEAN.max, (vx * 0.6 - vy * 0.35) * LEAN.gain));

/** One frame at time now (s): the drawn lean (deg). Returns whether it still moves (false: upright and still, stop). */
export function leanStep(s: TipLean, now: number, dt: number): boolean {
  const moving = s.t >= 0 && now - s.t < LEAN.rest;
  if (!moving) s.vx = s.vy = 0;
  const want = moving ? leanWanted(s.vx, s.vy) : 0;
  dampSpring(s.lean, want, LEAN.omega, dt);
  if (!moving && Math.abs(s.lean.x) < 0.1 && Math.abs(s.lean.v) < 1) {
    s.lean.x = s.lean.v = 0;
    return false;
  }
  return true;
}
