import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { ArrowUpIcon, GithubLogoIcon, LinkedinLogoIcon } from '@phosphor-icons/react/ssr';
import { SITE_NAME } from '@/content/site';
import { contact } from '@/content/contact';
import type { Locale } from '@/i18n/routing';
import { status } from '@/lib/status';

/**
 * Under the koi pond (Task 5b, spec §8h/§8i): who I am, what I am building now, and the contact (the
 * contact block, `children`, holds the short form, email, WhatsApp and Instagram; LinkedIn and GitHub are
 * here). While the film plays it is the dive's underwater view (pond.ts makes it a dialog); its bio and close
 * show only then. On the calm page it is just the contact block.
 */
export async function PondPanel({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [t, tAbout, tFooter, tHub] = await Promise.all([
    getTranslations({ locale, namespace: 'film.pond' }),
    getTranslations({ locale, namespace: 'about' }),
    getTranslations({ locale, namespace: 'footer' }),
    getTranslations({ locale, namespace: 'film.hub' }),
  ]);
  const building = status.currentlyBuilding[locale].trim();
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  return (
    <div data-pond-panel className="pond-panel">
      <button type="button" data-pond-close className="pond-close" aria-label={t('close')} title={t('close')}>
        <ArrowUpIcon aria-hidden="true" size={22} weight="bold" />
      </button>
      <section aria-labelledby="pond-heading" className="pond-about">
        <h2 id="pond-heading" tabIndex={-1} className="pond-about__name">
          {SITE_NAME}
        </h2>
        <p className="pond-about__bio">{tAbout('bio')}</p>
        {building && (
          <p className="pond-about__building">
            <span>{tFooter('building')}</span>
            <strong>{building}</strong>
          </p>
        )}
        <nav aria-label={t('find')}>
          <ul className="pond-about__links">
            <li>
              <a href={contact.linkedin} aria-label={tHub('linkedin')} {...external}>
                <LinkedinLogoIcon aria-hidden="true" size={22} /> LinkedIn
              </a>
            </li>
            <li>
              <a href={contact.github} aria-label={tHub('github')} {...external}>
                <GithubLogoIcon aria-hidden="true" size={22} /> GitHub
              </a>
            </li>
          </ul>
        </nav>
      </section>
      {children}
    </div>
  );
}
