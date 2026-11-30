import { STOP_ORDER, stalls } from '@/content/stalls';

/** Below this width the stall card is pinned to the bottom (Tailwind `md`, 48rem). */
const WIDE_MIN = 768;
/** The narrowest horizontal view we accept before widening the vertical lens. */
const MIN_HFOV = 44;
const FOV = { min: 50, max: 72 } as const;
/** Phones: the bottom card covers up to ~40%, so the view centre moves ~30% down from the top. */
const PHONE_SHIFT_Y = 0.18;
/** Wide screens: the card sits opposite the stall, so the stall slides away from it. */
const SIDE_SHIFT_X = 0.08;

const deg = (rad: number) => (rad * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/**
 * Lens for a viewport: a 50° vertical field on landscape, widened on tall
 * screens so the street never narrows to a slit, plus a vertical lens shift
 * (a fraction of the height, for `setViewOffset`) that lifts the street above
 * a phone's bottom card.
 */
export function framing(width: number, height: number): { fov: number; shiftY: number; wide: boolean } {
  const aspect = width / height;
  const wide = width >= WIDE_MIN;
  const keepWidth = deg(2 * Math.atan(Math.tan(rad(MIN_HFOV / 2)) / aspect));
  const fov = Math.min(Math.max(keepWidth, FOV.min), FOV.max);
  return { fov, shiftY: wide ? 0 : PHONE_SHIFT_Y, wide };
}

const STOP_SHIFT: readonly number[] = STOP_ORDER.map((id) => {
  const stall = stalls.find((s) => s.id === id);
  if (!stall) return 0;
  return stall.side === 'left' ? SIDE_SHIFT_X : -SIDE_SHIFT_X;
});

/**
 * Horizontal lens shift at rail position `t` (a fraction of the width; positive
 * moves the picture left). Blended between stops with the rail's smoothstep.
 */
export function shiftXAt(t: number, wide: boolean): number {
  if (!wide) return 0;
  const tc = Math.min(Math.max(t, 0), STOP_SHIFT.length - 1);
  const lo = Math.floor(tc);
  const hi = Math.ceil(tc);
  const x = tc - lo;
  const f = x * x * (3 - 2 * x);
  return STOP_SHIFT[lo] + (STOP_SHIFT[hi] - STOP_SHIFT[lo]) * f;
}
