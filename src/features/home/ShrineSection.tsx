import { getTranslations } from 'next-intl/server';
import { EnvelopeSimpleIcon, InstagramLogoIcon, WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { contact, mailtoHref, whatsappHref } from '@/content/contact';
import type { Locale } from '@/i18n/routing';
import { ContactForm } from '@/features/contact/ContactForm';
import { StallStill } from './StallStill';

/** The end of the street: a torii, a small shrine, and the ways to write. */
export async function ShrineSection({ locale }: { locale: Locale }) {
  const [t, tStreet] = await Promise.all([
    getTranslations({ locale, namespace: 'contact' }),
    getTranslations({ locale, namespace: 'street' }),
  ]);

  return (
    <section
      id="shrine"
      data-street-stop="shrine"
      aria-labelledby="shrine-heading"
      className="relative isolate flex min-h-[100svh] flex-col items-center overflow-x-clip px-4 pt-[12svh] pb-24 text-center md:px-[7vw]"
    >
      <StallStill stop="shrine" />
      <Torii />

      <h2
        id="shrine-heading"
        tabIndex={-1}
        className="relative mt-10 font-display text-[clamp(3rem,14vw,6.5rem)] leading-[0.9] font-extrabold tracking-[-0.03em] text-paper"
      >
        {t('heading')}
      </h2>
      <p className="relative mt-4 max-w-[30ch] text-[1.125rem] text-paper-soft">{tStreet('shrineLine')}</p>

      <div data-contact-form-slot className="relative w-full max-w-[34rem]">
        <ContactForm />
      </div>

      <ul className="relative mt-8 flex w-full max-w-[34rem] flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
        <li>
          <a className="btn btn-torii w-full" href={whatsappHref(t('whatsappMessage'))}>
            <WhatsappLogoIcon aria-hidden="true" size={22} weight="bold" />
            {tStreet('whatsappCta')}
          </a>
        </li>
        <li>
          <a className="btn btn-outline w-full" href={mailtoHref()}>
            <EnvelopeSimpleIcon aria-hidden="true" size={20} weight="bold" />
            {contact.email}
          </a>
        </li>
        <li>
          <a className="btn btn-outline w-full" href={contact.instagram} target="_blank" rel="noopener noreferrer">
            <InstagramLogoIcon aria-hidden="true" size={20} weight="bold" />
            {contact.instagramHandle}
          </a>
        </li>
      </ul>

    </section>
  );
}

/** A torii in vermilion: the gate at the end of the street (static tier). */
function Torii() {
  return (
    <div aria-hidden="true" className="static-decor relative w-[min(78vw,26rem)]">
      <div className="lantern-glow absolute -inset-x-[30%] top-[10%] -bottom-[40%]" />
      {/* Kasagi: the black top beam, its ends lifting. */}
      <div
        className="relative mx-auto h-[clamp(1rem,3.4vw,1.5rem)] w-full bg-ink shadow-[inset_0_2px_0_color-mix(in_oklab,var(--lantern)_60%,transparent)]"
        style={{ clipPath: 'polygon(0 0, 100% 0, 96% 100%, 4% 100%)', borderRadius: '40% 40% 0 0 / 100% 100% 0 0' }}
      />
      {/* Shimaki under it, then the gakuzuka strut down to the nuki. */}
      <div className="relative mx-auto h-[clamp(0.7rem,2.2vw,1rem)] w-[92%] bg-torii" />
      <div className="relative mx-auto h-[clamp(1.2rem,4vw,2rem)] w-[clamp(0.6rem,2vw,0.9rem)] bg-torii" />
      <div className="relative mx-auto h-[clamp(0.7rem,2.2vw,1rem)] w-[84%] bg-torii" />
      {/* Hashira: the two pillars, slightly leaning in. */}
      <div className="relative mx-auto -mt-[clamp(2.6rem,8.4vw,4rem)] flex h-[clamp(11rem,40vw,17rem)] w-[70%] justify-between">
        <span className="h-full w-[clamp(0.9rem,3vw,1.4rem)] origin-bottom rotate-[2deg] bg-torii" />
        <span className="h-full w-[clamp(0.9rem,3vw,1.4rem)] origin-bottom -rotate-[2deg] bg-torii" />
      </div>
    </div>
  );
}
