import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getProject } from '@/content/projects';
import { stalls } from '@/content/stalls';
import type { Locale } from '@/i18n/routing';
import { EmptyStallSection } from './EmptyStallSection';
import { HeadingFocus } from './HeadingFocus';
import { Hero } from './Hero';
import { ShrineSection } from './ShrineSection';
import { SiteFooter } from './SiteFooter';
import { StallIndex } from './StallIndex';
import { StallSection } from './StallSection';
import { localizedPath } from '@/i18n/localized-path';
import { inspectable } from '@/features/street/inspect';
import { InspectDialog, type InspectItem } from '@/features/street/InspectDialog';
import { Street } from '@/features/street/Street';
import { WhatsAppPill } from './WhatsAppPill';

/**
 * The home, HTML first (spec §8.1): the entrance, one section per stall in
 * walking order, the empty stall, the shrine and the footer. Every stop is a
 * `[data-street-stop]` section; the 3D street (later tasks) reads them to
 * place its camera, and the page is complete without it.
 */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const [tStreet, tCase] = await Promise.all([
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: 'casePage' }),
  ]);
  // The floating names: the project names, and "your business here" for the empty stall.
  const labels = stalls.map((stall) => ({
    id: stall.id,
    numeral: stall.numeral,
    name: (stall.project && getProject(stall.project)?.name) || tStreet('emptySign'),
  }));
  // What "Ver de cerca" and a click on a stall show (spec §8.3b): the stalls with a screen.
  const inspectItems: InspectItem[] = stalls.flatMap((stall) => {
    const project = stall.project ? getProject(stall.project) : undefined;
    const kind = inspectable(stall.id);
    if (!project || !stall.numeral || kind === 'section') return [];
    return [
      {
        id: stall.id,
        numeral: stall.numeral,
        name: project.name,
        media: kind,
        liveUrl: project.liveUrl,
        caseHref: project.hasCaseStudy ? localizedPath(`/work/${project.slug}/`, locale) : null,
        alt: tCase('imageAlt', { project: project.name }),
      },
    ];
  });
  return (
    <>
      {/* The live 3D street, fixed behind everything (client only, lazy). */}
      <Street labels={labels} />
      <InspectDialog
        items={inspectItems}
        strings={{
          close: tStreet('inspect.close'),
          visit: tStreet('inspect.visit'),
          readCase: tStreet('inspect.readCase'),
          newTab: tCase('newTab'),
        }}
      />
      {/* The dock comes first in the document: the index is navigation. */}
      <div
        data-dock
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-between gap-2 px-3 pb-[var(--dock-pad)] md:px-6">
        <div className="pointer-events-auto">
          <StallIndex locale={locale} />
        </div>
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
      <main>
        <Hero locale={locale} />
        {stalls.map((stall) =>
          stall.project ? (
            <StallSection key={stall.id} stall={stall} locale={locale} />
          ) : (
            <EmptyStallSection key={stall.id} stall={stall} locale={locale} />
          ),
        )}
        <ShrineSection locale={locale} />
      </main>
      <SiteFooter locale={locale} />
      <HeadingFocus />
    </>
  );
}
