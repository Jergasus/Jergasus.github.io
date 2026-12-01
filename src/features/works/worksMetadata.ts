import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SITE_URL } from '@/content/site';
import { worksPath } from '@/i18n/localized-path';
import { openGraph } from '@/i18n/open-graph';
import type { Locale } from '@/i18n/routing';

/** Title, description, hreflang alternates (its slug is localized) and Open Graph for the work list. */
export async function worksMetadata(locale: Locale): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'works' });
  return {
    metadataBase: new URL(SITE_URL),
    title: t('metaTitle'),
    description: t('description'),
    alternates: {
      canonical: worksPath(locale),
      languages: { es: worksPath('es'), ca: worksPath('ca'), en: worksPath('en'), 'x-default': worksPath('es') },
    },
    openGraph: openGraph(locale, worksPath(locale), 'website'),
  };
}
