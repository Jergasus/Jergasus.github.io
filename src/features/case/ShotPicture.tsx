import { CASE_SHOTS, shotLocale, shotSrc, shotSrcSet, type CaseShot, type ProductSlug } from '@/content/caseShots';

/**
 * One real capture of a product (src/content/caseShots.ts), in AVIF with a WebP fallback, its intrinsic size set (no
 * shift while it loads). The hero's are fetched at once (`priority`, the first one high); the body's wait for the
 * scroll.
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

/** The hero's first capture (the LCP candidate on a phone) and its srcset, for a preload hint. */
export function heroPreload(slug: ProductSlug, locale: string) {
  const shot = CASE_SHOTS[slug].hero[HERO_LEAD[slug]];
  return { srcSet: shotSrcSet(slug, shot, shotLocale(shot, locale), 'avif'), sizes: HERO_SIZES[slug][HERO_LEAD[slug]] };
}

/** Which of a hero's two captures leads (largest on a phone, so fetched first). */
export const HERO_LEAD: Record<ProductSlug, 'desktop' | 'phone'> = {
  questday: 'desktop',
  sakurai: 'phone',
  'rally-voley': 'phone',
};

/** The hero captures' rendered widths, per world's composition (src/features/case/case.css). */
export const HERO_SIZES: Record<ProductSlug, { desktop: string; phone: string }> = {
  questday: { desktop: '(min-width: 64rem) 31rem, 76vw', phone: '(min-width: 64rem) 19rem, 46vw' },
  sakurai: { desktop: '(min-width: 64rem) 42rem, (min-width: 40rem) 84vw, 92vw', phone: '(min-width: 64rem) 15rem, (min-width: 40rem) 38vw, 76vw' },
  'rally-voley': { desktop: '(min-width: 64rem) 32rem, 70vw', phone: '(min-width: 64rem) 16rem, 62vw' },
};
