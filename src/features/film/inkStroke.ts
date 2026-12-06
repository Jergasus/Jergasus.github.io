/*
 * The cursor's brush (Task 5f, owner: "mejorar la tinta del cursor"): what a stroke of ink does, pure, for the trail
 * (inkCursor.ts). Speed in CSS px per second, widths in CSS px, ages in seconds.
 */

/** How long a stroke takes to dry away (s). */
export const INK_DRY = 1.4;

/** The brush's width at a speed: slow, thick and pooled; fast, thin. Smooth all the way. */
export const widthAt = (speed: number): number => 2.4 + 11 * Math.exp(-((Math.max(0, speed) / 600) ** 1.3));

/** How dry the brush runs at a speed (0 wet .. 1 all streaks): flying white comes in past ~600 px/s. */
export function dryness(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - 600) / 1900));
  return t * t * (3 - 2 * t);
}

/** A dab's ink at an age: how much is left (1 wet .. 0 dry) and how far it has bled (0 .. 1). */
export function ageOf(age: number): { ink: number; bleed: number } {
  if (age <= 0) return { ink: 1, bleed: 0 };
  if (age >= INK_DRY) return { ink: 0, bleed: 1 };
  const k = age / INK_DRY;
  return { ink: (1 - k) ** 1.3, bleed: Math.sqrt(k) };
}

/** A stroke tapers in where the brush lands: the width's share at its i-th dab. */
export const taper = (i: number): number => Math.min(1, 0.25 + i * 0.19);

/** A droplet thrown off the stroke: how far out (px, along the outward side) and how big (px radius). */
export interface Droplet {
  dist: number;
  along: number;
  r: number;
}

/**
 * A sharp change of direction (`turn`, rad) or a fast flick throws one to three droplets; a gentle curve, none.
 * `rnd` is the caller's (seeded) random; the caller keeps them occasional (a few a second at most).
 */
export function dropletsAt({ turn, speed }: { turn: number; speed: number }, rnd: () => number): Droplet[] {
  const sharp = Math.abs(turn) > 1.2 && speed > 500;
  const flick = speed > 2600;
  if (!sharp && !flick) return [];
  const n = 1 + Math.floor(rnd() * (sharp ? 3 : 2));
  return Array.from({ length: Math.min(3, n) }, () => ({ dist: 8 + rnd() * 20, along: (rnd() - 0.5) * 14, r: 0.8 + rnd() * 2.4 }));
}
