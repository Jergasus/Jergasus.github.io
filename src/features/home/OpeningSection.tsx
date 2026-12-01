import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import type { Backdrop } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { hi } from './rich';
import { StageStill } from './StageStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;

/** The shutter goes up and the lights come on: what he does, in one line. */
export async function OpeningSection({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tHome] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.opening' }),
    getTranslations({ locale, namespace: 'home' }),
  ]);
  return (
    <section
      id="opening"
      data-stage-stop="opening"
      data-backdrop={backdrop}
      aria-labelledby="opening-heading"
      className="stop stop--opening"
    >
      <StageStill id="opening" locale={locale} />
      <div data-ui className="opening__copy">
        <h2 id="opening-heading" tabIndex={-1} className="statement" data-rise style={rise(0)}>
          {t.rich('statement', { hi })}
        </h2>
        <p className="lede" data-rise style={rise(1)}>
          {tHome('studioLine')}
        </p>
      </div>
    </section>
  );
}
