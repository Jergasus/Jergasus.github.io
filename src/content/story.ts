/*
 * Dentro del escaparate (spec §8i, §8h): the home is one short film driven by
 * the scroll, in real time, in ink with colour accents. Its progress p runs
 * 0 → 1 over the film's tall wrapper, and each beat is a range of p; the beat's
 * text lives in the page as an sr-only section (spec §8d: no visible subtitles).
 *
 * The journey opens the site: a hanging scroll unrolls (the loader) and the
 * scroll pushes into its painting of the first torii, which becomes the 3D
 * world; a short climb up the stairs into a sea of ink clouds; a hidden cut;
 * the clouds part as the camera sinks onto the plaza, where the scroll ENDS:
 * the plaza is the end of the page (`hub`). The finale takes no scroll: its
 * section sits on the plaza at p = 1 (`#contacto` lands there).
 */

import type { Locale } from '@/i18n/routing';
import { projects, type ProjectSlug } from './projects';

export type BeatId = 'foot' | 'climb' | 'clouds' | 'descent' | 'hub' | 'finale';

export interface Beat {
  id: BeatId;
  /** The section id, the same in every locale (deep links: `/#subida`). */
  anchor: string;
  from: number;
  to: number;
  subtitle?: string;
  /** Where a deep link lands within the beat (0..1, default the middle). */
  land?: number;
  /** The featured case the beat shows (spec §8c: chosen by data, so a better case is a one-line swap). */
  project?: ProjectSlug;
}

/**
 * The featured cases, in the data's order (spec §8c: a `featured` flag, 1-3 of
 * them). Each is a stall on the plaza whose story plays on a tap.
 */
export const FEATURED: readonly ProjectSlug[] = projects.filter((p) => p.featured).map((p) => p.slug);

/**
 * The stall stories' sections in viewport heights (shopTimeline.ts): the dive
 * and the build as the approved act 1 had them (their old share of a 13 vh
 * run), and the built site's explorable hold. The build is the reference
 * section of the owner's pacing rule ("each section about the same scroll").
 */
export const SECTION_VH = { dive: 0.16 * 13, build: 0.2079 * 13, alive: 0.0771 * 13 } as const;

/**
 * The journey's scroll in viewport heights, and its marks as shares of it (the ink path's own, film/ink/path.ts):
 * the push into the painting done, the cloud sea closing in, the hidden cut, the plaza in view under the parting
 * clouds (live only once the descent is done: timeline.ts, Task 8).
 *
 * The owner approved the spike's 8 (art/realtime/ink, LAN :4181); Task 5d shortened the torii climb (6.45); Task 6a
 * (owner: "desde la vista de bajar de las nubes hasta que me puedo mover en la plaza pasa demasiado tiempo del
 * scroll") shortened the descent from ~3.2 to ~1 vh of scroll, the page with it. Everything up to the cut keeps the
 * scroll it had (TUNED_VH: its marks in viewport heights are unchanged); only the descent is new.
 */
export const JOURNEY_VH = 4.26;
/** The journey's length its first stretches were tuned at, and their marks there: their lengths in vh are kept. */
const TUNED_VH = 6.45;
const TUNED = { swap: 0.149, sea: 0.428, cut: 0.505 } as const;
/** From the cut, how far (vh) until the clouds have cleared the stalls: the plaza is in view (the plaza beat; live at the journey end). */
export const CLOUDS_CLEAR_VH = 0.32;
export const JOURNEY_MARKS = {
  swap: (TUNED.swap * TUNED_VH) / JOURNEY_VH,
  sea: (TUNED.sea * TUNED_VH) / JOURNEY_VH,
  cut: (TUNED.cut * TUNED_VH) / JOURNEY_VH,
  plaza: (TUNED.cut * TUNED_VH + CLOUDS_CLEAR_VH) / JOURNEY_VH,
} as const;
/** A stretch of the journey tuned at 6.45 vh, in the journey's u now (the same scroll in vh). */
export const tunedU = (u: number): number => (u * TUNED_VH) / JOURNEY_VH;

/**
 * Each beat's length in viewport heights of scroll: the journey's stretch between its marks, and the
 * plaza's adds a short hold where the plaza goes live. The finale takes no scroll.
 */
const HOLD_VH = 0.08;
const M = JOURNEY_MARKS;
export const BEAT_VH: Readonly<Record<BeatId, number>> = {
  foot: M.swap * JOURNEY_VH,
  climb: (M.sea - M.swap) * JOURNEY_VH,
  clouds: (M.cut - M.sea) * JOURNEY_VH,
  descent: (M.plaza - M.cut) * JOURNEY_VH,
  hub: (1 - M.plaza) * JOURNEY_VH + HOLD_VH,
  finale: 0,
};

/** The scroll the film runs over, in viewport heights (the sum of its beats). */
const RUN_VH = Object.values(BEAT_VH).reduce((a, b) => a + b, 0);

/** The film wrapper's height in viewport heights: the scroll runs over all but the last one. */
export const FILM_HEIGHT_VH = RUN_VH + 1;

/** Where the journey ends (the camera on the plaza's hand-off view): the hold before the end of the scroll. */
export const JOURNEY_END = 1 - HOLD_VH / RUN_VH;

const ORDER: readonly { id: BeatId; anchor: string; land?: number; project?: ProjectSlug }[] = [
  // The top of the page is the hanging scroll.
  { id: 'foot', anchor: 'inicio', land: 0 },
  { id: 'climb', anchor: 'subida' },
  { id: 'clouds', anchor: 'nubes' },
  { id: 'descent', anchor: 'descenso' },
  // The plaza lands at the very end of the scroll, live.
  { id: 'hub', anchor: 'plaza', land: 1 },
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

/** The first featured case (its shot loads with the scene: the fly build is made for it). */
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

/** The list style per locale (the English copy is British: no serial comma). */
const LIST_LOCALE: Record<Locale, string> = { es: 'es', ca: 'ca', en: 'en-GB' };

/**
 * The values a beat's copy takes from the data, so it grows with the clients
 * and never hard-codes a name: the plaza lists every client and every product.
 */
export function beatValues(id: BeatId, locale: Locale): Record<string, string> {
  const list = (names: string[]) => new Intl.ListFormat(LIST_LOCALE[locale], { type: 'conjunction' }).format(names);
  if (id === 'hub') {
    return {
      clients: list(projects.filter((p) => p.kind === 'business').map((p) => p.name)),
      products: list(projects.filter((p) => p.kind === 'product').map((p) => p.name)),
    };
  }
  return {};
}
