import type { CSSProperties } from 'react';
import { ArrowLeftIcon } from '@phosphor-icons/react/ssr';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DRESSINGS } from '@/content/dressings';
import { getProject } from '@/content/projects';
import { SITE_NAME } from '@/content/site';
import type { ProjectSlug } from '@/content/projects';
import type { SectionId } from '@/content/showcase';
import { BEATS, beatMid, beatValues, type Beat, type BeatId } from '@/content/story';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';
import { FILM_CUE } from '@/features/film/chrome';
import { Film } from '@/features/film/Film';
import { STORY_HEIGHT_VH, STORY_STORIES, type Story } from '@/features/film/shopTimeline';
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
        <ExploreCue slug={beat.project} cueKey={FILM_CUE} title={t('title')} locale={locale} />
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
async function ExploreCue({ slug, cueKey, title, locale }: { slug: ProjectSlug; cueKey: string; title: string; locale: Locale }) {
  const project = getProject(slug);
  if (!project?.liveUrl) return null;
  const t = await getTranslations({ locale, namespace: 'film.live' });
  return (
    <div data-film-explore={cueKey} className="film-explore">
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
 * A stall's story as HTML (spec §8f/§8g, shopStore.ts): shown while the scroll plays it, its text
 * visually hidden like the film's beats (its heading takes the focus as it opens, for screen readers),
 * and its explore cue: the stall's name, "Toca para explorar", the keyboard's way to its real site.
 */
async function StorySection({ story, locale }: { story: Story; locale: Locale }) {
  const project = getProject(story.slug);
  if (!project) return null;
  const t = await getTranslations({ locale, namespace: 'film.shop' });
  const heading = `tienda-${story.slug}-heading`;
  return (
    <section data-story={story.slug} aria-labelledby={heading} className="shop-story__section" hidden>
      <h2 id={heading} tabIndex={-1} className="beat__title beat__sr">
        {t('title', { name: project.name })}
      </h2>
      <p className="beat__body beat__sr">{t(story.build === 'paper' ? 'paper' : 'fly', { name: project.name })}</p>
      <ExploreCue slug={story.slug} cueKey={story.slug} title={project.name} locale={locale} />
    </section>
  );
}

/** Every stall's story, and the way back to the plaza (an icon button, its label in the visitor's language). */
async function Stories({ locale }: { locale: Locale }) {
  const t = await getTranslations({ locale, namespace: 'film.shop' });
  return (
    <div className="shop-story__run" style={{ '--story-vh': STORY_HEIGHT_VH } as CSSProperties}>
      {STORY_STORIES.map((story) => (
        <StorySection key={story.slug} story={story} locale={locale} />
      ))}
      {/* After the story in the tab order (its heading takes the focus as it opens, its explore keys come next). */}
      <button type="button" data-shop-back className="shop-back" aria-label={t('back')} title={t('back')}>
        <ArrowLeftIcon aria-hidden="true" size={20} weight="bold" />
      </button>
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
  // The cases whose real site can open over the film (spec §8d): beat 4's and every stall story's.
  const liveSlugs = [...new Set([...BEATS.flatMap((beat) => (beat.project ? [beat.project] : [])), ...STORY_STORIES.map((s) => s.slug)])];
  const liveItems: LiveItem[] = liveSlugs.flatMap((slug) => {
    const project = getProject(slug);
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
          stories={<Stories locale={locale} />}
        >
          {BEATS.map((beat) => (
            <BeatSection key={beat.id} beat={beat} locale={locale} />
          ))}
        </Film>
        {/* Right after the film in the tab order: from the plaza's list of stalls, the next Tab is its bar ("↑"). */}
        <HubBar locale={locale} />
        <FilmContact locale={locale} />
      </main>
      <HubOverlay locale={locale} />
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
