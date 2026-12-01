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
