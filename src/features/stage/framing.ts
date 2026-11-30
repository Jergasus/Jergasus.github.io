/** Below this width the section card is pinned to the bottom (Tailwind `md`, 48rem). */
const WIDE_MIN = 768;
/** The narrowest horizontal view we accept before widening the vertical lens. */
const MIN_HFOV = 44;
const FOV = { min: 50, max: 72 } as const;
/** Phones: the bottom card covers up to ~40%, so the view centre moves ~30% down from the top. */
const PHONE_SHIFT_Y = 0.18;

const deg = (rad: number) => (rad * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/**
 * Lens for a viewport: a 50° vertical field on landscape, widened on tall
 * screens so the shop never narrows to a slit, plus a vertical lens shift
 * (a fraction of the height, for `setViewOffset`) that lifts the shop above
 * a phone's bottom card.
 */
export function framing(width: number, height: number): { fov: number; shiftY: number; wide: boolean } {
  const aspect = width / height;
  const wide = width >= WIDE_MIN;
  const keepWidth = deg(2 * Math.atan(Math.tan(rad(MIN_HFOV / 2)) / aspect));
  const fov = Math.min(Math.max(keepWidth, FOV.min), FOV.max);
  return { fov, shiftY: wide ? 0 : PHONE_SHIFT_Y, wide };
}
