import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getProject, type ProjectSlug } from '@/content/projects';
import type { Locale } from '@/i18n/routing';
import { projectMessageKey } from '@/i18n/project-message-key';

type Decision = { title: string; body: string };

/** The domain a visitor will land on, without the www. */
const siteName = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** A case study as a plain document: the problem, the build, the decisions, the stack. */
export async function CasePage({ locale, slug }: { locale: Locale; slug: ProjectSlug }) {
  const project = getProject(slug);
  if (!project?.hasCaseStudy) throw new Error(`No case study for "${slug}"`);
  // next-intl's server APIs read the request locale; pages render apart from layouts.
  setRequestLocale(locale);
  const [t, tStudy, tWork] = await Promise.all([
    getTranslations({ locale, namespace: 'casePage' }),
    getTranslations({ locale, namespace: `caseStudies.${projectMessageKey[slug]}` }),
    getTranslations({ locale, namespace: 'work' }),
  ]);
  const decisions = tStudy.raw('decisions') as Decision[];
  const id = (part: string) => `${slug}-${part}`;

  return (
    // Clears the absolute language switcher; Task 12 gives the case pages their look.
    <main className="mx-auto max-w-[68ch] px-4 pt-24 pb-16">
      <h1>{project.name}</h1>
      <p>{tWork(`status.${project.status}`)}</p>
      <p>{tStudy('summary')}</p>
      {project.preview && (
        // 1600 x 1000 still with an explicit size: no shift while it loads.
        <picture>
          <source type="image/avif" srcSet={project.preview.avif} />
          <img
            src={project.preview.webp}
            alt={t('imageAlt', { project: project.name })}
            width={1600}
            height={1000}
            fetchPriority="high"
            decoding="async"
          />
        </picture>
      )}
      {project.liveUrl && (
        <p>
          <a href={project.liveUrl} target="_blank" rel="noopener noreferrer">
            {t('visit', { site: siteName(project.liveUrl) })}
            <span className="sr-only">, {t('newTab')}</span>
          </a>
        </p>
      )}

      <CaseSection id={id('problem')} heading={t('problem')}>
        <p>{tStudy('problem')}</p>
      </CaseSection>

      <CaseSection id={id('built')} heading={t('built')}>
        <p>{tStudy('built')}</p>
      </CaseSection>

      <CaseSection id={id('decisions')} heading={t('decisions')}>
        <ul>
          {decisions.map((decision) => (
            <li key={decision.title}>
              <h3>{decision.title}</h3>
              <p>{decision.body}</p>
            </li>
          ))}
        </ul>
      </CaseSection>

      <CaseSection id={id('stack')} heading={t('stack')}>
        <p>{tStudy('stackNote')}</p>
        <ul aria-labelledby={id('stack')}>
          {project.stack.map((tech) => (
            <li key={tech}>{tech}</li>
          ))}
        </ul>
      </CaseSection>
    </main>
  );
}

function CaseSection({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 id={id}>{heading}</h2>
      {children}
    </section>
  );
}
