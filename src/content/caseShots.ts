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
}

/** A phone screen, its top `height` px (the rest of a short screen is empty ground). */
const phone = (id: string, localized: boolean, height = 844): CaseShot => ({ id, device: 'phone', width: 390, height, widths: [360, 720], localized });

export const CASE_SHOTS: Record<ProductSlug, { hero: { desktop: CaseShot; phone: CaseShot }; body: readonly CaseShot[] }> = {
  questday: {
    hero: {
      // the day's board: its three quest cards, the column the desktop site lives in
      desktop: { id: 'board-desktop', device: 'desktop', width: 600, height: 712, widths: [600, 1200], localized: true },
      // the quest down to its Guess button
      phone: phone('percent-phone', true, 680),
    },
    body: [phone('revela-phone', true), phone('emoji-phone', true)],
  },
  sakurai: {
    hero: {
      // the landing's own demo: the widget answering on a shop's site
      desktop: { id: 'demo-desktop', device: 'desktop', width: 947, height: 387, widths: [800, 1600], localized: true },
      // down to the end of "how it works" (Task 9): the dashboard deck's first card started under it and was cut by
      // the screen's foot, the widget's floating button over it. 620 px ends between the line (es 580, en 616) and
      // that card's top edge (es 624, en 660).
      phone: phone('widget-phone', true, 620),
    },
    body: [{ id: 'panel-desktop', device: 'desktop', width: 947, height: 480, widths: [800, 1600], localized: true }],
  },
  'rally-voley': {
    hero: {
      // the report's summary at desktop width: the column the app keeps on a big screen
      desktop: { id: 'report-desktop', device: 'desktop', width: 640, height: 600, widths: [640, 1280], localized: false },
      phone: phone('court-phone', false),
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
    return [hero.desktop, hero.phone, ...body].flatMap((shot) =>
      (shot.localized ? (['es', 'en'] as const) : [null]).flatMap((loc) =>
        shot.widths.flatMap((w) => (['avif', 'webp'] as const).map((ext) => ({ slug, shot, file: shotSrc(slug, shot, loc, w, ext), width: w }))),
      ),
    );
  });
}
