'use client';

import { usePathname } from 'next/navigation';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';

const LOCALES: { code: Locale; label: string }[] = [
  { code: 'es', label: 'ES' },
  { code: 'ca', label: 'CA' },
  { code: 'en', label: 'EN' },
];

/**
 * Plain links to the same page in every language; the current one is lit.
 * `embedded`: inside another navigation (the plaza's footer bar), it is a list
 * there, not a landmark of its own (the page's switcher stays the one landmark).
 * `label` names that landmark (messages `switcher.label`, from the server).
 */
export function LanguageSwitcher({ currentLocale, label, embedded = false }: { currentLocale: Locale; label?: string; embedded?: boolean }) {
  const pathname = usePathname();
  const Root = embedded ? 'div' : 'nav';
  return (
    <Root data-language-switcher={embedded ? undefined : ''} aria-label={embedded ? undefined : label}>
      {/* (in the plaza's bar, on the bar's own ink: no backdrop blur of the live canvas under it every frame) */}
      <ul className={`${embedded ? 'bg-[var(--chrome)] shadow-[inset_0_0_0_1px_var(--chrome-line)]' : 'glass'} flex w-max items-center gap-1 rounded-full p-1`}>
        {LOCALES.map(({ code, label }) => {
          const current = code === currentLocale;
          return (
            <li key={code}>
              <a
                href={localizedPath(pathname, code)}
                hrefLang={code}
                lang={code}
                aria-current={current ? 'page' : undefined}
                className={`grid place-items-center rounded-full font-text text-sm font-bold no-underline transition-colors ${embedded ? 'h-11 min-w-11 px-1' : 'h-9 min-w-11 px-2.5'} ${
                  current ? 'bg-paper text-ink' : 'text-white/80 hover:text-white'
                }`}
              >
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </Root>
  );
}
