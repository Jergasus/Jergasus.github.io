import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { SITE_URL } from '@/content/site';

const HOME_PAGES = [
  { url: '/', locale: 'es' },
  { url: '/ca/', locale: 'ca' },
  { url: '/en/', locale: 'en' },
];

const CASE_SLUGS = ['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai', 'rally-voley'] as const;
const LOCALES = [
  { prefix: '', locale: 'es' },
  { prefix: '/ca', locale: 'ca' },
  { prefix: '/en', locale: 'en' },
] as const;

// ── Helpers ───────────────────────────────────────────────────────────────────

function getMeta(page: import('@playwright/test').Page, selector: string, attr: string) {
  return page.evaluate(
    ([s, a]) => document.querySelector(s)?.getAttribute(a) ?? '',
    [selector, attr] as const,
  );
}

// ── Home pages ────────────────────────────────────────────────────────────────

test('each home page has non-empty title, description, canonical and og:image', async ({
  page,
}) => {
  for (const { url } of HOME_PAGES) {
    await page.goto(url);

    const title = await page.title();
    const description = await getMeta(page, 'meta[name="description"]', 'content');
    const canonical = await getMeta(page, 'link[rel="canonical"]', 'href');
    const ogImage = await getMeta(page, 'meta[property="og:image"]', 'content');

    expect(title.length, `title on ${url}`).toBeGreaterThan(0);
    expect(description.length, `description on ${url}`).toBeGreaterThan(0);
    expect(canonical.length, `canonical on ${url}`).toBeGreaterThan(0);
    expect(ogImage.length, `og:image on ${url}`).toBeGreaterThan(0);
  }
});

test('home page titles and descriptions are unique across locales', async ({ page }) => {
  const titles: string[] = [];
  const descs: string[] = [];

  for (const { url } of HOME_PAGES) {
    await page.goto(url);
    titles.push(await page.title());
    descs.push(await getMeta(page, 'meta[name="description"]', 'content'));
  }

  const uniqueTitles = new Set(titles);
  const uniqueDescs = new Set(descs);
  expect(uniqueTitles.size, `titles must be unique: ${JSON.stringify(titles)}`).toBe(
    HOME_PAGES.length,
  );
  expect(uniqueDescs.size, `descriptions must be unique: ${JSON.stringify(descs)}`).toBe(
    HOME_PAGES.length,
  );
});

// ── Case pages ────────────────────────────────────────────────────────────────

test('each case page has non-empty title, description, canonical and og:image', async ({
  page,
}) => {
  for (const { prefix } of LOCALES) {
    for (const slug of CASE_SLUGS) {
      const url = `${prefix}/work/${slug}/`;
      await page.goto(url);

      const title = await page.title();
      const description = await getMeta(page, 'meta[name="description"]', 'content');
      const canonical = await getMeta(page, 'link[rel="canonical"]', 'href');
      const ogImage = await getMeta(page, 'meta[property="og:image"]', 'content');

      expect(title.length, `title on ${url}`).toBeGreaterThan(0);
      expect(description.length, `description on ${url}`).toBeGreaterThan(0);
      expect(canonical.length, `canonical on ${url}`).toBeGreaterThan(0);
      expect(ogImage.length, `og:image on ${url}`).toBeGreaterThan(0);
    }
  }
});

test('case page titles and descriptions are unique across all 15 pages', async ({ page }) => {
  const titles: string[] = [];
  const descs: string[] = [];

  for (const { prefix } of LOCALES) {
    for (const slug of CASE_SLUGS) {
      await page.goto(`${prefix}/work/${slug}/`);
      titles.push(await page.title());
      descs.push(await getMeta(page, 'meta[name="description"]', 'content'));
    }
  }

  const total = LOCALES.length * CASE_SLUGS.length; // 15

  const uniqueTitles = new Set(titles);
  expect(uniqueTitles.size, `titles must be unique: ${JSON.stringify(titles)}`).toBe(total);

  const uniqueDescs = new Set(descs);
  expect(uniqueDescs.size, `descriptions must be unique: ${JSON.stringify(descs)}`).toBe(total);
});

// ── sitemap.xml ───────────────────────────────────────────────────────────────

test('sitemap.xml lists every home, the work list and every case page in 3 locales', async ({ page }) => {
  const response = await page.goto('/sitemap.xml');
  expect(response!.status()).toBe(200);
  const content = await response!.text();

  // 3 home URLs
  expect(content).toContain(`${SITE_URL}/`);
  expect(content).toContain(`${SITE_URL}/ca/`);
  expect(content).toContain(`${SITE_URL}/en/`);

  // Every case page (slugs × 3 locales)
  for (const slug of CASE_SLUGS) {
    expect(content).toContain(`${SITE_URL}/work/${slug}/`);
    expect(content).toContain(`${SITE_URL}/ca/work/${slug}/`);
    expect(content).toContain(`${SITE_URL}/en/work/${slug}/`);
  }

  // The work list, at its localized slug
  for (const path of ['/trabajos/', '/ca/treballs/', '/en/work/']) expect(content).toContain(`${SITE_URL}${path}`);

  // Exactly slugs × 3 + 3 homes + 3 work lists <loc> entries
  const locs = content.match(/<loc>/g) ?? [];
  expect(locs.length, 'sitemap <loc> entries').toBe(CASE_SLUGS.length * 3 + 3 + 3);
});

// ── robots.txt ────────────────────────────────────────────────────────────────

