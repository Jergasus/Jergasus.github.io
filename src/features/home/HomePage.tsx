import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getProject } from '@/content/projects';
import { BEATS, type SectionId } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { ContactForm } from '@/features/contact/ContactForm';
import { Stage } from '@/features/stage/Stage';
import { HeadingFocus } from './HeadingFocus';
import { Hero } from './Hero';
import { SiteFooter } from './SiteFooter';
import { WhatsAppPill } from './WhatsAppPill';

/**
 * The home, HTML first (spec §8.1): seven sections, one per beat of the
 * shopfront's story, and the footer. Every section is a `[data-stage-stop]`
 * carrying its backdrop; the 3D stage (later tasks) reads them to pose the
 * shop, and the page is complete without it. Task 2 designs the sections.
 */
export async function HomePage({ locale }: { locale: Locale }) {
  setRequestLocale(locale);
  const [tSections, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'sections' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);

  const heading = (id: Exclude<SectionId, 'hero'>): string => {
    switch (id) {
      case 'opening':
      case 'process':
      case 'products':
        return tSections(id);
      case 'contact':
        return tContact('heading');
      case 'le-tigre-cakes':
      case 'los-3-toboganes':
        return getProject(id)?.name ?? id;
    }
  };

  return (
    <>
      {/* The live 3D stage, fixed behind everything (client only). */}
      <Stage />
      <div
        data-dock
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[var(--z-dock)] flex items-end justify-end gap-2 px-3 pb-[var(--dock-pad)] md:px-6">
        <div className="pointer-events-auto">
          <WhatsAppPill locale={locale} />
        </div>
      </div>
      <main>
        {BEATS.map((beat) =>
          beat.id === 'hero' ? (
            <Hero key={beat.id} locale={locale} backdrop={beat.backdrop} />
          ) : (
            <section
              key={beat.id}
              id={beat.id}
              data-stage-stop={beat.id}
              data-backdrop={beat.backdrop}
              aria-labelledby={`${beat.id}-heading`}
              className="relative flex min-h-[100svh] flex-col justify-center px-4 py-24 md:px-[7vw]"
            >
              <h2
                id={`${beat.id}-heading`}
                tabIndex={-1}
                className="font-display text-[clamp(2.25rem,8vw,4.5rem)] leading-[0.95] font-extrabold tracking-[-0.02em] text-paper"
              >
                {heading(beat.id)}
              </h2>
              {beat.id === 'contact' && (
                <div data-contact-form-slot className="mt-8 w-full max-w-[34rem]">
                  <ContactForm />
                </div>
              )}
            </section>
          ),
        )}
      </main>
      <SiteFooter locale={locale} />
      <HeadingFocus />
    </>
  );
}
