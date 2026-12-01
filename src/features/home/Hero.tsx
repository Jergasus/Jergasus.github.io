import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import { WhatsappLogoIcon } from '@phosphor-icons/react/ssr';
import { whatsappHref } from '@/content/contact';
import { DRESSINGS } from '@/content/dressings';
import type { Backdrop } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { SignLoader } from '@/features/stage/SignLoader';
import { hi } from './rich';
import { StageStill } from './StageStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/**
 * The first beat: the shop closed at night, and the offer in one statement.
 * The h1 carries his name (the kicker) and the statement; one WhatsApp action.
 */
export async function Hero({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tHome, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.hero' }),
    getTranslations({ locale, namespace: 'home' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);

  return (
    <section
      id="hero"
      data-stage-stop="hero"
      data-backdrop={backdrop}
      aria-labelledby="hero-heading"
      className="stop stop--hero"
    >
      <StageStill id="hero" locale={locale} priority />
      {/* Where the shop will stand: its sign flickers on while the 3D loads (CSS shows it only then). */}
      <SignLoader text={DRESSINGS.neutral.sign.text[locale]} />
      <div data-ui className="hero__copy">
        <h1 id="hero-heading" tabIndex={-1}>
          <span className="kicker hero-rise" style={rise(0)}>
            {t('kicker')}
          </span>
          <span className="statement hero-rise" style={rise(1)}>
            {t.rich('statement', { hi })}
          </span>
        </h1>
        <p className="lede hero-rise" style={rise(2)}>
          {t('sub')}
        </p>
        <a className="btn btn-wa hero__cta hero-rise" style={rise(3)} href={whatsappHref(tContact('whatsappMessage'))}>
          <WhatsappLogoIcon aria-hidden="true" size={22} weight="bold" />
          {tHome('whatsappCta')}
        </a>
      </div>
      <p aria-hidden="true" className="scroll-hint">
        {tHome('scrollHint')}
      </p>
    </section>
  );
}
