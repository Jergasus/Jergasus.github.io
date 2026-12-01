/*
 * Dentro del escaparate (spec §6): the home is one short film driven by the
 * scroll. Its progress p runs 0 → 1 over the film's tall wrapper, and each
 * beat is a range of p. The camera never cuts between them, and the beat's
 * text lives in the page as an sr-only section (spec §8d): no visible
 * subtitles, so no beat has one now (`subtitle` stays for a later call).
 *
 * Beats 1-3 keep the approved spike's pacing: 5 viewport heights of scroll
 * for its whole run, here spread over night (a held first frame), the dive
 * and the build, which ends with a short hold on the finished site.
 */

export type BeatId = 'night' | 'dive' | 'build' | 'alive' | 'next' | 'street' | 'finale';

export interface Beat {
  id: BeatId;
  /** The section id, the same in every locale (deep links: `/#construccion`). */
  anchor: string;
  from: number;
  to: number;
  subtitle?: string;
}

/** The film wrapper's height in viewport heights: the scroll runs over all but the last one. */
export const FILM_HEIGHT_VH = 14;

export const BEATS: readonly Beat[] = [
  { id: 'night', anchor: 'noche', from: 0, to: 0.035 },
  { id: 'dive', anchor: 'cristal', from: 0.035, to: 0.195 },
  { id: 'build', anchor: 'construccion', from: 0.195, to: 0.503 },
  { id: 'alive', anchor: 'vida', from: 0.503, to: 0.58 },
  { id: 'next', anchor: 'siguiente', from: 0.58, to: 0.73 },
  { id: 'street', anchor: 'calle', from: 0.73, to: 0.87 },
  { id: 'finale', anchor: 'contacto', from: 0.87, to: 1 },
];

/** The beat at progress p (clamped; p = 1 is the last beat). */
export function beatAt(p: number): Beat {
  for (const beat of BEATS) if (p < beat.to) return beat;
  return BEATS[BEATS.length - 1];
}

export function beatByAnchor(anchor: string): Beat | undefined {
  return BEATS.find((b) => b.anchor === anchor);
}

/** Where a deep link to the beat lands. */
export const beatMid = (beat: Beat): number => (beat.from + beat.to) / 2;
