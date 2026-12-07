const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * The film's progress, 0..1, from its wrapper's rect: 0 with its top at the
 * top of the view, 1 when its bottom reaches the bottom of the view.
 */
export function filmProgress(rect: { top: number; height: number }, viewportH: number): number {
  const range = rect.height - viewportH;
  if (range <= 0) return 0;
  return clamp01(-rect.top / range) || 0; // never -0
}

/** The document scroll position that puts the film at progress p (`filmTop` in document px). */
export function scrollForProgress(p: number, filmTop: number, filmHeight: number, viewportH: number): number {
  return filmTop + clamp01(p) * Math.max(filmHeight - viewportH, 0);
}

/** Below this the damped value lands on its target exactly (so p = 0 is exactly the night pose again). */
const LAND = 1e-5;

/** Frame-rate independent exponential damping toward `target`. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  const next = current + (target - current) * (1 - Math.exp(-lambda * dt));
  return Math.abs(next - target) < LAND ? target : next;
}

/** A value followed by a critically damped spring: where it is and how fast it moves (per s). */
export interface Spring {
  x: number;
  v: number;
}

/**
 * One step of a critically damped spring toward `target` (Task 6c, motion audit 2): the exact solution over dt, so
 * frame-rate independent. Unlike `damp` it carries a velocity, so a target that moves in steps (a notched wheel, a
 * jump) never makes a step in speed: it gathers speed and settles, never past the target it settles on (its response
 * is a weighted average of the targets it was given, the weights never negative). Lands on the target exactly.
 */
export function dampSpring(s: Spring, target: number, omega: number, dt: number): number {
  const e = Math.exp(-omega * dt);
  const d = s.x - target;
  const c = s.v + omega * d;
  s.x = target + (d + c * dt) * e;
  s.v = (c - omega * (d + c * dt)) * e;
  if (Math.abs(s.x - target) < LAND && Math.abs(s.v) < LAND * omega) {
    s.x = target;
    s.v = 0;
  }
  return s.x;
}

/** The longest gap between two seen frames a carried velocity is measured over (the frame step's own clamp). */
export const MAX_SEEN_DT = 0.1;

/**
 * The time between the frame seen now and the one before (Task 6d, item 18: it was unclamped, so after a hidden tab
 * or a long stall a fly asked for began that far into its curve). The first frame takes the frame's own step.
 */
export function seenGap(time: number, seenAt: number, dt: number): number {
  return seenAt >= 0 ? Math.min(Math.max(time - seenAt, 0), MAX_SEEN_DT) : dt;
}
