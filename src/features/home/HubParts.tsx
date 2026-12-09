import { getTranslations } from 'next-intl/server';
import { ArrowUpIcon, EnvelopeSimpleIcon, GithubLogoIcon, InstagramLogoIcon, LinkedinLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref } from '@/content/contact';
import { getProject } from '@/content/projects';
import { HUB, pickable, type HubSlot } from '@/features/film/hub';
import { localizedPath, worksPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { LanguageSwitcher } from './LanguageSwitcher';

/*
 * The hub's HTML (spec §8f/§8g/§8h): what the plaza offers, as the page. The
 * keyboard's way to every stall (the same hooks a tap calls, Film.tsx), the
 * overlay the scene places over the plaza (the hovered stall's outline and
 * name: hubOverlay.ts), and the plaza's compact footer bar (the
 * plaza is the end of the page; the full footer stays below it for no-JS, the
 * static tier, screen readers and search).
 */

const slotName = (slug: string | null) => (slug ? (getProject(slug)?.name ?? slug) : '');

/** Where a stall's link goes without the film: its case page (or its live site, or the work list). */
function slotHref(s: HubSlot, locale: Locale): string {
  const project = s.slug ? getProject(s.slug) : undefined;
  if (project?.hasCaseStudy) return localizedPath(`/work/${project.slug}/`, locale);
  return project?.liveUrl ?? worksPath(locale);
}

/**
 * Every stall as a link (visually hidden until focused while the film plays), and the full work list.
 * Links work with no JavaScript and on the calm page; while the film plays they act as buttons (hubHooks.ts).
 */
export async function HubList({ locale }: { locale: Locale }) {
  const [t, tPond, tWorks] = await Promise.all([
    getTranslations({ locale, namespace: 'film.hub' }),
    getTranslations({ locale, namespace: 'film.pond' }),
    getTranslations({ locale, namespace: 'works' }),
  ]);
  return (
    <nav data-hub-list aria-label={t('label')} className="hub-list">
      <ul role="list">
        {pickable(HUB).map((s) => (
          <li key={s.index}>
            <a href={slotHref(s, locale)} data-hub-slot={s.index} className="hub-list__key">
              {t('enter', { name: slotName(s.slug) })}
            </a>
          </li>
        ))}
        {/* The pond (Task 5b): while the film plays it dives (pond.ts); on the calm page, the contact. */}
        <li>
          <a className="hub-list__key" href="#hablemos" data-pond-key>
            {tPond('key')}
          </a>
        </li>
        <li>
          <a className="hub-list__key" href={worksPath(locale)}>
            {/* "all projects" has one name everywhere: the work list's own (Task 6d fix round 1) */}
            {tWorks('title')}
          </a>
        </li>
      </ul>
    </nav>
  );
}

/**
 * The plaza's one-time touch hint (Task 6d, item 7, the owner's call): a paper tag, filled and shown by plazaHint.ts
 * on a touch device the first time the plaza is live in a session; announced politely, never in the way of a tap.
 */
export async function PlazaHint({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.hub' });
  return <p data-plaza-hint={t('hint')} className="plaza-hint" role="status" aria-live="polite" />;
}

/** The plaza's overlay: drawn strokes and labels the scene places each frame. Decorative (the list above is the way in). */
export async function HubOverlay({ locale }: { locale: Locale }) {
  const tPond = await getTranslations({ locale, namespace: 'film.pond' });
  return (
    <div data-hub-overlay className="hub-overlay" aria-hidden="true">
      <svg className="hub-overlay__svg" width="100%" height="100%">
        <polygon data-hub-hover className="hub-edge hub-edge--under" />
        <polygon data-hub-hover className="hub-edge hub-edge--hover" />
      </svg>
      <span data-hub-name className="hub-chip hub-name" />
      <span hidden>
        {pickable(HUB).map((s) => (
          <span key={s.index} data-hub-label={s.index}>
            {slotName(s.slug)}
          </span>
        ))}
        <span data-hub-pond-label>{tPond('tag')}</span>
      </span>
    </div>
  );
}

/** The plaza's compact footer bar: Instagram, email, LinkedIn, GitHub, the work list and the languages. Shown with the hub (chrome.ts). */
export async function HubBar({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.hub' });
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  return (
    <nav data-hub-bar aria-label={t('bar')} className="hub-bar">
      {/* Painted in by one brush stroke as the plaza goes live (globals.css, Task 9): a clip that slides in, the band
          sliding the other way inside it, and the brush's head on its edge. */}
      <div className="hub-bar__wipe">
        <div className="hub-bar__ink">
          {/* In groups, each a 44 px target at least, brushed apart (Task 6d, item 10): the way back into the film (on a
              phone a drag on the plaza is always a pan), the contact, the profiles, the work, the languages. */}
          <a className="hub-bar__link hub-bar__link--top" href="#inicio" data-hub-top aria-label={t('top')}>
            <ArrowUpIcon aria-hidden="true" size={20} weight="bold" />
          </a>
          <span className="hub-bar__sep" aria-hidden="true" />
          {/* A phone keeps the icons; the handle and the address show from a tablet up (sr-only below it). */}
          <a className="hub-bar__link" href={contact.instagram} {...external}>
            <InstagramLogoIcon aria-hidden="true" size={20} />
            <span className="sr-only md:not-sr-only">{contact.instagramHandle}</span>
          </a>
          <a className="hub-bar__link" href={mailtoHref()}>
            <EnvelopeSimpleIcon aria-hidden="true" size={20} />
            <span className="sr-only md:not-sr-only">{contact.email}</span>
          </a>
          {/* (on a phone the profiles are the pond's: they are under the water with the bio) */}
          <span className="hub-bar__sep hub-bar__profile" aria-hidden="true" />
          <a className="hub-bar__link hub-bar__profile" href={contact.linkedin} aria-label={t('linkedin')} {...external}>
            <LinkedinLogoIcon aria-hidden="true" size={20} />
          </a>
          <a className="hub-bar__link hub-bar__profile" href={contact.github} aria-label={t('github')} {...external}>
            <GithubLogoIcon aria-hidden="true" size={20} />
          </a>
          <span className="hub-bar__sep" aria-hidden="true" />
          <a className="hub-bar__link hub-bar__link--work" href={worksPath(locale)}>
            {t('work')}
          </a>
          <div className="hub-bar__langs">
            <LanguageSwitcher currentLocale={locale} embedded />
          </div>
        </div>
      </div>
      <span className="hub-bar__brush" aria-hidden="true" />
    </nav>
  );
}
