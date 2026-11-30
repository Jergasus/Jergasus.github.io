import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { getProject, type ProjectStatus } from '@/content/projects';
import type { Stall, StopId } from '@/content/stalls';
import type { Locale } from '@/i18n/routing';
import { projectMessageKey } from '@/i18n/project-message-key';
import { localizedPath } from '@/i18n/localized-path';
import { InspectButton } from '@/features/street/InspectButton';
import { StallStill } from './StallStill';

const STATUS_KEY = {
  live: 'statusLive',
  building: 'statusBuilding',
  wip: 'statusWip',
} as const satisfies Record<ProjectStatus, string>;

const STATUS_DOT = {
  live: 'bg-torii',
  building: 'bg-wood',
  wip: 'ring-[1.5px] ring-ink-soft ring-inset',
} as const satisfies Record<ProjectStatus, string>;

/** How many stack entries a stall card shows; the case study has them all. */
const STACK_ON_CARD = 4;

/** One project stall: a lit sign in the street and the stall's card. */
export async function StallSection({ stall, locale }: { stall: Stall; locale: Locale }) {
  const project = stall.project ? getProject(stall.project) : undefined;
  if (!project || !stall.numeral) throw new Error(`Stall "${stall.id}" has no project`);
  const [t, tProject, tCase, tAbout] = await Promise.all([
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: `projects.${projectMessageKey[project.slug]}` }),
    getTranslations({ locale, namespace: 'casePage' }),
    getTranslations({ locale, namespace: 'about' }),
  ]);
  const headingId = `${stall.id}-heading`;
  // Stalls with a screen can be looked at up close (spec §8.3b); the others have nothing more to show.
  const inspectable = stall.screen !== 'none';

  return (
    <StallFrame
      stop={stall.id}
      side={stall.side}
      headingId={headingId}
      stage={<StallSign numeral={stall.numeral} side={stall.side} />}
    >
      <div className="flex items-center justify-between gap-4">
        <span
          aria-hidden="true"
          className="kanji grid size-10 place-items-center rounded-full bg-torii text-[1.35rem] text-ink"
        >
          {stall.numeral}
        </span>
        <p className="flex items-center gap-2 font-text text-[0.875rem] font-bold text-ink-soft">
          <span aria-hidden="true" className={`size-2 rounded-full ${STATUS_DOT[project.status]}`} />
          {t(STATUS_KEY[project.status])}
        </p>
      </div>
      <h2
        id={headingId}
        tabIndex={-1}
        className="mt-1 font-display text-[clamp(2rem,8.5vw,2.75rem)] font-extrabold tracking-[-0.02em] text-ink"
      >
        {project.name}
      </h2>
      <p className="mt-2 text-[1.0625rem] leading-snug text-ink">{tProject('oneLiner')}</p>
      <ul
        aria-label={tAbout('stackLabel')}
        className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.875rem] text-ink-soft"
      >
        {project.stack.slice(0, STACK_ON_CARD).map((tech) => (
          <li key={tech}>{tech}</li>
        ))}
      </ul>
      {(project.liveUrl || project.hasCaseStudy || inspectable) && (
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          {project.liveUrl && (
            <a className="btn btn-ink" href={project.liveUrl} target="_blank" rel="noopener noreferrer">
              {t('visitSite')}
              <span className="sr-only">
                {' '}
                {project.name}, {tCase('newTab')}
              </span>
            </a>
          )}
          {inspectable && <InspectButton id={stall.id} label={t('inspect.open')} name={project.name} />}
          {project.hasCaseStudy && (
            <a
              className="link-quiet inline-flex min-h-11 items-center font-text text-[1.0625rem] font-bold text-ink underline md:min-h-6"
              href={localizedPath(`/work/${project.slug}/`, locale)}
            >
              {t('readCase')}
              <span className="sr-only"> {project.name}</span>
            </a>
          )}
        </div>
      )}
    </StallFrame>
  );
}

/**
 * The shared shape of a stall stop. The section is ~180svh because the 3D
 * camera walks up to the stall during that scroll (spec §8.1). A sticky stage
 * fills the view (the stall, or its sign in the static tier) while the card
 * rides along: pinned to the bottom on phones (above the dock), and beside
 * the stall, on the other side of the street, on wider screens.
 */
