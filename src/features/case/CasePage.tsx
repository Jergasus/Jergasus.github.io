import type { CSSProperties, ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowLeftIcon, ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { caseStudySlugs, getProject, type ProjectSlug } from '@/content/projects';
import { SITE_URL } from '@/content/site';
import { CASES, caseBackdrop } from '@/content/showcase';
import { WhatsAppPill } from '@/features/home/WhatsAppPill';
import { lastWordLit } from '@/features/home/rich';
import { StructuredData } from '@/features/seo/StructuredData';
import { creativeWorkJsonLd } from '@/features/seo/jsonld';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { projectMessageKey } from '@/i18n/project-message-key';

type Decision = { title: string; body: string };

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** The domain a visitor will land on, without the www. */
const siteName = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/**
 * A case study as a calm editorial page on the project's own colour block:
 * kicker, statement, live link, the picture, then the problem, what was built,
 * the numbered decisions and the stack, and a way on to the neighbouring
 * projects. HTML and CSS only: no canvas, no script.
 */
export async function CasePage({ locale, slug }: { locale: Locale; slug: ProjectSlug }) {
  const project = getProject(slug);
  if (!project?.hasCaseStudy) throw new Error(`No case study for "${slug}"`);
  // next-intl's server APIs read the request locale; pages render apart from layouts.
  setRequestLocale(locale);
  const [t, tStudy, tWork, tMeta, tStill, tShowcase] = await Promise.all([
    getTranslations({ locale, namespace: 'casePage' }),
    getTranslations({ locale, namespace: `caseStudies.${projectMessageKey[slug]}` }),
    getTranslations({ locale, namespace: 'work' }),
    getTranslations({ locale, namespace: 'meta' }),
    getTranslations({ locale, namespace: 'home.stillAlt' }),
    getTranslations({ locale, namespace: `showcase.${projectMessageKey[slug]}` }),
  ]);
  const decisions = tStudy.raw('decisions') as Decision[];
  const id = (part: string) => `${slug}-${part}`;
  const home = localizedPath('/', locale);

  // A business case shows the shop dressed as the client; a product shows its own screen.
  const business = project.kind === 'business';
  const imageAlt = t('imageAlt', { project: project.name });
  const kicker = business ? tShowcase('kicker') : t('kindProduct');

  const at = caseStudySlugs.indexOf(slug);
  const neighbours = [
    { slug: caseStudySlugs[(at + caseStudySlugs.length - 1) % caseStudySlugs.length], label: t('previous') },
    { slug: caseStudySlugs[(at + 1) % caseStudySlugs.length], label: t('next') },
  ].filter((n) => n.slug !== slug);

  return (
    <>
      <StructuredData
        data={creativeWorkJsonLd({
          name: project.name,
          description: tStudy('summary'),
          pageUrl: `${SITE_URL}${localizedPath(`/work/${slug}/`, locale)}`,
          liveUrl: project.liveUrl,
          jobTitle: tMeta('jobTitle'),
        })}
      />
      <main data-backdrop={caseBackdrop(slug)} className="case-page">
        <header className="case-head">
          <a className="case-back link-quiet" href={home}>
            <ArrowLeftIcon aria-hidden="true" size={18} weight="bold" />
            {t('backHome')}
          </a>
          <p className="kicker" style={rise(0)}>
            {kicker}
          </p>
          <h1 className="statement" style={rise(1)}>
            {lastWordLit(project.name)}
          </h1>
          <p className="lede" style={rise(2)}>
            {tStudy('summary')}
          </p>
          <div className="case-head__actions" style={rise(3)}>
            {project.liveUrl && (
              <a className="btn btn-solid" href={project.liveUrl} target="_blank" rel="noopener noreferrer">
                {t('visit', { site: siteName(project.liveUrl) })}
                <ArrowUpRightIcon aria-hidden="true" size={18} weight="bold" />
                <span className="sr-only">, {t('newTab')}</span>
              </a>
            )}
            <span className="case-status">{tWork(`status.${project.status}`)}</span>
          </div>
        </header>

        {business ? (
          <figure className="case-hero case-hero--still" style={rise(4)}>
            <picture>
              <source type="image/avif" srcSet={`/stage/stills/${slug}-600.avif 600w, /stage/stills/${slug}.avif 1200w`} sizes="(min-width: 72rem) 72rem, 100vw" />
              <source type="image/webp" srcSet={`/stage/stills/${slug}-600.webp 600w, /stage/stills/${slug}.webp 1200w`} sizes="(min-width: 72rem) 72rem, 100vw" />
              <img
                src={`/stage/stills/${slug}.webp`}
                alt={tStill(slug as 'le-tigre-cakes')}
                width={1200}
                height={750}
                fetchPriority="high"
                decoding="async"
              />
            </picture>
          </figure>
        ) : (
          project.preview && (
            <figure className="case-hero" style={rise(4)}>
              {/* 1600 x 1000 still with an explicit size: no shift while it loads. */}
              <picture>
                <source type="image/avif" srcSet={project.preview.avif} />
                <img src={project.preview.webp} alt={imageAlt} width={1600} height={1000} fetchPriority="high" decoding="async" />
              </picture>
            </figure>
          )
        )}

        <CaseSection n={1} id={id('problem')} heading={t('problem')}>
          <p className="case-prose">{tStudy('problem')}</p>
        </CaseSection>

        <CaseSection n={2} id={id('built')} heading={t('built')}>
          <p className="case-prose">{tStudy('built')}</p>
          {business && project.preview && (
            <figure className="case-hero case-hero--site">
              <picture>
                <source type="image/avif" srcSet={project.preview.avif} />
                <img src={project.preview.webp} alt={imageAlt} width={1600} height={1000} loading="lazy" decoding="async" />
              </picture>
            </figure>
          )}
        </CaseSection>

        <CaseSection n={3} id={id('decisions')} heading={t('decisions')}>
          <ol className="case-decisions">
            {decisions.map((decision) => (
              <li key={decision.title}>
                <h3>{decision.title}</h3>
                <p>{decision.body}</p>
              </li>
            ))}
          </ol>
        </CaseSection>

        <CaseSection n={4} id={id('stack')} heading={t('stack')}>
          <p className="case-prose">{tStudy('stackNote')}</p>
          <ul className="case-stack" aria-labelledby={id('stack')}>
            {project.stack.map((tech) => (
              <li key={tech}>{tech}</li>
            ))}
          </ul>
        </CaseSection>

        <nav className="case-more" aria-label={t('projectNav')}>
          {neighbours.map(({ slug: other, label }) => {
            const next = getProject(other);
            if (!next) return null;
            return (
              <a key={other} href={localizedPath(`/work/${other}/`, locale)} className="case-more__link">
                <span className="kicker">{label}</span>
                <span className="case-more__name">{next.name}</span>
              </a>
            );
          })}
          {/* The way home is named once, at the top; this card leads to the projects on the home. */}
          <a href={`${home}#${CASES[0]}`} className="case-more__link">
            <span className="kicker">{t('homeKicker')}</span>
            <span className="case-more__name">{t('allWork')}</span>
          </a>
        </nav>
      </main>

      {/* The pill is ringed in the page's own colour: over the pictures it reads as a layer, not a collision. */}
      <div
        data-dock
        data-ring
        style={{ '--ring': `var(--bd-${caseBackdrop(slug)})` } as CSSProperties}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end px-3 pb-[var(--dock-pad)] md:px-6"
      >
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
    </>
  );
}

function CaseSection({ n, id, heading, children }: { n: number; id: string; heading: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="case-section">
      <div className="case-section__label">
        <span className="kicker" aria-hidden="true">
          {String(n).padStart(2, '0')}
        </span>
        <h2 id={id}>{heading}</h2>
      </div>
      <div className="case-section__body">{children}</div>
    </section>
  );
}
