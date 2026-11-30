import { getTranslations } from 'next-intl/server';
import { getProject } from '@/content/projects';
import { stalls, type StopId } from '@/content/stalls';
import type { Locale } from '@/i18n/routing';

type Entry = { stop: StopId; name: string; mark: string | null };

/**
 * The street's index (spec §8.1): 一 二 三 四 五, the empty stall and 祭 for
 * the shrine. Plain in-page links, so it works with no JavaScript;
 * HeadingFocus moves focus to the stop's heading after the jump.
 */
export async function StallIndex({ locale }: { locale: Locale }) {
  const [t, tContact] = await Promise.all([
    getTranslations({ locale, namespace: 'street' }),
    getTranslations({ locale, namespace: 'contact' }),
  ]);
  const entries: Entry[] = [
    ...stalls.map((stall) => ({
      stop: stall.id,
      name: stall.project ? (getProject(stall.project)?.name ?? stall.id) : t('emptySign'),
      mark: stall.numeral,
    })),
    { stop: 'shrine', name: tContact('heading'), mark: '祭' },
  ];

  return (
    <nav data-stall-index aria-label={t('indexLabel')}>
      <ol className="flex items-center gap-0.5 rounded-full bg-night/80 p-1 ring-1 ring-paper/15 backdrop-blur-md">
        {entries.map(({ stop, name, mark }) => (
          <li key={stop} className="group relative">
            <a
              href={`#${stop}`}
              className="grid size-9 place-items-center rounded-full text-paper no-underline transition-colors hover:bg-paper/10 md:size-10"
            >
              {mark ? (
                <span className="kanji text-[1.2rem] md:text-[1.35rem]">{mark}</span>
              ) : (
                <span className="size-[1.05rem] rounded-[3px] border-[1.5px] border-dashed border-lantern" />
              )}
              <span className="sr-only">{name}</span>
            </a>
            {/* Names the stall on hover or keyboard focus (not read twice). */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-full left-1/2 mb-3 -translate-x-1/2 rounded-full bg-paper px-3 py-1.5 font-display text-[0.875rem] font-semibold whitespace-nowrap text-ink opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(pointer:coarse)]:hidden"
            >
              {t('approach', { name })}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
