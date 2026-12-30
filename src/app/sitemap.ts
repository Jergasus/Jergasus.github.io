import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/content/site';
import { HOME, routing } from '@/i18n/routing';

export const dynamic = 'force-static';

/** /sitemap.xml: the page in its three languages, each one with the other two beside it. */
export default function sitemap(): MetadataRoute.Sitemap {
  const languages = Object.fromEntries(routing.locales.map((l) => [l, SITE_URL + HOME[l]]));
  return routing.locales.map((l) => ({ url: SITE_URL + HOME[l], alternates: { languages } }));
}
