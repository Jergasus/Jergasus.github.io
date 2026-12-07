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
  className,
}: {
  slug: ProductSlug;
  shot: CaseShot;
  locale: string;
  alt: string;
  sizes: string;
  priority?: 'high' | 'auto' | false;
  className?: string;
}) {
  const lang = shotLocale(shot, locale);
  return (
    <div data-shot-device={shot.device} className={className}>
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
export const HERO_LEAD: Record<ProductSlug, 'desktop' | 'phone'> = {
  questday: 'desktop',
  sakurai: 'phone',
  'rally-voley': 'desktop',
};

/**
 * The hero captures' rendered widths, per world's composition (src/features/case/case.css). From 64rem the hero's
 * content is at most 90rem wide, so the largest rendered width is known.
 */
export const HERO_SIZES: Record<ProductSlug, { desktop: string; phone: string }> = {
  questday: { desktop: '(min-width: 64rem) 34rem, 76vw', phone: '(min-width: 64rem) 21rem, 46vw' },
  sakurai: { desktop: '(min-width: 64rem) 49rem, (min-width: 40rem) 84vw, 92vw', phone: '(min-width: 64rem) 18rem, (min-width: 40rem) 38vw, 76vw' },
  'rally-voley': { desktop: '(min-width: 64rem) 37rem, 70vw', phone: '(min-width: 64rem) 21rem, 62vw' },
};
