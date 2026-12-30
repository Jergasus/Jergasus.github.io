import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { Documento, metadataDe } from '@/features/caida/Documento';
import { routing } from '@/i18n/routing';

export { viewport } from '@/features/caida/Documento';
export const dynamicParams = false;
/** Spanish has the root of the site (app/(es)). */
export const generateStaticParams = () => [{ locale: 'ca' }, { locale: 'en' }];

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return hasLocale(routing.locales, locale) ? metadataDe(locale) : {};
}

export default async function LocaleLayout({ children, params }: Props & { children: ReactNode }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <Documento locale={locale}>{children}</Documento>;
}
