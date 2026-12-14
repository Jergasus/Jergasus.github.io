/*
 * The arrival's settle (Task 8, point 5). The plaza goes live only once the arrival is complete (timeline.ts: the
 * descent done, the camera at rest on the hand-off view), so a visitor who stops scrolling with the plaza already in
 * view but the descent not quite done would be left just short of it, nothing usable. When the scroll stops there, the
 * film completes the last stretch by itself: after a short pause in input, an eased scroll to the end of the journey.
 *
 * - Only in the final stretch: from the plaza beat (the clouds cleared, story.ts CLOUDS_CLEAR_VH after the cut, so the
 *   hidden cut is never crossed by it) to the end of the scroll.
 * - Only after the visitor's own stop going down (their wheel, touch or keys: never a jump or a deep link), never against
 *   a scroll upward, never while a finger is down, once per stop.
 * - Any new wheel, touch or key input cancels it at once (the visitor leads).
 * The film runs only without reduced motion (the calm page has none), so neither does this.
 */

/** The pause in input before the settle starts (ms), and its length (ms) for a short and a long way left. */
export const SETTLE = { pauseMs: 220, minMs: 400, maxMs: 600 } as const;

export interface SettleAsk {
  /** The film's scroll target (0..1) where the scroll stopped. */
  target: number;
  /** Where the final stretch starts (the plaza beat's start, p). */
  from: number;
  /** The last direction the visitor scrolled (-1 up, 0 none yet, 1 down). */
  dir: number;
  /** A finger is on the screen. */
  finger: boolean;
  /** This stop has had its settle (done or cancelled), or it was not the visitor's (no input of theirs since). */
  settled: boolean;
  /** The film can take it: ready, on the journey (no story, no live site, no pond). */
  free: boolean;
}

/** Whether the film should complete the arrival by itself now (the input paused). Pure. */
export function wantsSettle(a: SettleAsk): boolean {
  return a.free && !a.finger && !a.settled && a.dir > 0 && a.target >= a.from && a.target < 1 - 1e-4;
}

/** How long the settle takes (ms) for a way of `px` pixels: 400 ms for a short way, up to 600 ms for a long one. Pure. */
export function settleMs(px: number): number {
  return Math.round(Math.min(SETTLE.maxMs, Math.max(SETTLE.minMs, 400 + Math.abs(px) * 0.4)));
}

/** The settle's ease at t (0..1): in and out (cubic), from rest to rest. Pure. */
export function settleEase(t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/**
 * What stops or arms the settle (review 8, 3a and 3b): the visitor's scrolling input (a wheel, a finger, a scrolling
 * key), any other input of theirs (a click, Tab, Esc), or a change the page makes itself (a resize or a rotation that
 * restores the scroll, a jump).
 */
export type SettleInput = 'scroll' | 'other' | 'page';

/**
 * After an input of `kind`: a settle under way stops at once (always), and whether the stop is settled. Only the
 * visitor's own scrolling lets the next stop have its settle; anything else cancels it for good, until they scroll
 * again. Pure.
 */
export function afterInput(kind: SettleInput): { cancel: true; settled: boolean } {
  return { cancel: true, settled: kind !== 'scroll' };
}

/** Whether a key scrolls the page (the arrows up and down, the page keys, Space, Home and End). Pure. */
export function scrollKey(key: string): boolean {
  return key === 'ArrowDown' || key === 'ArrowUp' || key === 'PageDown' || key === 'PageUp' || key === ' ' || key === 'End' || key === 'Home';
}
