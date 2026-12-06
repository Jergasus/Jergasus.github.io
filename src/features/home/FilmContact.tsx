import { getMessages, getTranslations } from 'next-intl/server';
import type { Locale } from '@/i18n/routing';
import { ContactForm, type FormMessages } from '@/features/contact/ContactForm';
import { availabilityLabel, status } from '@/lib/status';
import { Channels } from './AboutParts';
import { hi } from './rich';

/**
 * After the film (spec §6, "Footer"): the contact form and the direct
 * channels, on their own opaque block over the canvas. Beat 7's CTA and the
 * final footer come in Task 5; this keeps the form and the channels on the
 * home meanwhile.
 */
export async function FilmContact({ locale }: { locale: Locale }) {
  const [t, tHero, messages] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.contact' }),
    getTranslations({ locale, namespace: 'hero' }),
    getMessages({ locale }),
  ]);
  const form = (messages.contact as { form: FormMessages }).form;
  const availability = availabilityLabel(status, locale, {
    available: tHero('availability.available'),
    unavailable: tHero('availability.unavailable'),
  });

  return (
    <section id="hablemos" aria-labelledby="hablemos-heading" className="film-after">
      <div className="mx-auto grid max-w-[72rem] gap-12 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-16">
        <div>
          <h2 id="hablemos-heading" className="film-after__statement">
            {t.rich('statement', { hi })}
          </h2>
          <p className="mt-4 max-w-[40ch] text-paper-soft">{t('sub')}</p>
          <div data-contact-form-slot className="mt-8">
            <ContactForm messages={form} />
          </div>
        </div>
        <div>
          <h3 className="font-display text-[1.25rem]">{t('direct')}</h3>
          <div className="mt-4">
            <Channels locale={locale} kinds={['whatsapp', 'email', 'instagram']} />
          </div>
          <p className="mt-6 flex items-center gap-2.5 text-paper-soft">
            {status.available && <span aria-hidden="true" className="size-2 rounded-full bg-wa" />}
            {availability}
          </p>
        </div>
      </div>
    </section>
  );
}
