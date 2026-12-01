import type { CSSProperties } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DRESSINGS } from '@/content/dressings';
import { getProject } from '@/content/projects';
import { SITE_NAME } from '@/content/site';
import type { ProjectSlug } from '@/content/projects';
import type { SectionId } from '@/content/showcase';
import { BEATS, FEATURED, beatMid, beatValues, type Beat, type BeatId } from '@/content/story';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { Film } from '@/features/film/Film';
import { LiveSite, LiveSiteButton, type LiveItem } from '@/features/film/LiveSite';
import { StructuredData } from '@/features/seo/StructuredData';
import { personJsonLd } from '@/features/seo/jsonld';
import { FilmContact } from './FilmContact';
import { HubBar, HubList, HubOverlay } from './HubParts';
import { SiteFooter } from './SiteFooter';
import { StageStill } from './StageStill';
import { WhatsAppPill } from './WhatsAppPill';

/** The existing renders that stand in for a beat on the static tier (the real stills come in Task 6). */
const STILLS: Partial<Record<BeatId, SectionId>> = {
  night: 'hero',
  alive: 'le-tigre-cakes',
  hub: 'los-3-toboganes',
  finale: 'contact',
};

/**
 * One beat of the film as HTML (spec §8d): its text is visually hidden while
 * the film plays (no visible subtitles) and reads as a calm page on the
 * static tier. Each sits in the film's wrapper at the middle of its beat, so
 * an anchor lands there. Beat 1's heading is the page's h1: his name, the one
 * visible word of the night, fixed top left while the film plays.
 */
async function BeatSection({ beat, locale }: { beat: Beat; locale: Locale }) {
  const t = await getTranslations({ locale, namespace: `film.beats.${beat.id}` });
  const still = STILLS[beat.id];
  const heading = `${beat.anchor}-heading`;
  return (
    <section
      id={beat.anchor}
      data-beat={beat.id}
      aria-labelledby={heading}
      className="beat"
      style={{ '--mid': beatMid(beat) } as CSSProperties}
    >
      {beat.id === 'night' ? (
        <h1 id={heading} tabIndex={-1} className="beat__title">
          <span data-film-name className="film-name">
            {SITE_NAME}
          </span>
          <span className="beat__sr">, {t('title')}</span>
        </h1>
      ) : (
        <h2 id={heading} tabIndex={-1} className="beat__title beat__sr">
          {t('title')}
        </h2>
      )}
      <p className="beat__body beat__sr">{t('body', beatValues(beat.id, locale))}</p>
      {still && <StageStill id={still} locale={locale} priority={beat.id === 'night'} />}
      {beat.id === 'alive' && beat.project && (
        <ExploreCue slug={beat.project} index={FEATURED.indexOf(beat.project)} title={t('title')} locale={locale} />
      )}
      {beat.id === 'hub' && <HubList locale={locale} />}
    </section>
  );
}

/**
 * The explore cue of beats 4 and 5 (owner, 2026-12-01): once the site is built, the page
 * itself is the way in (a click or a tap on it opens the real site, Film.tsx).
 * Visible: the client's name, tiny, top left (where his own name sat in beat
 * 1), and a small label under the page, "Toca para explorar" (or "Clic" on a
 * mouse). For the keyboard and screen readers: a real button and the case
 * link, visually hidden until focused. Its strength follows the film
 * (chrome.ts); on the static tier it is part of the calm page.
 */
async function ExploreCue({ slug, index, title, locale }: { slug: ProjectSlug; index: number; title: string; locale: Locale }) {
  const project = getProject(slug);
  if (!project?.liveUrl) return null;
  const t = await getTranslations({ locale, namespace: 'film.live' });
  return (
    <div data-film-explore={index} className="film-explore">
      {/* The section's h2 already says this to screen readers. */}
      <span className="film-explore__name" aria-hidden="true">
        {title}
      </span>
      <span className="film-explore__label" aria-hidden="true">
        <span className="film-explore__touch">{t('tap')}</span>
        <span className="film-explore__mouse">{t('click')}</span>
      </span>
      <div className="film-explore__keys">
        <LiveSiteButton slug={slug} label={t('explore', { name: project.name })} className="film-explore__key" />
        {project.hasCaseStudy && (
          <a className="film-explore__key" href={localizedPath(`/work/${slug}/`, locale)}>
            {t('readCase')}
            <span className="sr-only"> {project.name}</span>
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * The home: Dentro del escaparate (spec §6), one short film driven by the
 * scroll. The film's wrapper holds one section per beat (the story's text,
 * for screen readers, search and the static tier); the 3D scene is fixed
 * behind it. The scroll ends on the plaza (the hub), the end of the page
 * while the film plays: its overlay and compact footer bar sit over it. After
 * the film, the contact form and the footer, for no-JS, the static tier,
 * screen readers and search (visually hidden while the film plays).
 */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const [tMeta, tFilm, tLive, tHud] = await Promise.all([
    getTranslations({ locale, namespace: 'meta' }),
    getTranslations({ locale, namespace: 'film' }),
    getTranslations({ locale, namespace: 'film.live' }),
    getTranslations({ locale, namespace: 'film.hud' }),
  ]);
  // The featured cases whose real site can open over the film (spec §8d).
  const liveItems: LiveItem[] = BEATS.flatMap((beat) => {
    const project = beat.project ? getProject(beat.project) : undefined;
    if (!project?.liveUrl) return [];
    return [
      {
        slug: project.slug,
        name: project.name,
        liveUrl: project.liveUrl,
        title: tLive('frameTitle', { name: project.name }),
      },
    ];
  });

  return (
    <>
      <StructuredData data={personJsonLd(tMeta('jobTitle'))} />
      {/* Without JavaScript the film cannot play: the beats read as the calm page. */}
      <noscript>
        <style>{'.film{height:auto}.beat{position:static;height:auto}.beat .beat__sr{position:static;width:auto;height:auto;margin:0;overflow:visible;clip:auto;clip-path:none;white-space:normal}.film-name{position:static}.film-loader,.film-cue,.film-hud{display:none}[data-dock]{visibility:visible!important}.film-explore__name,.film-explore__label,.film-explore__keys>button{display:none}.film-explore__keys{position:static;opacity:1;clip-path:none;width:auto;height:auto}.hub-overlay,.hub-bar{display:none}.hub-list ul{position:static;translate:none;flex-wrap:wrap}.hub-list__key{position:static!important;width:auto!important;height:auto!important;min-height:2.75rem!important;padding:0 1rem!important;clip-path:none!important}'}</style>
      </noscript>
      <main aria-label={tFilm('label')}>
        <Film
          locale={locale}
          signText={DRESSINGS.neutral.sign.text[locale]}
          hud={{ header: tHud('header'), image: tHud('image'), text: tHud('text'), buttons: tHud('buttons') }}
        >
          {BEATS.map((beat) => (
            <BeatSection key={beat.id} beat={beat} locale={locale} />
          ))}
        </Film>
        <FilmContact locale={locale} />
      </main>
      <HubOverlay locale={locale} />
      <HubBar locale={locale} />
      <div
        data-dock
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end gap-2 px-3 pb-[var(--dock-pad)] md:px-6"
      >
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
      <SiteFooter locale={locale} />
      <LiveSite
        items={liveItems}
        strings={{ close: tLive('close'), loading: tLive('loading'), openTab: tLive('openTab') }}
      />
    </>
  );
}
