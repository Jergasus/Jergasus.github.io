import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { fontVariables } from '@/design/fonts';
import { themeColor, themeColorDark } from '@/design/theme-color';
import { routing, type Locale } from '@/i18n/routing';
import { SITE_URL } from '@/content/site';
import { openGraph } from '@/i18n/open-graph';
import { LanguageSwitcher } from '@/features/home/LanguageSwitcher';
import { FirstPaint } from '@/design/FirstPaint';
import '../globals.css';

export const dynamicParams = false;

// The browser chrome (Android toolbar, Safari tab bar) takes the page colour.
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: themeColor },
    { media: '(prefers-color-scheme: dark)', color: themeColorDark },
  ],
};

export function generateStaticParams() {
  return [{ locale: 'ca' }, { locale: 'en' }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    metadataBase: new URL(SITE_URL),
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: `/${locale}/`,
      languages: {
        es: '/',
        ca: '/ca/',
        en: '/en/',
        'x-default': '/',
      },
    },
    openGraph: openGraph(locale, `/${locale}/`, 'website'),
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const tSwitcher = await getTranslations({ locale, namespace: 'switcher' });

  return (
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      <head>
        <FirstPaint />
      </head>
      <body>
        {children}
        {/* (after the page in the tab order, where it sits at the top right: a case page's way back, its first
            control, comes first: Task 6d, item 11) */}
        <header className="absolute top-0 right-0 z-20 p-4 pt-[max(1rem,env(safe-area-inset-top))] md:p-6">
          <LanguageSwitcher currentLocale={locale as Locale} label={tSwitcher('label')} />
        </header>
      </body>
    </html>
  );
}
