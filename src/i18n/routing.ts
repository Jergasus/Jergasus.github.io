import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['es', 'ca', 'en'],
  defaultLocale: 'es',
  localePrefix: 'as-needed',
});

export type Locale = (typeof routing.locales)[number];

/** Each language's page: the site is one page. */
export const HOME = { es: '/', ca: '/ca/', en: '/en/' } as const satisfies Record<Locale, string>;
