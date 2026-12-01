import { getTranslations } from 'next-intl/server';
import { ArrowUpIcon, EnvelopeSimpleIcon, GithubLogoIcon, InstagramLogoIcon, LinkedinLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import { getProject } from '@/content/projects';
import { HUB, pickable, type HubSlot } from '@/features/film/hub';
import { localizedPath, worksPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { LanguageSwitcher } from './LanguageSwitcher';

/*
 * The hub's HTML (spec §8f/§8g): what the plaza offers, as the page. The
 * keyboard's way to every stall (the same hooks a tap calls, Film.tsx), the
 * overlay the scene places over the plaza (the dark stall's cue, the hover's
 * outline and name: hubOverlay.ts), and the plaza's compact footer bar (the
 * plaza is the end of the page; the full footer stays below it for no-JS, the
 * static tier, screen readers and search).
 */

const slotName = (slug: string | null, yours: string) => (slug ? (getProject(slug)?.name ?? slug) : yours);

/** Where a stall's link goes without the film: its case page (or its live site), and WhatsApp for yours. */
function slotHref(s: HubSlot, locale: Locale, whatsapp: string): string {
  if (s.kind === 'dark' || !s.slug) return whatsapp;
  const project = getProject(s.slug);
  if (project?.hasCaseStudy) return localizedPath(`/work/${project.slug}/`, locale);
  return project?.liveUrl ?? worksPath(locale);
}

/**
 * Every stall as a link (visually hidden until focused while the film plays), and the full work list.
 * Links work with no JavaScript and on the calm page; while the film plays they act as buttons (hubHooks.ts).
 */
export async function HubList({ locale }: { locale: Locale }) {
  const [t, tContact] = await Promise.all([getTranslations({ locale, namespace: 'film.hub' }), getTranslations({ locale, namespace: 'contact' })]);
  const whatsapp = whatsappHref(tContact('whatsappMessage'));
  return (
    <nav data-hub-list aria-label={t('label')} className="hub-list">
      <ul role="list">
        {pickable(HUB).map((s) => (
          <li key={s.index}>
            <a href={slotHref(s, locale, whatsapp)} data-hub-slot={s.index} className="hub-list__key">
              {s.kind === 'dark' ? t('lightUp') : t('enter', { name: slotName(s.slug, t('yours')) })}
            </a>
          </li>
        ))}
        <li>
          <a className="hub-list__key" href={worksPath(locale)}>
            {t('allWork')}
          </a>
        </li>
      </ul>
    </nav>
  );
}

/** The plaza's overlay: drawn strokes and labels the scene places each frame. Decorative (the list above is the way in). */
export async function HubOverlay({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.hub' });
  return (
    <div data-hub-overlay className="hub-overlay" aria-hidden="true">
      <svg className="hub-overlay__svg" width="100%" height="100%">
        <polygon data-hub-dark className="hub-edge hub-edge--under" />
        <polygon data-hub-dark className="hub-edge hub-edge--cue" />
        <polygon data-hub-hover className="hub-edge hub-edge--under" />
        <polygon data-hub-hover className="hub-edge hub-edge--hover" />
      </svg>
      <span data-hub-cue-label className="hub-chip hub-cue">
        <span className="hub-cue__touch">{t('tap')}</span>
        <span className="hub-cue__mouse">{t('click')}</span>
      </span>
      <span data-hub-name className="hub-chip hub-name" />
      <span hidden>
        {pickable(HUB).map((s) => (
          <span key={s.index} data-hub-label={s.index}>
            {slotName(s.slug, t('yours'))}
          </span>
        ))}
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
      {/* The way back into the film on a phone (a drag on the plaza is always a pan): to its start. */}
      <a className="hub-bar__link hub-bar__link--top" href="#noche" data-hub-top aria-label={t('top')}>
        <ArrowUpIcon aria-hidden="true" size={20} weight="bold" />
      </a>
      {/* A phone keeps the icons; the handle and the address show from a tablet up (sr-only below it). */}
      <a className="hub-bar__link" href={contact.instagram} {...external}>
        <InstagramLogoIcon aria-hidden="true" size={20} />
        <span className="sr-only md:not-sr-only">{contact.instagramHandle}</span>
      </a>
      <a className="hub-bar__link" href={mailtoHref()}>
        <EnvelopeSimpleIcon aria-hidden="true" size={20} />
        <span className="sr-only md:not-sr-only">{contact.email}</span>
      </a>
      <a className="hub-bar__link" href={contact.linkedin} aria-label={t('linkedin')} {...external}>
        <LinkedinLogoIcon aria-hidden="true" size={20} />
      </a>
      <a className="hub-bar__link" href={contact.github} aria-label={t('github')} {...external}>
        <GithubLogoIcon aria-hidden="true" size={20} />
      </a>
      <a className="hub-bar__link hub-bar__link--work" href={worksPath(locale)}>
        {t('work')}
      </a>
      <div className="hub-bar__langs">
        <LanguageSwitcher currentLocale={locale} embedded />
      </div>
    </nav>
  );
}
