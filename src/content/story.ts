/*
 * Dentro del escaparate (spec §6, §8f): the home is one short film driven by
 * the scroll. Its progress p runs 0 → 1 over the film's tall wrapper, and each
 * beat is a range of p. The camera never cuts between them, and the beat's
 * text lives in the page as an sr-only section (spec §8d): no visible
 * subtitles, so no beat has one now (`subtitle` stays for a later call).
 *
 * Act 1 is guided: night, the dive, featured[0]'s build and its explorable
 * hold. Act 2 (spec §8f, revised by the owner): out through its glass
 * (`exit`) and up over the hub, a plaza where every client is a stall, where
 * the scroll ENDS (`hub`, a short settle): the plaza is the end of the page.
 * The finale (your business) takes no scroll: a tap on the dark stall asks
 * for it, so its section sits on the plaza at p = 1 (`#contacto` lands there).
 */

import { projects, type ProjectSlug } from './projects';

export type BeatId = 'night' | 'dive' | 'build' | 'alive' | 'exit' | 'hub' | 'finale';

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
 * The featured cases, in the data's order (spec §8c: a `featured` flag, 1-3 of
 * them): featured[0] is the guided first story (beats 2-4). The others are
 * lit stalls on the plaza like every client (their stories are opt-in, Task 5).
 */
export const FEATURED: readonly ProjectSlug[] = projects.filter((p) => p.featured).map((p) => p.slug);

/**
 * Each beat's length in viewport heights of scroll (owner, 2026-12-01: "each
 * section about the same scroll"). Beats 1-4 keep the lengths the owner
 * approved (their old share of a 13 vh run); the reference section is the
 * build (2.7027 vh). The exit (out through the glass and up over the plaza)
 * is one section; the plaza settles over half of beat 4's hold and the scroll
 * ends there. The finale takes no scroll (a tap on the dark stall).
 */
const BUILD_VH = 0.2079 * 13;
const ALIVE_VH = 0.0771 * 13;
export const BEAT_VH: Readonly<Record<BeatId, number>> = {
  night: 0.035 * 13,
  dive: 0.16 * 13,
  build: BUILD_VH,
  alive: ALIVE_VH,
  exit: BUILD_VH,
  hub: 0.5 * ALIVE_VH,
  finale: 0,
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
  { id: 'exit', anchor: 'salida' },
  // The plaza lands past its short settle, on the view the scroll ends on.
  { id: 'hub', anchor: 'plaza', land: 0.6 },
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

/** The beats the scroll runs through (the finale takes none: it sits at p = 1, on the plaza). */
export const SCROLL_BEATS: readonly Beat[] = BEATS.filter((b) => b.to > b.from);

/** The featured case the film dives into first: the one that builds and comes alive (beats 2-4). */
export const FIRST_CASE: ProjectSlug = FEATURED[0];

/** The beat at progress p (clamped; p = 1 is the plaza, where the scroll ends). */
export function beatAt(p: number): Beat {
  for (const beat of SCROLL_BEATS) if (p < beat.to) return beat;
  return SCROLL_BEATS[SCROLL_BEATS.length - 1];
}

export function beatByAnchor(anchor: string): Beat | undefined {
  return BEATS.find((b) => b.anchor === anchor);
}

/** Where a deep link to the beat lands (the middle, unless the beat sets `land`). */
export const beatMid = (beat: Beat): number => beat.from + (beat.to - beat.from) * (beat.land ?? 0.5);
