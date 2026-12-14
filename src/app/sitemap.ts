import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/site';
import { caseStudySlugs } from '@/content/projects';
import { localizedPath, worksPath } from '@/i18n/localized-path';

export const dynamic = 'force-static';

const LOCALES = ['es', 'ca', 'en'] as const;

/**
 * Generates /sitemap.xml: 3 home pages (es, ca, en), the work list in the 3
 * locales (its slug is localized) and every case page in the 3 locales, so
 * caseStudySlugs.length × 3 + 6 URLs.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const homeUrls: MetadataRoute.Sitemap = LOCALES.map((locale) => ({
    url: `${SITE_URL}${localizedPath('/', locale)}`,
    changeFrequency: 'monthly',
    priority: 1.0,
  }));

  const caseUrls: MetadataRoute.Sitemap = caseStudySlugs.flatMap((slug) =>
    LOCALES.map((locale) => ({
      url: `${SITE_URL}${localizedPath(`/work/${slug}/`, locale)}`,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
  );

  const worksUrls: MetadataRoute.Sitemap = LOCALES.map((locale) => ({
    url: `${SITE_URL}${worksPath(locale)}`,
    changeFrequency: 'monthly' as const,
    priority: 0.9,
  }));

  return [...homeUrls, ...worksUrls, ...caseUrls];
}
