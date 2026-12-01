import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { EnvelopeSimpleIcon, InstagramLogoIcon, WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';
import { ContactForm } from '@/features/contact/ContactForm';
import { availabilityLabel, status } from '@/lib/status';
import { hi } from './rich';

/**
 * After the film (spec §6, "Footer"): the contact form and the direct
 * channels, on their own opaque block over the canvas. Beat 7's CTA and the
 * final footer come in Task 5; this keeps the form and the channels on the
 * home meanwhile.
 */
export async function FilmContact({ locale }: { locale: Locale }) {
  const [t, tContact, tHero] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.contact' }),
    getTranslations({ locale, namespace: 'contact' }),
    getTranslations({ locale, namespace: 'hero' }),
  ]);
  const whatsapp = whatsappHref(tContact('whatsappMessage'));
  const availability = availabilityLabel(status, locale, {
    available: tHero('availability.available'),
    unavailable: tHero('availability.unavailable'),
  });
  const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

  return (
    <section id="hablemos" aria-labelledby="hablemos-heading" className="film-after">
      <div className="mx-auto grid max-w-[72rem] gap-12 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:gap-16">
        <div>
          <h2 id="hablemos-heading" className="film-after__statement">
            {t.rich('statement', { hi })}
          </h2>
          <p className="mt-4 max-w-[40ch] text-paper-soft">{t('sub')}</p>
          <div data-contact-form-slot className="mt-8">
            <ContactForm />
          </div>
        </div>
        <div>
          <h3 className="font-display text-[1.25rem]">{t('direct')}</h3>
          <ul className="mt-4 grid gap-1">
            <Channel href={whatsapp} icon={<WhatsappLogoIcon aria-hidden="true" size={22} />}>
              {contact.whatsappDisplay}
            </Channel>
            <Channel href={mailtoHref()} icon={<EnvelopeSimpleIcon aria-hidden="true" size={22} />}>
              {contact.email}
            </Channel>
            <Channel href={contact.instagram} icon={<InstagramLogoIcon aria-hidden="true" size={22} />} {...external}>
              {contact.instagramHandle}
            </Channel>
          </ul>
          <p className="mt-6 flex items-center gap-2.5 text-paper-soft">
            {status.available && <span aria-hidden="true" className="size-2 rounded-full bg-wa" />}
            {availability}
          </p>
        </div>
      </div>
    </section>
  );
}

function Channel({ href, icon, children, target, rel }: { href: string; icon: ReactNode; children: ReactNode; target?: '_blank'; rel?: string }) {
  return (
    <li>
      <a href={href} target={target} rel={rel} className="group flex min-h-11 w-fit items-center gap-3 text-[1.125rem] no-underline">
        <span className="text-glow">{icon}</span>
        <span className="underline decoration-current/30 underline-offset-[0.25em] group-hover:decoration-current">{children}</span>
      </a>
    </li>
  );
}
