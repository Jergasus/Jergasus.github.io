import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { preload } from 'react-dom';
import { about } from '@/content/about';
import { robotsFor } from '@/content/indexing';
import { SITE_URL } from '@/content/site';
import { ContactPress } from '@/features/contact/ContactPress';
import { openGraph } from '@/i18n/open-graph';
import { HOME, type Locale } from '@/i18n/routing';
import { caidaCss } from './css';
import { NEGRO } from './tema';

/** The browser's own bars take the black of the page. */
export const viewport: Viewport = { viewportFit: 'cover', themeColor: NEGRO };

export async function metadataDe(locale: Locale): Promise<Metadata> {
  const t = await getTranslations({ locale });
  return {
    metadataBase: new URL(SITE_URL),
    title: t('meta.title'),
    description: about[locale].description,
    // every page lists itself among its alternates (hreflang self-reference)
    alternates: { canonical: HOME[locale], languages: { ...HOME, 'x-default': HOME.es } },
    openGraph: { ...openGraph(locale, HOME[locale]), title: t('meta.title'), description: about[locale].description },
    twitter: { card: 'summary_large_image' },
    robots: robotsFor(),
  };
}

/**
 * Before the first paint (blocking, in <head>): `html.js`, the engine will move the page. Without JavaScript the class is
 * never set and the page shows plain, one part under the other (llana.css). If the engine does not arrive, or breaks
 * before it has begun (`html.anda`), the class comes off and it is that same plain page. `html.con` stays: the contact buttons work all the same.
 */
const PRIMERO = `(function(h){h.classList.add('js','con');addEventListener('error',function(e){var c=h.classList;if(/\\/motor\\//.test(e.target.src||e.filename||'')&&!c.contains('anda'))c.remove('js')},true)})(document.documentElement)`;

export function Documento({ locale, children }: { locale: Locale; children: ReactNode }) {
  preload('/caida/fuentes/italiana-latin-400-normal.woff2', { as: 'font', type: 'font/woff2', crossOrigin: '' });
  return (
    <html lang={locale} suppressHydrationWarning>
      {/* eslint-disable-next-line @next/next/no-head-element -- a root layout's own head: app/(es) and app/[locale] render this */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRIMERO }} />
        <ContactPress />
        <style dangerouslySetInnerHTML={{ __html: caidaCss() }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
