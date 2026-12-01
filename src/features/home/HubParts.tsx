import { getTranslations } from 'next-intl/server';
import { EnvelopeSimpleIcon, InstagramLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref } from '@/content/contact';
import { getProject } from '@/content/projects';
import { HUB, pickable } from '@/features/film/hub';
import { worksPath } from '@/i18n/localized-path';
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

/** Every stall as a button (visually hidden until focused while the film plays), and the full work list. */
export async function HubList({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.hub' });
  return (
    <nav data-hub-list aria-label={t('label')} className="hub-list">
      <ul role="list">
        {pickable(HUB).map((s) => (
          <li key={s.index}>
            <button type="button" data-hub-slot={s.index} className="hub-list__key">
              {s.kind === 'dark' ? t('lightUp') : t('enter', { name: slotName(s.slug, t('yours')) })}
            </button>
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

/** The plaza's compact footer bar: Instagram, email, the work list and the languages. Shown with the hub (chrome.ts). */
export async function HubBar({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.hub' });
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
  return (
    <nav data-hub-bar aria-label={t('bar')} className="hub-bar">
      <a className="hub-bar__link" href={contact.instagram} {...external}>
        <InstagramLogoIcon aria-hidden="true" size={20} />
        <span className="hub-bar__text">{contact.instagramHandle}</span>
      </a>
      <a className="hub-bar__link" href={mailtoHref()}>
        <EnvelopeSimpleIcon aria-hidden="true" size={20} />
        <span className="hub-bar__text">{contact.email}</span>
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
