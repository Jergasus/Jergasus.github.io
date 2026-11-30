import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SITE_NAME } from '@/content/site';
import type { Locale } from '@/i18n/routing';

/** Temporary home: the name and the lede. Later tasks build the real page. */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'hero' });
  return (
    <main>
      <h1>{SITE_NAME}</h1>
      <p>{t('lede')}</p>
    </main>
  );
}
