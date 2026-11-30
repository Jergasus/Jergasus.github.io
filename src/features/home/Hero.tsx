import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { SITE_NAME } from '@/content/site';
import { whatsappHref } from '@/content/contact';
import { stalls } from '@/content/stalls';
import type { Locale } from '@/i18n/routing';
import { availabilityLabel, status } from '@/lib/status';
import { StallStill } from './StallStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** The entrance of the street: who he is, that he is available, and one way to write. */
export async function Hero({ locale }: { locale: Locale }) {
  const [t, tStreet, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'hero' }),
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  const availability = availabilityLabel(status, locale, {
    available: t('availability.available'),
    unavailable: t('availability.unavailable'),
  });
  const [first, last] = SITE_NAME.split(' ');

  return (
    <section
      id="entrance"
      data-street-stop="entrance"
      aria-labelledby="entrance-heading"
      className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden px-4 pt-28 pb-[calc(var(--dock-h)+2.5rem)] md:px-[7vw] md:pb-[calc(var(--dock-h)+3.5rem)]"
    >
      <StallStill stop="entrance" />
      <HeroLantern />

      {/* data-ui: the hero copy is page, not street (a click here never picks the stall behind it). */}
      <div data-ui className="relative max-w-[40rem]">
        <h1
          id="entrance-heading"
          tabIndex={-1}
          className="hero-rise font-display text-[clamp(4rem,19vw,10rem)] leading-[0.86] font-extrabold tracking-[-0.03em] text-paper"
          style={rise(0)}
        >
          <span className="block">{first}</span> <span className="block">{last}</span>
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

      <a
        href={`#${stalls[0].id}`}
        className="hero-rise link-quiet relative mt-12 inline-flex w-fit items-center gap-3 text-[0.95rem] text-paper-soft no-underline md:mt-16"
        style={rise(4)}
      >
        <span aria-hidden="true" className="h-px w-10 bg-lantern" />
        {tStreet('scrollHint')}
      </a>
    </section>
  );
}

/**
 * A festival chōchin with 祭, hanging over the entrance. Drawn in CSS for the
 * static tier; the 3D street replaces it (`static-decor`).
 */
function HeroLantern() {
  return (
    <div
      aria-hidden="true"
      className="static-decor pointer-events-none absolute top-0 right-[6vw] -z-10 w-[clamp(8.5rem,34vw,19rem)] md:right-[12vw]"
    >
      <div className="lantern-light">
        <div className="lantern-glow absolute top-[18%] left-1/2 aspect-square w-[260%] -translate-x-1/2" />
        <div className="lantern-sway relative">
          <div className="mx-auto h-[clamp(3rem,10svh,6.5rem)] w-px md:h-[18svh] bg-paper-soft/60" />
          <div className="relative mx-auto h-[0.55em] w-[52%] rounded-[3px] bg-ink shadow-[inset_0_1px_0_color-mix(in_oklab,var(--lantern)_55%,transparent)]" />
          <div
            className="relative mx-auto -my-[0.2em] grid aspect-[1/1.18] w-full place-items-center rounded-[46%/50%] shadow-[0_0_70px_10px_color-mix(in_oklab,var(--lantern)_45%,transparent)]"
            style={{
              background:
                'repeating-linear-gradient(to bottom, transparent 0 9%, rgb(150 70 20 / 0.16) 9% 9.8%), radial-gradient(ellipse at 50% 46%, #fff8e8 0%, #ffe2a6 38%, var(--lantern) 72%, #d9792b 100%)',
            }}
          >
            <span className="kanji text-[clamp(3.6rem,15vw,8rem)] text-torii mix-blend-multiply">祭</span>
          </div>
          <div className="relative mx-auto h-[0.55em] w-[52%] rounded-[3px] bg-ink shadow-[inset_0_1px_0_color-mix(in_oklab,var(--lantern)_55%,transparent)]" />
          <div className="mx-auto h-8 w-1 rounded-b-full bg-torii/80" />
        </div>
      </div>
    </div>
  );
}
