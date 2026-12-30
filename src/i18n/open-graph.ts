import type { Metadata } from 'next';
import { SITE_NAME } from '@/content/site';
import { routing, type Locale } from './routing';

// Open Graph names locales as language_TERRITORY. The English copy is British ("Computer Engineering", "website"), so en_GB.
const OG_LOCALE: Record<Locale, string> = { es: 'es_ES', ca: 'ca_ES', en: 'en_GB' };

/** What a shared link shows, in each language: the tree with his name (scripts/generate-og.ts). */
export function openGraph(locale: Locale, url: string): NonNullable<Metadata['openGraph']> {
  return {
    type: 'website',
    url,
    siteName: SITE_NAME,
    locale: OG_LOCALE[locale],
    alternateLocale: routing.locales.filter((other) => other !== locale).map((other) => OG_LOCALE[other]),
    images: [{ url: `/og/${locale}.jpg`, width: 1200, height: 630, alt: SITE_NAME }],
  };
}
