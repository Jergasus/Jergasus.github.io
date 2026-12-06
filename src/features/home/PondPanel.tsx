import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { ArrowUpIcon } from '@phosphor-icons/react/ssr';
import { SITE_NAME } from '@/content/site';
import type { Locale } from '@/i18n/routing';
import { Bio, Building, Channels } from './AboutParts';

/**
 * Under the koi pond (Task 5b, spec §8h/§8i): who I am, what I am building now, and the contact (the
 * contact block, `children`, holds the short form, email, WhatsApp and Instagram; LinkedIn and GitHub are
 * here). While the film plays it is the dive's underwater view (pond.ts makes it a dialog); its bio and close
 * show only then. On the calm page it is just the contact block.
 */
export async function PondPanel({ locale, children }: { locale: Locale; children: ReactNode }) {
  const t = await getTranslations({ locale, namespace: 'film.pond' });
  return (
    <div data-pond-panel className="pond-panel">
      <button type="button" data-pond-close className="pond-close" aria-label={t('close')} title={t('close')}>
        <ArrowUpIcon aria-hidden="true" size={22} weight="bold" />
      </button>
      <section id="estanque" aria-labelledby="pond-heading" className="pond-about">
        <h2 id="pond-heading" tabIndex={-1} className="pond-about__name">
          {SITE_NAME}
        </h2>
        <Bio locale={locale} className="pond-about__bio" />
        <div className="pond-about__building">
          <Building locale={locale} />
        </div>
        <nav aria-label={t('find')} className="pond-about__links">
          <Channels locale={locale} kinds={['linkedin', 'github']} />
        </nav>
      </section>
      {children}
    </div>
  );
}
