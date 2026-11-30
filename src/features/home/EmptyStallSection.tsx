import { getTranslations } from 'next-intl/server';
import type { Stall } from '@/content/stalls';
import type { Locale } from '@/i18n/routing';
import { LanternString, StallFrame } from './StallSection';

const STEPS = [1, 2, 3] as const;

/** The last stall has its curtain down: it is waiting for your business. */
export async function EmptyStallSection({ stall, locale }: { stall: Stall; locale: Locale }) {
  const [t, tStreet] = await Promise.all([
    getTranslations({ locale, namespace: 'business' }),
    getTranslations({ locale, namespace: 'street' }),
  ]);
  const headingId = `${stall.id}-heading`;

  return (
    <StallFrame
      stop={stall.id}
      side={stall.side}
      headingId={headingId}
      stage={<Noren sign={tStreet('emptySign')} side={stall.side} />}
      pinOnPhones={false}
    >
      <h2
        id={headingId}
        tabIndex={-1}
        className="font-display text-[clamp(1.9rem,8vw,2.6rem)] font-extrabold tracking-[-0.02em] text-ink"
      >
        {t('heading')}
      </h2>
      <p className="mt-2 text-[1.0625rem] leading-snug text-ink">{t('intro')}</p>
      <ol className="mt-4 grid gap-3">
        {STEPS.map((step) => (
          <li key={step} className="grid grid-cols-[1.75rem_1fr] gap-x-2">
            <span
              aria-hidden="true"
              className="font-display text-[1.25rem] leading-[1.2] font-extrabold text-torii"
            >
              {step}
            </span>
            <p className="leading-snug">
              <strong className="font-display text-[1.0625rem] font-bold text-ink">
                {t(`step${step}Label`)}
              </strong>
              <span className="block text-[0.9375rem] text-ink-soft">{t(`step${step}Desc`)}</span>
            </p>
          </li>
        ))}
      </ol>
      <a className="btn btn-torii mt-5" href="#shrine">
        {t('ctaLabel')}
      </a>
    </StallFrame>
  );
}

/** The stall's noren, fully down, with the sign that it is yours. */
function Noren({ sign, side }: { sign: string; side: Stall['side'] }) {
  return (
    <div aria-hidden="true" className="static-decor absolute inset-0">
      <LanternString />
      <div
        className={`absolute top-[13svh] w-[clamp(12rem,62vw,26rem)] md:top-[18svh] ${
          side === 'left' ? 'left-[6vw] md:left-[12vw]' : 'right-[6vw] md:right-[12vw]'
        }`}
      >
        <div className="lantern-glow absolute top-1/2 left-1/2 aspect-square w-[190%] -translate-x-1/2 -translate-y-1/2" />
        <div className="relative -mx-[4%] h-3 rounded-full bg-wood shadow-[0_2px_0_rgb(0_0_0/0.35)]" />
        <div className="relative flex h-[clamp(11rem,30svh,17rem)] gap-[3px]">
          {[0, 1, 2, 3].map((panel) => (
            <span
              key={panel}
              className="flex-1 rounded-b-[3px] bg-torii shadow-[inset_0_-18px_30px_-20px_rgb(0_0_0/0.35)]"
            />
          ))}
          <span className="absolute inset-0 grid place-items-center px-[12%] text-center font-display text-[clamp(2.2rem,10vw,4rem)] leading-[0.9] font-extrabold tracking-[-0.02em] text-ink">
            {sign}
          </span>
        </div>
      </div>
    </div>
  );
}
