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

/** Plain links to the same page in every language. */
export function LanguageSwitcher({ currentLocale }: { currentLocale: Locale }) {
  const t = useTranslations('switcher');
  const pathname = usePathname();
  return (
    <nav data-language-switcher aria-label={t('label')}>
      {LOCALES.map(({ code, label }) => (
        <a
          key={code}
          href={localizedPath(pathname, code)}
          hrefLang={code}
          aria-current={code === currentLocale ? 'page' : undefined}
          className="inline-block px-2 py-1"
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
