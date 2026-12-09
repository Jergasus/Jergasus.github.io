import { preload } from 'react-dom';
import { CASE_SHOTS, shotLocale, shotSrc, shotSrcSet, type CaseShot, type ProductSlug } from '@/content/caseShots';

/**
 * One real capture of a product (src/content/caseShots.ts), in AVIF with a WebP fallback, its intrinsic size set (no
 * shift while it loads). The hero's are fetched at once at high priority (the lead one is also preloaded:
 * preloadHeroLead); the body's wait for the scroll.
 */
export function ShotPicture({
  slug,
  shot,
  locale,
  alt,
  sizes,
  priority = false,
  role,
  className,
}: {
  slug: ProductSlug;
  shot: CaseShot;
  locale: string;
  alt: string;
  sizes: string;
  priority?: 'high' | 'auto' | false;
  /** In a hero: the capture behind, or the one laid over it. */
  role?: 'back' | 'front';
  className?: string;
}) {
  const lang = shotLocale(shot, locale);
  return (
    <div data-shot-device={shot.device} data-shot-role={role} className={className}>
      <picture>
        <source type="image/avif" srcSet={shotSrcSet(slug, shot, lang, 'avif')} sizes={sizes} />
        <source type="image/webp" srcSet={shotSrcSet(slug, shot, lang, 'webp')} sizes={sizes} />
        <img
          src={shotSrc(slug, shot, lang, shot.widths[0], 'webp')}
          alt={alt}
          width={shot.width}
          height={shot.height}
          // the box keeps the capture's shape before a lazy one arrives, whatever the grid does to its width
          style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
          decoding="async"
          {...(priority ? { fetchPriority: priority } : { loading: 'lazy' as const })}
        />
      </picture>
    </div>
  );
}

/**
 * Preloads the hero's lead capture in AVIF at the right width (a <link rel="preload"> in the head, from a server
 * component). The lead capture is the hero's largest paint on a phone, with motion or without, so it is the page's
 * LCP there: fetched first, it is never a late one.
 */
export function preloadHeroLead(slug: ProductSlug, locale: string) {
  const shot = CASE_SHOTS[slug].hero[HERO_LEAD[slug]];
  const lang = shotLocale(shot, locale);
  preload(shotSrc(slug, shot, lang, shot.widths[0], 'avif'), {
    as: 'image',
    type: 'image/avif',
    imageSrcSet: shotSrcSet(slug, shot, lang, 'avif'),
    imageSizes: HERO_SIZES[slug][HERO_LEAD[slug]],
    fetchPriority: 'high',
  });
}

/** Which of a hero's two captures leads: the one with the most of it in a phone's first screen (measured). */
export const HERO_LEAD: Record<ProductSlug, 'back' | 'front'> = {
  questday: 'back',
  // (Task 9, point 6: the widget answering, the hero's subject, full width on a phone)
  sakurai: 'front',
  'rally-voley': 'back',
};

/**
 * The hero captures' rendered widths, per world's composition (src/features/case/case.css). From 64rem the hero's
 * content is at most 90rem wide, so the largest rendered width is known.
 */
export const HERO_SIZES: Record<ProductSlug, { back: string; front: string }> = {
  questday: { back: '(min-width: 64rem) 34rem, 76vw', front: '(min-width: 64rem) 21rem, 46vw' },
  sakurai: { back: '(min-width: 64rem) 35rem, (min-width: 40rem) 60vw, 84vw', front: '(min-width: 64rem) 35rem, (min-width: 40rem) 46vw, 92vw' },
  'rally-voley': { back: '(min-width: 64rem) 37rem, 70vw', front: '(min-width: 64rem) 21rem, 62vw' },
};
