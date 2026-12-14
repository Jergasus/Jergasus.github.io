import { getTranslations } from 'next-intl/server';
import { SITE_NAME } from '@/content/site';
import type { Locale } from '@/i18n/routing';
import { worksPath } from '@/i18n/localized-path';
import { LanguageSwitcher } from './LanguageSwitcher';

/**
 * The page's end: his portrait and name, the work list, the way back to the start and the languages. The bio,
 * the channels and what he is building now are the pond's (PondPanel.tsx), just above: never twice on the page.
 */
export async function SiteFooter({ locale }: { locale: Locale }) {
  const [t, tAbout, tWorks] = await Promise.all([
    getTranslations({ locale, namespace: 'footer' }),
    getTranslations({ locale, namespace: 'about' }),
    getTranslations({ locale, namespace: 'works' }),
  ]);

  return (
    <footer data-site-footer className="relative bg-[#0e0a15] px-[var(--gutter)] pt-16 pb-[calc(var(--dock-h)+3rem)] text-paper">
      {/* A signature: who he is, every way to reach him and what he is building are the pond's, just above. */}
      <div className="mx-auto flex max-w-[72rem] items-center gap-4">
        <picture className="shrink-0">
          <source type="image/avif" srcSet="/about/jesus-garcia.avif" />
          <img
            src="/about/jesus-garcia.webp"
            alt={tAbout('photoAlt')}
            width={800}
            height={1000}
            loading="lazy"
            decoding="async"
            className="w-14 rounded-[10px]"
          />
        </picture>
        <p className="font-display text-[1.375rem] leading-none font-extrabold tracking-[-0.03em]">{SITE_NAME}</p>
      </div>
      <p className="mx-auto mt-8 flex max-w-[72rem] flex-wrap gap-x-6 gap-y-2">
        <a className="link-quiet text-paper-soft underline" href={worksPath(locale)}>
          {tWorks('title')}
        </a>
        <a className="link-quiet text-paper-soft underline" href="#inicio">
          {t('back')}
        </a>
      </p>
      <nav aria-label={t('switcher')} className="mx-auto mt-6 max-w-[72rem]">
        <LanguageSwitcher currentLocale={locale} embedded />
      </nav>
    </footer>
  );
}
