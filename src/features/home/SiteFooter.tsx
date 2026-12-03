import { getTranslations } from 'next-intl/server';
import { SITE_NAME } from '@/content/site';
import type { Locale } from '@/i18n/routing';
import { worksPath } from '@/i18n/localized-path';
import { Bio, Building, Channels } from './AboutParts';
import { LanguageSwitcher } from './LanguageSwitcher';

/** Who runs the studio, every way to reach him, and what he is building now. */
export async function SiteFooter({ locale }: { locale: Locale }) {
  const [t, tAbout, tSwitcher] = await Promise.all([
    getTranslations({ locale, namespace: 'footer' }),
    getTranslations({ locale, namespace: 'about' }),
    getTranslations({ locale, namespace: 'switcher' }),
  ]);

  return (
    <footer data-site-footer className="relative bg-[#0e0a15] px-[var(--gutter)] pt-16 pb-[calc(var(--dock-h)+3rem)] text-paper">
      <div className="mx-auto grid max-w-[72rem] gap-12 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:gap-16">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <picture className="shrink-0">
            <source type="image/avif" srcSet="/about/jesus-garcia.avif" />
            <img
              src="/about/jesus-garcia.webp"
              alt={tAbout('photoAlt')}
              width={800}
              height={1000}
              loading="lazy"
              decoding="async"
              className="w-24 rounded-[14px]"
            />
          </picture>
          <div>
            <p className="font-display text-[1.75rem] leading-none font-extrabold tracking-[-0.03em]">{SITE_NAME}</p>
            <Bio locale={locale} className="mt-3 max-w-[58ch] text-paper-soft" />
          </div>
        </div>

        <div className="grid gap-8">
          <nav aria-label={t('channels')}>
            <Channels locale={locale} kinds={['email', 'whatsapp', 'instagram', 'github', 'linkedin']} />
          </nav>
          <Building locale={locale} />
        </div>
      </div>
      <p className="mx-auto mt-12 flex max-w-[72rem] flex-wrap gap-x-6 gap-y-2">
        <a className="link-quiet text-paper-soft underline" href={worksPath(locale)}>
          {t('work')}
        </a>
        <a className="link-quiet text-paper-soft underline" href="#inicio">
          {t('back')}
        </a>
      </p>
      <nav aria-label={tSwitcher('label')} className="mx-auto mt-6 max-w-[72rem]">
        <LanguageSwitcher currentLocale={locale} embedded />
      </nav>
    </footer>
  );
}
