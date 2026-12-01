/*
 * Dentro del escaparate (spec §6): the home is one short film driven by the
 * scroll. Its progress p runs 0 → 1 over the film's tall wrapper, and each
 * beat is a range of p. The camera never cuts between them, and the beat's
 * text lives in the page as an sr-only section (spec §8d): no visible
 * subtitles, so no beat has one now (`subtitle` stays for a later call).
 *
 * Beats 1-3 keep the approved spike's pacing: 5 viewport heights of scroll
 * for its whole run, here spread over night (a held first frame), the dive
 * and the build, which ends with a short hold on the finished site. Each
 * beat's scroll is set in viewport heights (BEAT_VH), its p derived from it.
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

/**
 * Each beat's length in viewport heights of scroll (owner, 2026-12-01: "each
 * section about the same scroll"). Beats 1-4 keep the lengths the owner
 * approved (their old share of a 13 vh run); the reference section is the
 * build (2.7027 vh). Beat 5 is three sections: out of the window, down the
 * street and into the next one (1 build), the paper unfold (1 build), and the
 * explorable hold (as long as beat 4). Street and finale get at least a build each.
 */
const BUILD_VH = 0.2079 * 13;
const ALIVE_VH = 0.0771 * 13;
export const BEAT_VH: Readonly<Record<BeatId, number>> = {
  night: 0.035 * 13,
  dive: 0.16 * 13,
  build: BUILD_VH,
  alive: ALIVE_VH,
  next: 2 * BUILD_VH + ALIVE_VH,
  street: BUILD_VH,
  finale: 2.7496,
};

/** The scroll the film runs over, in viewport heights (the sum of its beats). */
const RUN_VH = Object.values(BEAT_VH).reduce((a, b) => a + b, 0);

/** The film wrapper's height in viewport heights: the scroll runs over all but the last one. */
export const FILM_HEIGHT_VH = RUN_VH + 1;

const ORDER: readonly { id: BeatId; anchor: string; land?: number; project?: ProjectSlug }[] = [
  { id: 'night', anchor: 'noche' },
  { id: 'dive', anchor: 'cristal' },
  { id: 'build', anchor: 'construccion', land: 0.74 },
  { id: 'alive', anchor: 'vida', project: FEATURED[0] },
  // Beat 5 lands half way through its explorable hold, on the next site built.
  { id: 'next', anchor: 'siguiente', land: (2 * BUILD_VH + 0.5 * ALIVE_VH) / (2 * BUILD_VH + ALIVE_VH), project: FEATURED[1] },
  { id: 'street', anchor: 'calle' },
  { id: 'finale', anchor: 'contacto' },
];

export const BEATS: readonly Beat[] = (() => {
  let at = 0;
  return ORDER.map((b, i) => {
    const from = at / RUN_VH;
    at += BEAT_VH[b.id];
    return { ...b, from, to: i === ORDER.length - 1 ? 1 : at / RUN_VH };
  });
})();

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
