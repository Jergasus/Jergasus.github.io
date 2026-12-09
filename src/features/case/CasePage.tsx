import type { CSSProperties, ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { PRODUCT_SLUGS, type ProductSlug } from '@/content/caseShots';
import { caseStudySlugs, getProject, type ProjectSlug } from '@/content/projects';
import { SITE_URL } from '@/content/site';
import { caseBackdrop } from '@/content/showcase';
import { SHOTS, type ShotSlug } from '@/content/shots';
import { WhatsAppPill } from '@/features/home/WhatsAppPill';
import { lastWordLit } from '@/features/home/rich';
import { StructuredData } from '@/features/seo/StructuredData';
import { creativeWorkJsonLd } from '@/features/seo/jsonld';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { projectMessageKey } from '@/i18n/project-message-key';
import { FrameBack, FrameFoot } from './CaseFrame';
import { ProductCase } from './ProductCase';
import { serifFont } from './serif';
import './case.css';

type Decision = { title: string; body: string };

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** The domain a visitor will land on, without the www. */
const siteName = (url: string) => new URL(url).hostname.replace(/^www\./, '');

const isProduct = (slug: ProjectSlug): slug is ProductSlug => (PRODUCT_SLUGS as readonly string[]).includes(slug);


/**
 * A case study. Every case sits in the same ink frame (CaseFrame.tsx: the paper tag back home, the washi band with
 * the neighbours and the seal). Inside it, a business case is a calm editorial page on its client's colour block,
 * and a product case lives in its product's own world (ProductCase.tsx). HTML and CSS only: no canvas, no script.
 */
export async function CasePage({ locale, slug }: { locale: Locale; slug: ProjectSlug }) {
  const project = getProject(slug);
  if (!project?.hasCaseStudy) throw new Error(`No case study for "${slug}"`);
  // next-intl's server APIs read the request locale; pages render apart from layouts.
  setRequestLocale(locale);
  const [t, tStudy, tWork, tMeta, tShowcase, tWorks] = await Promise.all([
    getTranslations({ locale, namespace: 'casePage' }),
    getTranslations({ locale, namespace: `caseStudies.${projectMessageKey[slug]}` }),
    getTranslations({ locale, namespace: 'work' }),
    getTranslations({ locale, namespace: 'meta' }),
    getTranslations({ locale, namespace: `showcase.${projectMessageKey[slug]}` }),
    getTranslations({ locale, namespace: 'works' }),
  ]);
  const decisions = tStudy.raw('decisions') as Decision[];
  const home = localizedPath('/', locale);
  const product = isProduct(slug);
  // the pill is ringed in the page's ground: a product world's (globals.css --world-*), or a client's colour block
  const ring = product ? `var(--world-${slug})` : `var(--bd-${caseBackdrop(slug)})`;

  // the way back lands on the plaza, where the visitor came in from (the owner, 2026-12-09), not at the film's start
  const frameBack = <FrameBack href={`${home}#plaza`} label={t('backPlaza')} />;
  const frameFoot = (
    <FrameFoot
      slug={slug}
      locale={locale}
      order={caseStudySlugs}
      labels={{ previous: t('previous'), next: t('next'), indexKicker: t('indexKicker'), work: tWorks('title'), projectNav: t('projectNav') }}
    />
  );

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
      {product ? (
        <main data-case data-world={slug} className={`case-page case-world ${slug === 'sakurai' ? serifFont.variable : ''}`}>
          {frameBack}
          <ProductCase
            slug={slug}
            project={project}
            locale={locale}
            copy={{
              kind: t('kindProduct'),
              status: tWork(`status.${project.status}`),
              summary: tStudy('summary'),
              problem: tStudy('problem'),
              built: tStudy('built'),
              decisions,
              stackNote: tStudy('stackNote'),
              caption: tStudy.has('caption') ? tStudy('caption') : null,
              shotAlt: tStudy.raw('shots') as Record<string, string>,
              headings: { problem: t('problem'), built: t('built'), decisions: t('decisions'), stack: t('stack') },
              visit: project.liveUrl ? t('visit', { site: siteName(project.liveUrl) }) : null,
              newTab: t('newTab'),
            }}
          />
          {frameFoot}
        </main>
      ) : (
        <BusinessCase
          slug={slug}
          frameBack={frameBack}
          frameFoot={frameFoot}
          copy={{
            kicker: tShowcase('kicker'),
            summary: tStudy('summary'),
            problem: tStudy('problem'),
            built: tStudy('built'),
            decisions,
            stackNote: tStudy('stackNote'),
            imageAlt: t('imageAlt', { project: project.name }),
            phoneAlt: t('imageAltPhone', { project: project.name }),
            headings: { problem: t('problem'), built: t('built'), decisions: t('decisions'), stack: t('stack') },
            visit: project.liveUrl ? t('visit', { site: siteName(project.liveUrl) }) : null,
            newTab: t('newTab'),
            status: tWork(`status.${project.status}`),
          }}
        />
      )}

      {/* The pill is ringed in the page's own colour: over the pictures it reads as a layer, not a collision. */}
      <div
        data-dock
        data-ring
        style={{ '--ring': ring } as CSSProperties}
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end px-3 pb-[var(--dock-pad)] md:px-6"
      >
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
    </>
  );
}

