import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { getProject } from '@/content/projects';
import type { Backdrop, CaseSlug } from '@/content/showcase';
import { InspectButton } from '@/features/stage/InspectButton';
import { localizedPath } from '@/i18n/localized-path';
import { projectMessageKey } from '@/i18n/project-message-key';
import type { Locale } from '@/i18n/routing';
import { lastWordLit } from './rich';
import { StageStill } from './StageStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/**
 * A client's beat: the shop dressed as their business, their site in the
 * window, and a card with the facts. "Ver de cerca" opens the same inspect as
 * a click on the window; `data-card` and `data-ui` keep clicks on the card
 * from ever reaching the stage.
 */
export async function CaseSection({ locale, slug, backdrop }: { locale: Locale; slug: CaseSlug; backdrop: Backdrop }) {
  const project = getProject(slug);
  if (!project) throw new Error(`No project "${slug}"`);
  const key = projectMessageKey[slug];
  const [t, tProject, tHome, tCase] = await Promise.all([
    getTranslations({ locale, namespace: `showcase.${key}` }),
    getTranslations({ locale, namespace: `projects.${key}` }),
    getTranslations({ locale, namespace: 'home' }),
    getTranslations({ locale, namespace: 'casePage' }),
  ]);
  const heading = `${slug}-heading`;

  return (
    <section
      id={slug}
      data-stage-stop={slug}
      data-backdrop={backdrop}
      aria-labelledby={heading}
      className="stop stop--case"
    >
      <div className="case__frame">
        <StageStill id={slug} locale={locale} />
        <div data-ui className="case__ui">
          <div data-card className="case-card">
            <p className="kicker" data-rise style={rise(0)}>
              {t('kicker')}
            </p>
            <h2 id={heading} tabIndex={-1} className="statement" data-rise style={rise(1)}>
              {lastWordLit(project.name)}
            </h2>
            <p className="case-card__line" data-rise style={rise(2)}>
              {tProject('oneLiner')}
            </p>
            {project.stack.length > 0 && (
              <ul className="case-card__stack" aria-label={tCase('stack')} data-rise style={rise(3)}>
                {project.stack.map((tech) => (
                  <li key={tech}>{tech}</li>
                ))}
              </ul>
            )}
            <div className="case-card__actions" data-rise style={rise(4)}>
              {project.liveUrl && (
                <a className="btn btn-solid" href={project.liveUrl} target="_blank" rel="noopener noreferrer">
                  {tHome('visitSite')}
                  <ArrowUpRightIcon aria-hidden="true" size={18} weight="bold" />
                  <span className="sr-only">, {tCase('newTab')}</span>
                </a>
              )}
              <InspectButton id={slug} label={tHome('inspect.open')} name={project.name} />
              {project.hasCaseStudy && (
                <a className="link-quiet" href={localizedPath(`/work/${slug}/`, locale)}>
                  {tHome('readCase')}
                  <span className="sr-only"> {project.name}</span>
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
