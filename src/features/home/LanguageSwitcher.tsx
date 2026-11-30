'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { localizedPath } from '@/i18n/localized-path';
import type { Locale } from '@/i18n/routing';

const LOCALES: { code: Locale; label: string }[] = [
  { code: 'es', label: 'ES' },
  { code: 'ca', label: 'CA' },
  { code: 'en', label: 'EN' },
];

/** Plain links to the same page in every language; the current one is lit. */
export function LanguageSwitcher({ currentLocale }: { currentLocale: Locale }) {
  const t = useTranslations('switcher');
  const pathname = usePathname();
  return (
    <nav data-language-switcher aria-label={t('label')}>
      <ul className="flex items-center gap-1 rounded-full bg-night/70 p-1 backdrop-blur-sm ring-1 ring-paper/15">
        {LOCALES.map(({ code, label }) => {
          const current = code === currentLocale;
          return (
            <li key={code}>
              <a
                href={localizedPath(pathname, code)}
                hrefLang={code}
                lang={code}
                aria-current={current ? 'page' : undefined}
                className={`grid h-9 min-w-11 place-items-center rounded-full px-2.5 font-display text-sm font-semibold no-underline transition-colors ${
                  current ? 'bg-paper text-ink' : 'text-paper-soft hover:text-paper'
                }`}
              >
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