type BusinessCopy = {
  kicker: string;
  summary: string;
  problem: string;
  built: string;
  decisions: Decision[];
  stackNote: string;
  imageAlt: string;
  phoneAlt: string;
  headings: { problem: string; built: string; decisions: string; stack: string };
  visit: string | null;
  newTab: string;
  status: string;
};

/**
 * A client's case as a calm editorial page on its colour block (the one the client's section has on the home):
 * kicker, statement, live link, the site itself (its real first screen on a desktop, and on a phone standing in front
 * of it: the owner, 2026-12-09, did not want the 3D stall here), then the problem, what was built, the numbered
 * decisions and the stack.
 */
function BusinessCase({ slug, frameBack, frameFoot, copy }: { slug: ProjectSlug; frameBack: ReactNode; frameFoot: ReactNode; copy: BusinessCopy }) {
  const project = getProject(slug)!;
  const id = (part: string) => `${slug}-${part}`;
  // the same first screen on a phone: the film's own capture of the site (scripts/capture-shots.ts)
  const phone = slug in SHOTS ? SHOTS[slug as ShotSlug]['390'] : null;
  return (
    <main data-case data-backdrop={caseBackdrop(slug)} className="case-page">
      {frameBack}
      <header className="case-head">
        <p className="kicker" style={rise(0)}>
          {copy.kicker}
        </p>
        <h1 className="statement" style={rise(1)}>
          {lastWordLit(project.name)}
        </h1>
        <p className="lede" style={rise(2)}>
          {copy.summary}
        </p>
        <div className="case-head__actions" style={rise(3)}>
          {project.liveUrl && copy.visit && (
            <a className="btn btn-solid" href={project.liveUrl} target="_blank" rel="noopener noreferrer">
              {copy.visit}
              <ArrowUpRightIcon aria-hidden="true" size={18} weight="bold" />
              <span className="sr-only">, {copy.newTab}</span>
            </a>
          )}
          <span className="case-status">{copy.status}</span>
        </div>
      </header>

      {project.preview && (
        <div className="case-pair" style={rise(4)}>
          <figure className="case-hero case-pair__desk">
            <picture>
              <source type="image/avif" srcSet={project.preview.avif} />
              <img src={project.preview.webp} alt={copy.imageAlt} width={1600} height={1000} fetchPriority="high" decoding="async" />
            </picture>
          </figure>
          {phone && (
            <figure className="case-pair__phone">
              <picture>
                <img src={phone.image} alt={copy.phoneAlt} width={phone.width} height={phone.height} decoding="async" />
              </picture>
            </figure>
          )}
        </div>
      )}

      <CaseSection n={1} id={id('problem')} heading={copy.headings.problem}>
        <p className="case-prose">{copy.problem}</p>
      </CaseSection>

      <CaseSection n={2} id={id('built')} heading={copy.headings.built}>
        <p className="case-prose">{copy.built}</p>
      </CaseSection>

      <CaseSection n={3} id={id('decisions')} heading={copy.headings.decisions}>
        <ol className="case-decisions">
          {copy.decisions.map((decision) => (
            <li key={decision.title}>
              <h3>{decision.title}</h3>
              <p>{decision.body}</p>
            </li>
          ))}
        </ol>
      </CaseSection>

      <CaseSection n={4} id={id('stack')} heading={copy.headings.stack}>
        <p className="case-prose">{copy.stackNote}</p>
        <ul className="case-stack" aria-labelledby={id('stack')}>
          {project.stack.map((tech) => (
            <li key={tech}>{tech}</li>
          ))}
        </ul>
      </CaseSection>

      {frameFoot}
    </main>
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