test('robots.txt allows all and references sitemap', async ({ page }) => {
  const response = await page.goto('/robots.txt');
  expect(response!.status()).toBe(200);
  const content = await response!.text();
  // Next.js serialises as "User-Agent" (title-case); robots.txt is case-insensitive.
  expect(content.toLowerCase()).toContain('user-agent: *');
  expect(content.toLowerCase()).toContain('allow: /');
  expect(content).toContain(`${SITE_URL}/sitemap.xml`);
});

// ── 404 ───────────────────────────────────────────────────────────────────────

test('out/404.html exists and contains Spanish text', () => {
  const filePath = join(process.cwd(), 'out', '404.html');
  expect(existsSync(filePath), 'out/404.html must exist after build').toBe(true);
  const content = readFileSync(filePath, 'utf8');
  // Must contain at least one Spanish indicator
  expect(content).toMatch(/p[áa]gina|no encontr|inicio|volver|404/i);
  // One document, not a page nested inside a default root layout.
  expect(content.match(/<html[\s>]/g) ?? []).toHaveLength(1);
  expect(content.match(/<body[\s>]/g) ?? []).toHaveLength(1);
  expect(content).toMatch(/<html[^>]*\slang="es"/);
});

test('the 404 page has a way home and loads nothing from third parties', async ({
  page,
  baseURL,
}) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  const response = await page.goto('/no-existe/', { waitUntil: 'networkidle' });
  expect(response!.status()).toBe(404);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No se encuentra la página');
  await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');

  const origin = new URL(baseURL!).origin;
  expect(urls.filter((url) => new URL(url).origin !== origin)).toEqual([]);
});

// ── Open Graph ────────────────────────────────────────────────────────────────

async function openGraph(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const tags: Record<string, string[]> = {};
    for (const meta of document.querySelectorAll('meta[property^="og:"]')) {
      const property = meta.getAttribute('property')!;
      (tags[property] ??= []).push(meta.getAttribute('content') ?? '');
    }
    return tags;
  });
}

test('home pages carry url, type, locale and site name in Open Graph', async ({ page }) => {
  const expected = [
    { url: '/', locale: 'es_ES', alternates: ['ca_ES', 'en_GB'] },
    { url: '/en/', locale: 'en_GB', alternates: ['ca_ES', 'es_ES'] },
  ];
  for (const { url, locale, alternates } of expected) {
    await page.goto(url);
    const og = await openGraph(page);
    expect(og['og:url'], url).toEqual([`${SITE_URL}${url}`]);
    expect(og['og:type'], url).toEqual(['website']);
    expect(og['og:locale'], url).toEqual([locale]);
    expect([...(og['og:locale:alternate'] ?? [])].sort(), url).toEqual(alternates);
    expect(og['og:site_name'], url).toEqual(['Jesús García']);
  }
});

test('case pages are Open Graph articles at their own url', async ({ page }) => {
  await page.goto('/ca/work/sakurai/');
  const og = await openGraph(page);
  expect(og['og:url']).toEqual([`${SITE_URL}/ca/work/sakurai/`]);
  expect(og['og:type']).toEqual(['article']);
  expect(og['og:locale']).toEqual(['ca_ES']);
  expect([...(og['og:locale:alternate'] ?? [])].sort()).toEqual(['en_GB', 'es_ES']);
  expect(og['og:site_name']).toEqual(['Jesús García']);
  expect(og['og:image']).toEqual([`${SITE_URL}/og/ca.png`]);
});

test('each locale share card is served as a PNG', async ({ request }) => {
  for (const { locale } of LOCALES) {
    const response = await request.get(`/og/${locale}.png`);
    expect(response.status(), locale).toBe(200);
    expect(response.headers()['content-type'], locale).toContain('image/png');
  }
});

// ── JSON-LD ───────────────────────────────────────────────────────────────────

const GITHUB = 'https://github.com/Jergasus';
const LINKEDIN = 'linkedin.com/in/';
const INSTAGRAM = 'https://www.instagram.com/_.jergasus._/';

async function jsonLd(page: import('@playwright/test').Page) {
  const blocks = await page.evaluate(() =>
    [...document.querySelectorAll('script[type="application/ld+json"]')].map((node) => node.textContent ?? ''),
  );
  return blocks.map((block) => JSON.parse(block) as Record<string, unknown> & { sameAs?: string[] });
}

test('each home page carries a Person with his profiles', async ({ page }) => {
  for (const { url } of HOME_PAGES) {
    await page.goto(url);
    const blocks = await jsonLd(page);
    expect(blocks, url).toHaveLength(1);
    const [person] = blocks;
    expect(person['@type'], url).toBe('Person');
    expect(person.name, url).toBe('Jesús García');
    expect(person.url, url).toBe(SITE_URL);
    expect(String(person.jobTitle).length, url).toBeGreaterThan(0);
    expect(person.sameAs, url).toHaveLength(3);
    expect(person.sameAs![0], url).toBe(GITHUB);
    expect(person.sameAs![1], url).toContain(LINKEDIN);
    expect(person.sameAs![2], url).toBe(INSTAGRAM);
  }
});

test('each case page carries a CreativeWork authored by the Person', async ({ page }) => {
  await page.goto('/en/work/questday/');
  let [work] = await jsonLd(page);
  expect(work['@type']).toBe('CreativeWork');
  expect(work.name).toBe('QuestDay');
  expect(work.url).toBe('https://playquestday.com');
  expect((work.author as { '@type': string; name: string }).name).toBe('Jesús García');
  expect((work.author as { '@type': string })['@type']).toBe('Person');

  // No live site yet: the url is the case page itself.
  await page.goto('/ca/work/rally-voley/');
  [work] = await jsonLd(page);
  expect(work.url).toBe(`${SITE_URL}/ca/work/rally-voley/`);
});
