import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { ArrowUpRightIcon } from '@phosphor-icons/react/ssr';
import { getProject, type Project } from '@/content/projects';
import { HUB, pickable } from '@/features/film/hub';
import { LiveSiteButton } from '@/features/film/LiveSite';
import { storyOf } from '@/features/film/shopTimeline';
import { localizedPath, worksPath } from '@/i18n/localized-path';
import { projectMessageKey } from '@/i18n/project-message-key';
import type { Locale } from '@/i18n/routing';

/** Each stall's noren dye, as the ink world paints it (public/film/ink/data.json, its noren atlas's bands). */
function norenDyes(): Map<string, string> {
  const data = JSON.parse(readFileSync(join(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as { noren: { name: string; dye: string }[] };
  return new Map(data.noren.map((n) => [n.name, n.dye]));
}

/**
 * The plaza's stalls on the calm page (spec §2): what a tap on the plaza gives, as plain links. Each stall,
 * in the plaza's order (clients, then products), carries its noren's dye, what kind of work it is and its
 * state, its one line, its case page and its real site; then the pond (its bio and contact, further down the
 * page) and the full work list. Shown only on the calm page (globals.css); the film's own keyboard list is HubList.
 */
export async function CalmStalls({ locale }: { locale: Locale }) {
  const [t, tWorks, tProjects, tStatus, tLive, tPond] = await Promise.all([
    getTranslations({ locale, namespace: 'film.hub' }),
    getTranslations({ locale, namespace: 'works' }),
    getTranslations({ locale, namespace: 'projects' }),
    getTranslations({ locale, namespace: 'work.status' }),
    getTranslations({ locale, namespace: 'film.live' }),
    getTranslations({ locale, namespace: 'film.pond' }),
  ]);
  const dyes = norenDyes();
  const stalls = pickable(HUB).flatMap((s) => {
    const project = s.slug ? getProject(s.slug) : undefined;
    return project ? [project] : [];
  });
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  const card = (project: Project) => (
    <li
      key={project.slug}
      data-calm-stall={project.slug}
      data-kind={project.kind}
      className="calm-stall"
      style={{ '--noren': dyes.get(project.name.toUpperCase()) ?? 'var(--calm-sumi)' } as CSSProperties}
    >
      <p className="calm-tag">
        {project.kind === 'business' ? tWorks('business') : tWorks('product')} · {tStatus(project.status)}
      </p>
      <h3 className="calm-stall__name">{project.name}</h3>
      <p className="calm-stall__line">{tProjects(`${projectMessageKey[project.slug]}.oneLiner`)}</p>
      <p className="calm-stall__links">
        {project.hasCaseStudy && (
          <a className="calm-link" href={localizedPath(`/work/${project.slug}/`, locale)}>
            {tWorks('readCase')}
            <span className="sr-only"> {project.name}</span>
          </a>
        )}
        {/* A stall with a story opens its real site over the page, as the film's explore does; the others, in a new tab. */}
        {project.liveUrl && storyOf(project.slug) && (
          <LiveSiteButton slug={project.slug} label={tLive('explore', { name: project.name })} className="calm-link calm-link--button" />
        )}
        {project.liveUrl && !storyOf(project.slug) && (
          <a className="calm-link" href={project.liveUrl} {...external}>
            {tWorks('visit')}
            <span className="sr-only">
              {' '}
              {project.name} ({tWorks('newTab')})
            </span>
            <ArrowUpRightIcon aria-hidden="true" size={16} weight="bold" />
          </a>
        )}
      </p>
    </li>
  );
  return (
    <nav data-calm-stalls aria-labelledby="calm-stalls-heading" className="calm-stalls">
      {/* (right after the opening now: its own heading, Task 6d, item 13) */}
      <h2 id="calm-stalls-heading" className="calm-stalls__title">
        {t('label')}
      </h2>
      <ul role="list" className="calm-stalls__grid">
        {stalls.map(card)}
      </ul>
      <p className="calm-stalls__more">
        {/* The plaza's centre: the pond, its bio and contact on the page below (no dive here). */}
        <a className="calm-link" href="#estanque">
          {tPond('key')}
        </a>
        <a className="calm-link" href={worksPath(locale)}>
          {tWorks('title')}
        </a>
      </p>
    </nav>
  );
}
