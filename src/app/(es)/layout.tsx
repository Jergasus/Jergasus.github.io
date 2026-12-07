import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { fontVariables } from '@/design/fonts';
import { themeColor, themeColorDark } from '@/design/theme-color';
import { SITE_URL } from '@/content/site';
import { openGraph } from '@/i18n/open-graph';
import { LanguageSwitcher } from '@/features/home/LanguageSwitcher';
import { FirstPaint } from '@/design/FirstPaint';
import '../globals.css';

// The browser chrome (Android toolbar, Safari tab bar) takes the page colour.
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: themeColor },
    { media: '(prefers-color-scheme: dark)', color: themeColorDark },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: 'es', namespace: 'meta' });
  return {
    metadataBase: new URL(SITE_URL),
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: '/',
      // Every page lists itself among its alternates (hreflang self-reference).
      languages: {
        es: '/',
        ca: '/ca/',
        en: '/en/',
        'x-default': '/',
      },
    },
    openGraph: openGraph('es', '/', 'website'),
  };
}

export default async function EsLayout({ children }: { children: ReactNode }) {
  setRequestLocale('es');
  const tSwitcher = await getTranslations({ locale: 'es', namespace: 'switcher' });
  return (
    <html lang="es" className={fontVariables} suppressHydrationWarning>
      <head>
        <FirstPaint />
      </head>
      <body>
        {children}
        {/* (after the page in the tab order, where it sits at the top right: a case page's way back, its first
            control, comes first: Task 6d, item 11) */}
        <header className="absolute top-0 right-0 z-20 p-4 pt-[max(1rem,env(safe-area-inset-top))] md:p-6">
          <LanguageSwitcher currentLocale="es" label={tSwitcher('label')} />
        </header>
      </body>
    </html>
  );
}
