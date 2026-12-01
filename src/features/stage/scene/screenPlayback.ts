import type { StageFrame } from '../director';

/** What the Screens component does with a rejected `video.play()`. Pure, so it is unit tested. */
export type PlayVerdict = 'retry' | 'poster';

/**
 * AbortError is not a failure: a `pause()` (or a new load) interrupted a pending
 * play(), as when you scroll past a screen fast or hide the tab. The next time the
 * screen is in range it simply plays again. Autoplay refusal and an unsupported
 * source are permanent for the session: that screen keeps its poster.
 */
export function classifyPlayError(error: unknown): PlayVerdict {
  const name = error instanceof Error || (typeof error === 'object' && error !== null && 'name' in error) ? String((error as { name: unknown }).name) : '';
  return name === 'NotAllowedError' || name === 'NotSupportedError' ? 'poster' : 'retry';
}

/** The clips are H.264 (baseline-compatible, yuv420p): a browser that cannot play it goes straight to posters. */
export const CLIP_TYPE = 'video/mp4; codecs="avc1.42E01E"';

/**
 * How bright the site in the window is, 0..1: it scales with the shop's
 * lights, and across a dressing hand-over it fades to dark glass and back
 * (the old site out by the half-way point, where `screen` flips, the new one
 * in after it). 0 when nothing plays.
 */
export function screenLevel(f: Pick<StageFrame, 'lights' | 'dressingMix' | 'screen'>): number {
  if (!f.screen) return 0;
  const fade = f.dressingMix > 0 ? Math.abs(1 - 2 * f.dressingMix) : 1;
  return f.lights * fade;
}
