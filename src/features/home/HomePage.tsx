import type { CSSProperties } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DRESSINGS } from '@/content/dressings';
import { SITE_NAME } from '@/content/site';
import type { SectionId } from '@/content/showcase';
import { BEATS, beatMid, type Beat, type BeatId } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import { Film } from '@/features/film/Film';
import { StructuredData } from '@/features/seo/StructuredData';
import { personJsonLd } from '@/features/seo/jsonld';
import { FilmContact } from './FilmContact';
import { SiteFooter } from './SiteFooter';
import { StageStill } from './StageStill';
import { WhatsAppPill } from './WhatsAppPill';

/** The existing renders that stand in for a beat on the static tier (the real stills come in Task 6). */
const STILLS: Partial<Record<BeatId, SectionId>> = {
  night: 'hero',
  alive: 'le-tigre-cakes',
  next: 'los-3-toboganes',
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
      <p className="beat__body beat__sr">{t('body')}</p>
      {still && <StageStill id={still} locale={locale} priority={beat.id === 'night'} />}
    </section>
  );
}

/**
 * The home: Dentro del escaparate (spec §6), one short film driven by the
 * scroll. The film's wrapper holds one section per beat (the story's text,
 * for screen readers, search and the static tier); the 3D scene is fixed
 * behind it. After the film, the contact form and the footer.
 */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const [tMeta, tFilm] = await Promise.all([
    getTranslations({ locale, namespace: 'meta' }),
    getTranslations({ locale, namespace: 'film' }),
  ]);

  return (
    <>
      <StructuredData data={personJsonLd(tMeta('jobTitle'))} />
      {/* Without JavaScript the film cannot play: the beats read as the calm page. */}
      <noscript>
        <style>{'.film{height:auto}.beat{position:static;height:auto}.beat .beat__sr{position:static;width:auto;height:auto;margin:0;overflow:visible;clip:auto;clip-path:none;white-space:normal}.film-name{position:static}.film-loader,.film-cue{display:none}[data-dock]{visibility:visible!important}'}</style>
      </noscript>
      <main aria-label={tFilm('label')}>
        <Film locale={locale} signText={DRESSINGS.neutral.sign.text[locale]}>
          {BEATS.map((beat) => (
            <BeatSection key={beat.id} beat={beat} locale={locale} />
          ))}
        </Film>
        <FilmContact locale={locale} />
      </main>
      <div
        data-dock
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end gap-2 px-3 pb-[var(--dock-pad)] md:px-6"
      >
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
      <SiteFooter locale={locale} />
    </>
  );
}
