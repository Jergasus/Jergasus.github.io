import type { CSSProperties, ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { EnvelopeSimpleIcon, InstagramLogoIcon, WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import type { Backdrop } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { ContactForm } from '@/features/contact/ContactForm';
import { availabilityLabel, status } from '@/lib/status';
import { hi } from './rich';
import { StageStill } from './StageStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/**
 * The last beat: the door opens and the light spills out. The statement and
 * one WhatsApp action, then the form for those who want to say more, and the
 * direct channels.
 */
export async function ContactSection({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tHome, tContact, tHero] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.contact' }),
    getTranslations({ locale, namespace: 'home' }),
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
    <section
      id="contact"
      data-stage-stop="contact"
      data-backdrop={backdrop}
      aria-labelledby="contact-heading"
      className="stop stop--contact"
    >
      {/* The shop's beat (the door opening) plays over this first screen, not over the form (Director.tsx). */}
      <div className="contact__frame" data-stage-span>
        <StageStill id="contact" locale={locale} />
        <div data-ui className="contact__copy">
          <h2 id="contact-heading" tabIndex={-1} className="statement" data-rise style={rise(0)}>
            {t.rich('statement', { hi })}
          </h2>
          <p className="lede" data-rise style={rise(1)}>
            {t('sub')}
          </p>
          <a className="btn btn-wa" href={whatsapp} data-rise style={rise(2)}>
            <WhatsappLogoIcon aria-hidden="true" size={22} weight="bold" />
            {tHome('whatsappCta')}
          </a>
        </div>
      </div>

      <div className="contact__body">
        <div data-contact-form-slot>
          <ContactForm />
        </div>
        <div className="contact__direct">
          <h3>{t('direct')}</h3>
          <ul className="grid gap-1">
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
          <p className="mt-6 flex items-center gap-2.5 text-fg-soft">
            {status.available && <span aria-hidden="true" className="size-2 rounded-full bg-wa" />}
            {availability}
          </p>
        </div>
      </div>
    </section>
  );
}

function Channel({
  href,
  icon,
  children,
  target,
  rel,
}: {
  href: string;
  icon: ReactNode;
  children: ReactNode;
  target?: '_blank';
  rel?: string;
}) {
  return (
    <li>
      <a
        href={href}
        target={target}
        rel={rel}
        className="group flex min-h-11 w-fit items-center gap-3 text-[1.125rem] no-underline"
      >
        <span className="text-hi">{icon}</span>
        <span className="underline decoration-current/30 underline-offset-[0.25em] group-hover:decoration-current">{children}</span>
      </a>
    </li>
  );
}
