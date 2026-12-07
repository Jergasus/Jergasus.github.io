/*
 * A stall waking on the plaza (Task 5e, spec §8h): the cursor, a finger or the keyboard's focus on it. Its lanterns
 * light and pool warm light on the ground, it lifts a touch, its noren swings once, a vermilion brush mark draws in
 * round it, and the other stalls drop back. In within ~150 ms, back within ~250 ms; one stall at a time; under
 * reduced motion every change is instant. Pure: the scene steps it every frame (FilmScene.tsx).
 */

/** Seconds: to wake, to settle back, to draw the brush mark in. */
export const WAKE = { in: 0.15, out: 0.25, draw: 0.25, handover: 0.06 } as const;

/*
 * Task 6c (motion audit 11): the state ramps stay linear (easy to reason about, to turn round), and are shaped where
 * they are drawn: the lift and the light arrive fast and settle (an ease-out), the brush mark starts quick and slows
 * into its tail. (Linear, they moved at a mechanical constant rate.) A stall handed over to the next one lets go in
 * 60 ms (it was 100: up to a tenth of a second dark between two stalls).
 */
/** How awake a stall looks (its lift, lanterns and pool) at a glow. */
export const glowShown = (glow: number): number => 1 - (1 - glow) ** 3;
/** How much of its brush mark is drawn at a draw. */
export const drawShown = (draw: number): number => 1 - (1 - draw) ** 2.5;

export interface Wake {
  /** The woken stall (its pickable index), -1 none. */
  lit: number;
  /** How awake (0..1): the lanterns, the pool of light, the lift, the others dropping back. */
  glow: number;
  /** How much of its brush mark is drawn (0..1). */
  draw: number;
  /** Its noren's swing (−1..1), once, as it wakes. */
  swing: number;
  /** Seconds since it woke. */
  age: number;
}

export const createWake = (): Wake => ({ lit: -1, glow: 0, draw: 0, swing: 0, age: 0 });

/** One frame: `want` is the stall asked for (-1 none). Fills `w` in place. */
export function wakeStep(w: Wake, want: number, dt: number, reduced: boolean): Wake {
  if (reduced) {
    w.lit = want;
    w.glow = w.draw = want >= 0 ? 1 : 0;
    w.swing = 0;
    w.age = 0;
    return w;
  }
  // another stall is asked for: the woken one lets go first, quickly (one at a time)
  if (w.lit >= 0 && want !== w.lit) {
    w.glow = Math.max(0, w.glow - dt / (want >= 0 ? WAKE.handover : WAKE.out));
    if (w.glow === 0) {
      w.lit = -1;
      w.draw = 0;
      w.swing = 0;
    }
    if (want < 0 || w.lit >= 0) {
      w.swing *= Math.exp(-dt * 6);
      return w;
    }
  }
  if (want < 0) return w;
  if (w.lit !== want) {
    w.lit = want;
    w.age = 0;
  }
  w.age += dt;
  w.glow = Math.min(1, w.glow + dt / WAKE.in);
  w.draw = Math.min(1, w.draw + dt / WAKE.draw);
  // one swing: out, back past the rest, still within the second
  w.swing = Math.sin(w.age * 9) * Math.exp(-w.age * 4.2);
  return w;
}
