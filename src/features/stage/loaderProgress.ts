/** Where the idle creep stops: the sign loader never looks stuck at nothing, but never promises more than it knows. */
export const CREEP_MAX = 0.15;
const CREEP_TAU = 2.2;

/** A gentle 0 -> CREEP_MAX climb over `seconds` while the JS chunk and the kit have not reported anything. */
export function creep(seconds: number): number {
  return CREEP_MAX * (1 - Math.exp(-Math.max(seconds, 0) / CREEP_TAU));
}

/** What the sign loader is heading for: the real progress, but never below the creep. */
export function displayTarget(progress: number, seconds: number): number {
  return Math.min(Math.max(Math.max(progress, creep(seconds)), 0), 1);
}

/** Progress of segment `index` of `count` equal consecutive segments of the drawing, 0..1. */
export function segmentProgress(p: number, index: number, count: number): number {
  return Math.min(Math.max(p * count - index, 0), 1);
}

/**
 * The opacities a sign letter steps through as it warms up, like a neon tube
 * striking: dark, a first flicker, a dim glow, lit. Never a smooth fade.
 */
export const LETTER_STEPS = [0, 0.35, 0.15, 0.6, 1] as const;

/**
 * How lit letter `index` of `count` is at progress `p` (0..1): the letters come
 * on in order, each over its own equal share of the progress, stepping through
 * LETTER_STEPS. A letter is fully lit once the progress has passed its share.
 */
export function letterLevel(p: number, index: number, count: number): number {
  const k = segmentProgress(p, index, count);
  if (k >= 1) return 1;
  const last = LETTER_STEPS.length - 1;
  return LETTER_STEPS[Math.min(Math.floor(k * last), last - 1)];
}
