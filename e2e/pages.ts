// Every page the static export ships: three home pages, the work list and
// five case pages per locale. Spanish lives at the root, Catalan and English under a prefix.
const PREFIXES = ['', '/ca', '/en'] as const;
const CASE_SLUGS = ['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai', 'rally-voley'] as const;

export const HOME_PAGES = PREFIXES.map((prefix) => `${prefix}/`);

export const CASE_PAGES = PREFIXES.flatMap((prefix) =>
  CASE_SLUGS.map((slug) => `${prefix}/work/${slug}/`),
);

/** The work list (every project): its slug is localized. */
export const WORK_PAGES = ['/trabajos/', '/ca/treballs/', '/en/work/'];

export const ALL_PAGES = [...HOME_PAGES, ...WORK_PAGES, ...CASE_PAGES];

/**
 * A few case pages: enough to keep the layout and a11y gates meaningful. One product
 * page per locale, plus a business page in each (Le Tigre Cakes is plum, Los 3 Toboganes
 * terracotta), so both palettes are scanned.
 */
export const SAMPLE_CASE_PAGES = [
  '/work/questday/',
  '/ca/work/sakurai/',
  '/en/work/rally-voley/',
  '/work/le-tigre-cakes/',
  '/ca/work/los-3-toboganes/',
  '/en/work/le-tigre-cakes/',
];

export const SAMPLE_PAGES = [...HOME_PAGES, ...WORK_PAGES, ...SAMPLE_CASE_PAGES];
