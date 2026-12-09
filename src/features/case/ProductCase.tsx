import type { CSSProperties, ReactNode } from 'react';
import { ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { CASE_SHOTS, type ProductSlug } from '@/content/caseShots';
import type { Project } from '@/content/projects';
import { HERO_SIZES, preloadHeroLead, ShotPicture } from './ShotPicture';

type Decision = { title: string; body: string };

export interface ProductCopy {
  kind: string;
  status: string;
  summary: string;
  problem: string;
  built: string;
  decisions: Decision[];
  stackNote: string;
  caption: string | null;
  shotAlt: Record<string, string>;
  headings: { problem: string; built: string; decisions: string; stack: string };
  visit: string | null;
  newTab: string;
}

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/**
 * A product's case page in the product's own world (Task 7): its ground, its type feel and its shapes (case.css,
 * `[data-world]`), a hero composed from two real captures (one behind, one laid over it), then the same four parts as every
 * case (the problem, what was built with more real screens beside it, the decisions, the stack). The copy is the
 * case study's own; nothing is added to it.
 */
export function ProductCase({ slug, project, locale, copy }: { slug: ProductSlug; project: Project; locale: string; copy: ProductCopy }) {
  const shots = CASE_SHOTS[slug];
  const id = (part: string) => `${slug}-${part}`;
  preloadHeroLead(slug, locale);

  return (
    <>
      <header data-world-hero className="cw-hero">
        <div className="cw-hero__text">
          <p className="cw-tags" style={rise(0)}>
            <span className="cw-tag">{copy.kind}</span>
            <span className="cw-tag cw-tag--status">{copy.status}</span>
          </p>
          <h1 className="cw-title">{project.name}</h1>
          <p className="cw-lede" style={rise(1)}>
            {copy.summary}
          </p>
          {project.liveUrl && copy.visit && (
            <p className="cw-actions" style={rise(2)}>
              <a className="cw-visit" href={project.liveUrl} target="_blank" rel="noopener noreferrer">
                {copy.visit}
                <ArrowUpRightIcon aria-hidden="true" size={18} weight="bold" />
                <span className="sr-only">, {copy.newTab}</span>
              </a>
            </p>
          )}
        </div>
        <figure className="cw-shots" style={rise(2)}>
          {/* (in reading order: SakurAI's subject, the widget, is seen first; the others lead with the desktop view) */}
          {(slug === 'sakurai' ? (['front', 'back'] as const) : (['back', 'front'] as const)).map((role) => (
            <ShotPicture
              key={role}
              slug={slug}
              shot={shots.hero[role]}
              locale={locale}
              alt={copy.shotAlt[shots.hero[role].id]}
              sizes={HERO_SIZES[slug][role]}
              priority="high"
              role={role}
              className={`cw-shot cw-shot--${shots.hero[role].device} cw-shot--${role}`}
            />
          ))}
          {copy.caption && <figcaption className="cw-caption">{copy.caption}</figcaption>}
        </figure>
        {slug === 'sakurai' && <SakuraBloom />}
      </header>

      <div className="cw-body">
        <Section id={id('problem')} heading={copy.headings.problem} part="problem">
          <p className="cw-prose">{copy.problem}</p>
        </Section>

        <Section id={id('built')} heading={copy.headings.built} part="built">
          <p className="cw-prose">{copy.built}</p>
          <div data-shot-body className={`cw-body-shots cw-body-shots--${shots.body.length}`}>
            {shots.body.map((shot) => (
              <ShotPicture
                key={shot.id}
                slug={slug}
                shot={shot}
                locale={locale}
                alt={copy.shotAlt[shot.id]}
                sizes={shot.device === 'phone' ? '(min-width: 64rem) 18rem, 44vw' : '(min-width: 64rem) 46rem, 92vw'}
                className={`cw-shot cw-shot--${shot.device}`}
              />
            ))}
          </div>
        </Section>

        <Section id={id('decisions')} heading={copy.headings.decisions} part="decisions">
          <ol className="cw-decisions">
            {copy.decisions.map((decision) => (
              <li key={decision.title} className="cw-decision">
                <h3>{decision.title}</h3>
                <p>{decision.body}</p>
              </li>
            ))}
          </ol>
        </Section>

        <Section id={id('stack')} heading={copy.headings.stack} part="stack">
          <p className="cw-prose">{copy.stackNote}</p>
          <ul className="cw-stack" aria-labelledby={id('stack')}>
            {project.stack.map((tech) => (
              <li key={tech}>{tech}</li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}

function Section({ id, heading, part, children }: { id: string; heading: string; part: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="cw-section" data-part={part}>
      <h2 id={id} className="cw-heading">
        {heading}
      </h2>
      <div className="cw-section__body">{children}</div>
    </section>
  );
}

/**
 * SakurAI's own motif, the five-petal sakura its landing draws behind its headline: an outline in sakura pink with a
 * soft glow. Decoration only.
 */
function SakuraBloom() {
  // one petal (a notched heart), turned five times around the centre
  const petal = 'M100 100C88 84 70 66 72 44c1.6-15 12-24 22-20 3.4 1.4 5 5 6 9 1-4 2.6-7.6 6-9 10-4 20.4 5 22 20 2 22-16 40-28 56Z';
  return (
    <svg className="cw-bloom" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round">
        {[0, 72, 144, 216, 288].map((turn) => (
          <path key={turn} d={petal} transform={`rotate(${turn} 100 100)`} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      <circle cx="100" cy="100" r="7" fill="currentColor" opacity="0.35" />
    </svg>
  );
}
