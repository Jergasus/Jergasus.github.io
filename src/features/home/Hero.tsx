import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { SITE_NAME } from '@/content/site';
import { whatsappHref } from '@/content/contact';
import type { Backdrop } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { availabilityLabel, status } from '@/lib/status';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** The first beat: who he is, that he is available, and one way to write. Task 2 designs it. */
export async function Hero({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tStreet, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'hero' }),
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  const availability = availabilityLabel(status, locale, {
    available: t('availability.available'),
    unavailable: t('availability.unavailable'),
  });

  return (
    <section
      id="hero"
      data-stage-stop="hero"
      data-backdrop={backdrop}
      aria-labelledby="hero-heading"
      className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden px-4 pt-28 pb-[calc(var(--dock-h)+2.5rem)] md:px-[7vw] md:pb-[calc(var(--dock-h)+3.5rem)]"
    >
      <div data-ui className="relative max-w-[40rem]">
        <h1
          id="hero-heading"
          tabIndex={-1}
          className="hero-rise font-display text-[clamp(3.5rem,15vw,8rem)] leading-[0.9] font-extrabold tracking-[-0.03em] text-paper"
          style={rise(0)}
        >
          {SITE_NAME}
        </h1>
        <p
          className="hero-rise mt-5 font-display text-[clamp(1.3rem,4.6vw,1.75rem)] leading-tight font-semibold text-paper"
          style={rise(1)}
        >
          {t('lede')}
        </p>
        <p className="hero-rise mt-2 max-w-[34ch] text-[1.0625rem] text-paper-soft" style={rise(2)}>
          {tStreet('studioLine')}
        </p>

        <div className="hero-rise mt-7 flex flex-wrap items-center gap-x-6 gap-y-4" style={rise(3)}>
          <a className="btn btn-torii" href={whatsappHref(tContact('whatsappMessage'))}>
            <WhatsappLogoIcon aria-hidden="true" size={22} weight="bold" />
            {tStreet('whatsappCta')}
          </a>
          <p className="flex items-center gap-2.5 text-[0.95rem] text-paper">
            <span
              aria-hidden="true"
              className={`size-2.5 rounded-full ${status.available ? 'bg-lantern shadow-[0_0_12px_2px_var(--lantern)]' : 'bg-paper-soft'}`}
            />
            {availability}
          </p>
        </div>
      </div>
    </section>
  );
}
