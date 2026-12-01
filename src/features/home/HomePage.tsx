import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getProject } from '@/content/projects';
import { BEATS, type Beat } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { Stage } from '@/features/stage/Stage';
import { CaseSection } from './CaseSection';
import { ContactSection } from './ContactSection';
import { HeadingFocus } from './HeadingFocus';
import { Hero } from './Hero';
import { OpeningSection } from './OpeningSection';
import { ProcessSection } from './ProcessSection';
import { ProductsStrip } from './ProductsStrip';
import { SectionIndex, type IndexItem } from './SectionIndex';
import { SiteFooter } from './SiteFooter';
import { WhatsAppPill } from './WhatsAppPill';

/** One beat of the story as its section. */
function BeatSection({ beat, locale }: { beat: Beat; locale: Locale }) {
  const props = { locale, backdrop: beat.backdrop };
  switch (beat.id) {
    case 'hero':
      return <Hero {...props} />;
    case 'opening':
      return <OpeningSection {...props} />;
    case 'le-tigre-cakes':
    case 'los-3-toboganes':
      return <CaseSection {...props} slug={beat.id} />;
    case 'process':
      return <ProcessSection {...props} />;
    case 'products':
      return <ProductsStrip {...props} />;
    case 'contact':
      return <ContactSection {...props} />;
  }
}

/**
 * The home, HTML first (spec §8.1): seven sections on their colour blocks, one
 * per beat of the shopfront's story, and the footer. Every section is a
 * `[data-stage-stop]` carrying its backdrop; the 3D stage (later tasks) reads
 * them to pose the shop, and the page is complete without it.
 */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'showcase.index' });
  const index: IndexItem[] = BEATS.map(({ id }) => ({
    id,
    label: id === 'le-tigre-cakes' || id === 'los-3-toboganes' ? (getProject(id)?.name ?? id) : t(id),
  }));

  return (
    <>
      {/* The live 3D stage, fixed behind everything (client only). */}
      <Stage locale={locale} />
      <div
        data-dock
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-between gap-2 px-3 pb-[var(--dock-pad)] md:px-6"
      >
        <SectionIndex items={index} label={t('label')} />
        <div className="pointer-events-auto ml-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
      <main>
        {BEATS.map((beat) => (
          <BeatSection key={beat.id} beat={beat} locale={locale} />
        ))}
      </main>
      <SiteFooter locale={locale} />
      <HeadingFocus />
    </>
  );
}
