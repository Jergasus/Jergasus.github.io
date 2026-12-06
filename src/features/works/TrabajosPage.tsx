import type { CSSProperties } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowLeftIcon, ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { projects } from '@/content/projects';
import { WhatsAppPill } from '@/features/home/WhatsAppPill';
import { localizedPath } from '@/i18n/localized-path';
import { projectMessageKey } from '@/i18n/project-message-key';
import type { Locale } from '@/i18n/routing';

/**
 * Every project in one light HTML grid (spec §8c/§8f "Trabajos"): for search,
 * for visitors without JavaScript and for the keyboard, the plain list of what
 * the plaza shows. Each card: the real preview, the name, the one-liner, what
 * kind of work it is and its state, the live site (when there is one) and the
 * case page (when there is one). Facts from projects.ts and the messages
 * only. No canvas, no script.
 */
export async function TrabajosPage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const [t, tProjects, tStatus] = await Promise.all([
    getTranslations({ locale, namespace: 'works' }),
    getTranslations({ locale, namespace: 'projects' }),
    getTranslations({ locale, namespace: 'work.status' }),
  ]);
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

  return (
    <>
      <main data-backdrop="navy" className="case-page works-page" data-works>
        <header className="case-head">
          <a className="case-back link-quiet" href={localizedPath('/', locale)}>
            <ArrowLeftIcon aria-hidden="true" size={18} weight="bold" />
            {t('back')}
          </a>
          <h1 className="statement" style={{ '--i': 0 } as CSSProperties}>
            {t('title')}
          </h1>
          <p className="lede" style={{ '--i': 1 } as CSSProperties}>
            {t('lede')}
          </p>
        </header>
        <ul className="works-grid" role="list">
          {projects.map((project, i) => {
            const key = projectMessageKey[project.slug];
            return (
              <li key={project.slug} data-work={project.slug} className="works-card">
                {project.preview && (
                  <picture className="works-card__shot">
                    <source type="image/avif" srcSet={project.preview.avif} />
                    <img
                      src={project.preview.webp}
                      alt={t('imageAlt', { project: project.name })}
                      width={1600}
                      height={1000}
                      // The first card's shot is in the first screen (the page's largest paint): fetched at once.
                      loading={i === 0 ? 'eager' : 'lazy'}
                      fetchPriority={i === 0 ? 'high' : 'auto'}
                      decoding="async"
                    />
                  </picture>
                )}
                <p className="case-status">
                  {project.kind === 'business' ? t('business') : t('product')} · {tStatus(project.status)}
                </p>
                <h2 className="works-card__name">{project.name}</h2>
                <p className="works-card__line">{tProjects(`${key}.oneLiner`)}</p>
                <p className="works-card__links">
                  {project.liveUrl && (
                    <a className="link-quiet" href={project.liveUrl} {...external}>
                      {t('visit')}
                      <span className="sr-only">
                        {' '}
                        {project.name} ({t('newTab')})
                      </span>
                      <ArrowUpRightIcon aria-hidden="true" size={16} weight="bold" />
                    </a>
                  )}
                  {project.hasCaseStudy && (
                    <a className="link-quiet" href={localizedPath(`/work/${project.slug}/`, locale)}>
                      {t('readCase')}
                      <span className="sr-only"> {project.name}</span>
                    </a>
                  )}
                </p>
              </li>
            );
          })}
        </ul>
      </main>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end gap-2 px-3 pb-[var(--dock-pad)] md:px-6">
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
    </>
  );
}
