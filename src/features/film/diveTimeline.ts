/*
 * The dive into the koi pond (Task 5f, owner: "mejorar la animación de meterse dentro del agua"), as a timeline on
 * its own clock (s since the water was struck). Pure: the scene reads it each frame (FilmScene.tsx).
 *   0 .. 0.15     anticipation: a ripple ring spreads from where the water was struck, the koi near it scatter
 *   0.15 .. 1.15  the fall: the camera arcs down with ease-in toward the surface (the water alive under it)
 *   1.0 .. 1.38   the crossing: a wavy waterline sweeps up the view, a burst of bubbles streams up past the camera;
 *                 the scene turns to its underwater view while the line still covers it
 *   1.38 .. 1.9   the settle: eased out with a buoyant overshoot; the content arrives as it begins
 * The way back is the same timeline run backwards and quicker (DIVE.end in ~1.1 s): rise, the waterline sweeping
 * down, the plaza. Either way it can turn round wherever it is.
 */

export const DIVE = { fall: [0.15, 1.15], cross: [1.0, 1.38], settle: [1.38, 1.9], end: 1.9 } as const;
/** The way back: the whole timeline in this long (s). */
export const SURFACE_S = 1.1;

export interface DiveFrame {
  /** The ripple ring from where the water was struck (0..1 out, then gone). */
  ripple: number;
  /** How far along the fall (0..1, eased in). */
  fall: number;
  /**
   * After the fall, on into the crossing: the last few centimetres over the water along the fall's heading (GLIDE_M),
   * eased out (0 at the fall's end .. 1 at the crossing's), so the camera never stops dead before it goes under, and
   * never jumps in speed or heading where the fall ends (review 5f, m7).
   */
  glide: number;
  /** The waterline's sweep up the view (0 none .. 1 past the top), and the burst of bubbles (0..1). */
  cross: number;
  burst: number;
  /** The underwater view (0 above .. 1 under): it changes while the waterline still covers the view. */
  under: number;
  /** How deep it has sunk into its settled place (0 at the surface .. 1 there, past 1 in the overshoot). */
  sink: number;
  /** The panel's content shows. */
  content: boolean;
}

/**
 * The fall's arc (FilmScene.tsx), relative to the struck point at the water's height (x, y up, z toward the camera):
 * a quadratic curve from where the camera was, over the point, to just over the water.
 */
export const DIVE_ARC = { over: [0, 3.2, 1.4], water: [0, 0.1, 0.15] } as const;
/** How far it glides on into the crossing (m), along the fall's own heading as it ends: still just over the water. */
export const GLIDE_M = 0.09;
const ARC_END = Math.hypot(...DIVE_ARC.water.map((v, i) => v - DIVE_ARC.over[i]));
/**
 * The fall's speed as it ends (its easing's slope there, in progress per second), set so that it meets the glide's
 * first speed (review 5f, m7): no step between the two. The curve's end speed is 2·|water − over|·f′, the glide's
 * first is GLIDE_M·2/(the glide's length in s).
 */
const FALL_END_SLOPE = (GLIDE_M * (2 / (DIVE.cross[1] - DIVE.fall[1]))) / (2 * ARC_END / (DIVE.fall[1] - DIVE.fall[0]));

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function diveAt(s: number, out?: DiveFrame): DiveFrame {
  const f = out ?? { ripple: 0, fall: 0, glide: 0, cross: 0, burst: 0, under: 0, sink: 0, content: false };
  // the ripple: its ring spreads over 0.9 s; the water stays rippling round the point until the crossing
  f.ripple = s <= 0 || s >= DIVE.cross[1] ? 0 : Math.min(1, s / 0.9);
  const k = clamp01((s - DIVE.fall[0]) / (DIVE.fall[1] - DIVE.fall[0]));
  // ease in: slow away, quickening, then easing onto the water at the glide's own speed (a cubic from rest, its slope
  // FALL_END_SLOPE at the end)
  f.fall = k * k * (3 - FALL_END_SLOPE + (FALL_END_SLOPE - 2) * k);
  const g = clamp01((s - DIVE.fall[1]) / (DIVE.cross[1] - DIVE.fall[1]));
  f.glide = 1 - (1 - g) * (1 - g);
  const c = clamp01((s - DIVE.cross[0]) / (DIVE.cross[1] - DIVE.cross[0]));
  f.cross = c === 0 || c === 1 ? c : c * c * (3 - 2 * c);
  f.burst = s > DIVE.cross[0] - 0.05 && s < DIVE.end + 0.4 ? Math.sin(Math.PI * clamp01((s - DIVE.cross[0] + 0.05) / 0.9)) : 0;
  // the scene goes under behind the line's last stretch (it covers the view by then)
  f.under = s >= DIVE.cross[1] ? 1 : smooth(DIVE.cross[0] + 0.88 * (DIVE.cross[1] - DIVE.cross[0]), DIVE.cross[1], s);
  // the settle: from the surface to its place, eased out past it (a buoyant overshoot) and back
  // (from the crossing's end: until the view is under the camera stays just over the water)
  const q = clamp01((s - DIVE.cross[1]) / (DIVE.end - DIVE.cross[1]));
  const back = 2.2;
  f.sink = s >= DIVE.end ? 1 : s <= DIVE.cross[1] ? 0 : 1 + (back + 1) * (q - 1) ** 3 + back * (q - 1) ** 2;
  f.content = s >= DIVE.settle[0];
  return f;
}

/**
 * The way back breaks the surface here (the clock, s): the waterline half way down the view. From then the rise has
 * its own forward clock (s since it broke the surface): a ripple ring spreading from where it came up, and a few
 * drops thrown up and falling back (review 5f, m8: the way back is not a rewind, its bubbles rise and it splashes).
 */
export const RISE_BREAK = (DIVE.cross[0] + DIVE.cross[1]) / 2;
/** How long the rise's drops fly (s). */
export const DROPS_S = 0.5;

export function riseAt(since: number): { ripple: number; drops: number } {
  if (since < 0) return { ripple: 0, drops: 0 };
  return { ripple: Math.min(1, since / 0.9), drops: since <= DROPS_S ? 1 : 0 };
}

/** The clock's next tick: forward while diving, backward (quicker) while surfacing, within 0 .. DIVE.end. */
export function diveClock(s: number, diving: boolean, dt: number): number {
  return diving ? Math.min(DIVE.end, s + dt) : Math.max(0, s - (dt * DIVE.end) / SURFACE_S);
}
