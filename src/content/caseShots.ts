import type { ProjectSlug } from './projects';

/*
 * The real captures a product's case page is built from (Task 7). scripts/capture-cases.ts takes them from the
 * product itself (the live site, or the app's own build for Rally Voley) at fixed viewports, and writes each one at
 * its `widths` in AVIF and WebP under public/cases/<slug>/. Nothing here is a mock-up: every file is a screenshot.
 *
 * Each capture's alt is in messages/{es,ca,en}.json, caseStudies.<product>.shots.<id>, and describes these exact files
 * (in terms that hold from one day to the next). A re-capture (the script's --recapture) means checking every alt again.
 */

export type ProductSlug = Extract<ProjectSlug, 'questday' | 'sakurai' | 'rally-voley'>;
export const PRODUCT_SLUGS: readonly ProductSlug[] = ['questday', 'sakurai', 'rally-voley'];

/** The languages a product's own UI exists in: its captures follow the page's language when it can. */
export type ShotLocale = 'es' | 'en';

export interface CaseShot {
  /** File stem: /cases/<slug>/<id>[.<locale>]-<width>.<ext>. */
  id: string;
  /** A phone screen (390 px wide viewport) or a crop of the desktop view (1440 px wide viewport). */
  device: 'phone' | 'desktop';
  /** The capture's intrinsic size at 1x (CSS px of the viewport region): the img's width and height. */
  width: number;
  height: number;
  /** Output widths in px, smallest first. */
  widths: readonly number[];
  /** Captured once per language (es, en), or once in Spanish (the product is Spanish-only). */
  localized: boolean;
  /**
   * A crop of another capture (Task 9, point 6): the raw file `from` (its id), the region kept as shares of its
   * width and height. A crop of a real screen, never a retouch: its ratio is `width` / `height`.
   */
  crop?: { from: string; x: number; y: number; w: number; h: number };
}

/** A phone screen, its top `height` px (the rest of a short screen is empty ground). */
const phone = (id: string, localized: boolean, height = 844): CaseShot => ({ id, device: 'phone', width: 390, height, widths: [360, 720], localized });

/**
 * A hero is two captures: `back`, the larger one behind, and `front`, laid over it (case.css composes them per
 * world). Every frame takes its capture's own ratio, so no frame ever shows its ground around a screen.
 */
export const CASE_SHOTS: Record<ProductSlug, { hero: { back: CaseShot; front: CaseShot }; body: readonly CaseShot[] }> = {
  questday: {
    hero: {
      // the day's board: its three quest cards, the column the desktop site lives in
      back: { id: 'board-desktop', device: 'desktop', width: 600, height: 712, widths: [600, 1200], localized: true },
      // the quest down to its Guess button
      front: phone('percent-phone', true, 680),
    },
    body: [phone('revela-phone', true), phone('emoji-phone', true)],
  },
  sakurai: {
    hero: {
      // The owner, 2026-12-09: "pon 2 imágenes del widget". The product's own widget, live on its landing, after a
      // real question each: its panel in the dark theme and in the light one (its header's own button), at 3x.
      // (Spanish only: the conversation is the product's own answer, and it answered in Spanish)
      back: { id: 'widget-dark', device: 'desktop', width: 380, height: 550, widths: [480, 960], localized: false },
      front: { id: 'widget-light', device: 'desktop', width: 380, height: 550, widths: [480, 960], localized: false },
    },
    // what its dashboard sets: the "look" card of the landing's tour (the agent's name, colour, avatar and position),
    // down to the end of its content (the card's own foot is empty)
    body: [{ id: 'look-card', device: 'desktop', width: 560, height: 392, widths: [800, 1600], localized: true }],
  },
  'rally-voley': {
    hero: {
      // the report's summary at desktop width, the column the app keeps on a big screen: down to the end of its
      // second card (Task 9, point 6: at 600 px tall its frame was stretched to the phone's height, an empty page)
      back: { id: 'report-desktop', device: 'desktop', width: 640, height: 788, widths: [640, 1280], localized: false },
      front: phone('court-phone', false),
    },
    body: [phone('rotations-phone', false), phone('points-phone', false)],
  },
};

/** The capture's language for a page language: Catalan pages show the Spanish UI. */
export const shotLocale = (shot: CaseShot, locale: string): ShotLocale | null =>
  shot.localized ? (locale === 'en' ? 'en' : 'es') : null;

/** The public path of one rendition. */
export function shotSrc(slug: ProductSlug, shot: CaseShot, locale: ShotLocale | null, width: number, ext: 'avif' | 'webp') {
  return `/cases/${slug}/${shot.id}${locale ? `.${locale}` : ''}-${width}.${ext}`;
}

/** A srcset over every width of one capture. */
export function shotSrcSet(slug: ProductSlug, shot: CaseShot, locale: ShotLocale | null, ext: 'avif' | 'webp') {
  return shot.widths.map((w) => `${shotSrc(slug, shot, locale, w, ext)} ${w}w`).join(', ');
}

/** Every file the captures publish (the test checks each is there). */
export function allShotFiles() {
  return PRODUCT_SLUGS.flatMap((slug) => {
    const { hero, body } = CASE_SHOTS[slug];
    return [hero.back, hero.front, ...body].flatMap((shot) =>
      (shot.localized ? (['es', 'en'] as const) : [null]).flatMap((loc) =>
        shot.widths.flatMap((w) => (['avif', 'webp'] as const).map((ext) => ({ slug, shot, file: shotSrc(slug, shot, loc, w, ext), width: w }))),
      ),
    );
  });
}
