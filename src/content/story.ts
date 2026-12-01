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
 *
 * Beat 5 (next) lands on the second site built and explorable (`land`).
 */

import { projects, type ProjectSlug } from './projects';

export type BeatId = 'night' | 'dive' | 'build' | 'alive' | 'next' | 'street' | 'finale';

export interface Beat {
  id: BeatId;
  /** The section id, the same in every locale (deep links: `/#construccion`). */
  anchor: string;
  from: number;
  to: number;
  subtitle?: string;
  /** Where a deep link lands within the beat (0..1, default the middle): the build lands on the finished site. */
  land?: number;
  /** The featured case the beat shows (spec §8c: chosen by data, so a better case is a one-line swap). */
  project?: ProjectSlug;
}

/**
 * The featured cases, in the data's order (spec §8c: a `featured` flag, 2-3 of
 * them): featured[0] is the first dive (beats 2-4), featured[1] the second
 * (beat 5). Swapping a case in is a data change.
 */
export const FEATURED: readonly ProjectSlug[] = projects.filter((p) => p.featured).map((p) => p.slug);

/** The film wrapper's height in viewport heights: the scroll runs over all but the last one. */
export const FILM_HEIGHT_VH = 14;

export const BEATS: readonly Beat[] = [
  { id: 'night', anchor: 'noche', from: 0, to: 0.035 },
  { id: 'dive', anchor: 'cristal', from: 0.035, to: 0.195 },
  { id: 'build', anchor: 'construccion', from: 0.195, to: 0.4029, land: 0.74 },
  { id: 'alive', anchor: 'vida', from: 0.4029, to: 0.48, project: FEATURED[0] },
  // Beat 5 runs out of one window, down the street and into the next, then unfolds its site: ~3 vh.
  { id: 'next', anchor: 'siguiente', from: 0.48, to: 0.71, land: 0.88, project: FEATURED[1] },
  { id: 'street', anchor: 'calle', from: 0.71, to: 0.839 },
  { id: 'finale', anchor: 'contacto', from: 0.839, to: 1 },
];

/** The featured case the film dives into first: the one that builds and comes alive (beats 2-4). */
export const FIRST_CASE: ProjectSlug = FEATURED[0];
/** The second featured case: beat 5 dives into its window and unfolds its site. */
export const NEXT_CASE: ProjectSlug = FEATURED[1];

/** The beat at progress p (clamped; p = 1 is the last beat). */
export function beatAt(p: number): Beat {
  for (const beat of BEATS) if (p < beat.to) return beat;
  return BEATS[BEATS.length - 1];
}

export function beatByAnchor(anchor: string): Beat | undefined {
  return BEATS.find((b) => b.anchor === anchor);
}

/** Where a deep link to the beat lands (the middle, unless the beat sets `land`). */
export const beatMid = (beat: Beat): number => beat.from + (beat.to - beat.from) * (beat.land ?? 0.5);
