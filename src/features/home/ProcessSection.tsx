import type { CSSProperties } from 'react';
import { getTranslations } from 'next-intl/server';
import type { Backdrop } from '@/content/showcase';
import type { Locale } from '@/i18n/routing';
import { hi } from './rich';
import { StageStill } from './StageStill';

const rise = (i: number) => ({ '--i': i }) as CSSProperties;
const STEPS = [1, 2, 3] as const;

/**
 * How the work is done, while the shop comes apart in layers: three real
 * steps in order (business.step*), so the numerals carry meaning.
 */
export async function ProcessSection({ locale, backdrop }: { locale: Locale; backdrop: Backdrop }) {
  const [t, tBusiness] = await Promise.all([
    getTranslations({ locale, namespace: 'showcase.process' }),
    getTranslations({ locale, namespace: 'business' }),
  ]);
  return (
    <section
      id="process"
      data-stage-stop="process"
      data-backdrop={backdrop}
      aria-labelledby="process-heading"
      className="stop stop--process"
    >
      <div data-ui>
        <h2 id="process-heading" tabIndex={-1} className="statement max-w-[14ch]" data-rise style={rise(0)}>
          {t.rich('statement', { hi })}
        </h2>
      </div>
      {/*
       * Where the exploded shop floats: the still, or the live shop. The beat plays over this box
       * (Director.tsx): the whole section on a wide screen, the box above the steps on a phone,
       * so the shop has left before the steps scroll over it.
       */}
      <div className="process__stage" data-stage-span>
        <StageStill id="process" locale={locale} />
      </div>
      <ol className="process__steps">
        {STEPS.map((n) => (
          <li key={n} className="process__step" data-rise style={rise(n)}>
            <span className="process__num" aria-hidden="true">
              {String(n).padStart(2, '0')}
            </span>
            <h3>{tBusiness(`step${n}Label`)}</h3>
            <p>{tBusiness(`step${n}Desc`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