export function StallFrame({
  stop,
  side,
  headingId,
  stage,
  pinOnPhones = true,
  children,
}: {
  stop: StopId;
  side: Stall['side'];
  headingId: string;
  stage: ReactNode;
  /** False for a card taller than ~40svh: it scrolls in over the stage instead. */
  pinOnPhones?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={stop}
      data-street-stop={stop}
      aria-labelledby={headingId}
      className="relative isolate min-h-[180svh]"
    >
      <div className="pointer-events-none sticky top-0 h-[100svh] overflow-hidden">
        <StallStill stop={stop} />
        {stage}
      </div>
      <div
        className={`relative -mt-[100svh] flex min-h-[180svh] flex-col justify-end px-4 pb-[calc(var(--dock-h)+1.75rem)] md:justify-start md:px-[7vw] md:pt-[22svh] md:pb-[20svh] ${
          side === 'left' ? 'md:items-end' : 'md:items-start'
        }`}
      >
        <article
          data-card
          className={`paper-card w-full p-5 md:sticky md:top-[22svh] md:bottom-auto md:w-[min(28rem,40vw)] md:p-7 ${
            pinOnPhones ? 'sticky bottom-[calc(var(--dock-h)+1.75rem)]' : ''
          }`}
        >
          {children}
        </article>
      </div>
    </section>
  );
}

/** Strung lanterns across the top of a stall, and its lit numeral sign. */
function StallSign({ numeral, side }: { numeral: string; side: Stall['side'] }) {
  return (
    <div aria-hidden="true" className="static-decor absolute inset-0">
      <LanternString />
      <div
        className={`absolute top-[14svh] w-[clamp(7.5rem,34vw,15rem)] md:top-[18svh] ${
          side === 'left' ? 'left-[8vw] md:left-[14vw]' : 'right-[8vw] md:right-[14vw]'
        }`}
      >
        <div className="lantern-glow absolute top-1/2 left-1/2 aspect-square w-[280%] -translate-x-1/2 -translate-y-1/2" />
        <div className="relative mx-auto flex w-[70%] justify-between px-[12%]">
          <span className="h-[8svh] w-px bg-paper-soft/50" />
          <span className="h-[8svh] w-px bg-paper-soft/50" />
        </div>
        <div className="relative h-2.5 rounded-[2px] bg-wood shadow-[0_2px_0_rgb(0_0_0/0.35)]" />
        <div
          className="relative mx-[7%] grid aspect-[1/1.9] place-items-center border-x-[5px] border-wood"
          style={{
            background:
              'radial-gradient(ellipse at 50% 42%, #fff8e8 0%, #ffe6b4 45%, color-mix(in oklab, var(--lantern) 85%, var(--paper)) 100%)',
            boxShadow: '0 0 60px 6px color-mix(in oklab, var(--lantern) 40%, transparent)',
          }}
        >
          <span className="kanji text-[clamp(4.5rem,21vw,9.5rem)] text-ink">{numeral}</span>
        </div>
        <div className="relative h-2.5 rounded-[2px] bg-wood shadow-[0_2px_0_rgb(0_0_0/0.35)]" />
      </div>
    </div>
  );
}

const STRING_LANTERNS = [8, 22, 36, 50, 64, 78, 92];

/** A wire of small paper lanterns across the top of the view. */
export function LanternString() {
  return (
    <div className="absolute inset-x-0 top-0 h-[16svh]">
      <div className="absolute inset-x-[-10%] -top-[18svh] h-[30svh] rounded-[50%] border-b border-paper-soft/35" />
      {STRING_LANTERNS.map((x, i) => {
        // Hang each lantern on the wire: the lower half of an ellipse centred
        // at -3svh with radii 60% x 15svh, so ~12svh deep in the middle.
        const y = -3 + 15 * Math.sqrt(1 - ((x - 50) / 60) ** 2);
        return (
          <span
            key={x}
            className="absolute h-[clamp(1.6rem,4.2svh,2.4rem)] w-[clamp(1.2rem,3vw,1.9rem)] -translate-x-1/2 rounded-[45%/50%]"
            style={{
              left: `${x}%`,
              top: `${y.toFixed(2)}svh`,
              background: i % 2 ? 'var(--torii)' : 'var(--lantern)',
              boxShadow: `0 0 22px 4px color-mix(in oklab, ${i % 2 ? 'var(--torii)' : 'var(--lantern)'} 45%, transparent)`,
              opacity: 0.9,
            }}
          />
        );
      })}
    </div>
  );
}
