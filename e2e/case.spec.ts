import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { projects } from '@/content/projects';
import { expect, test } from './fixtures';

// Expected copy comes from the committed message files (read with fs, as in
// contact.spec.ts), so the assertions follow the copy instead of retyping it.
const readJson = <T>(path: string): T =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as T;

type CaseCopy = {
  title: string;
  summary: string;
  problem: string;
  built: string;
  decisions: { title: string; body: string }[];
  stackNote: string;
};
type Messages = {
  casePage: Record<'problem' | 'built' | 'decisions' | 'stack', string>;
  caseStudies: Record<'leTigre' | 'los3Toboganes' | 'questday' | 'sakurai' | 'rallyVoley', CaseCopy>;
};
const es = readJson<Messages>('../messages/es.json');
const en = readJson<Messages>('../messages/en.json');

const LOCALES = [
  { locale: 'es', prefix: '' },
  { locale: 'ca', prefix: '/ca' },
  { locale: 'en', prefix: '/en' },
];
const CASES = [
  { slug: 'le-tigre-cakes', name: 'Le Tigre Cakes' },
  { slug: 'los-3-toboganes', name: 'Los Tres Toboganes' },
  { slug: 'questday', name: 'QuestDay' },
  { slug: 'sakurai', name: 'SakurAI' },
  { slug: 'rally-voley', name: 'Rally Voley' },
] as const;
const VISIT = /visit|visita|visitar/i;

const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const study = (page: Page) => page.getByRole('main');

// Task 1 contract: these three pages render their h1.
test('questday, sakurai and rally-voley render their h1', async ({ page }) => {
  for (const [path, name] of [
    ['/work/questday/', 'QuestDay'],
    ['/ca/work/sakurai/', 'SakurAI'],
    ['/en/work/rally-voley/', 'Rally Voley'],
  ]) {
    await page.goto(path);
    await expect(h1(page), path).toHaveText(name);
  }
});

test('three case pages in three locales', async ({ page }) => {
  for (const { locale, prefix } of LOCALES) {
    for (const { slug, name } of CASES) {
      const url = `${prefix}/work/${slug}/`;
      const response = await page.goto(url);
      expect(response!.status(), url).toBe(200);
      await expect(page.locator('html'), url).toHaveAttribute('lang', locale);
      await expect(h1(page), url).toHaveCount(1);
      await expect(h1(page), url).toHaveText(name);
    }
  }
});

test('case pages are plain HTML: no canvas, no stage', async ({ page }) => {
  for (const { prefix } of LOCALES) {
    for (const { slug } of CASES) {
      await page.goto(`${prefix}/work/${slug}/`);
      await expect(page.locator('canvas'), `${prefix}/${slug}`).toHaveCount(0);
      await expect(page.locator('html'), `${prefix}/${slug}`).not.toHaveAttribute('data-stage', /.+/);
    }
  }
});

// A client's case sits on its colour block; a product's in its own world (case-worlds.spec.ts).
test('a case page sits on its colour block and keeps a way home and the WhatsApp pill', async ({ page }) => {
  for (const [slug, backdrop] of [
    ['le-tigre-cakes', 'plum'],
    ['los-3-toboganes', 'terracotta'],
  ] as const) {
    await page.goto(`/work/${slug}/`);
    await expect(page.getByRole('main'), slug).toHaveAttribute('data-backdrop', backdrop);
  }
  for (const slug of ['questday', 'sakurai', 'rally-voley']) {
    await page.goto(`/work/${slug}/`);
    await expect(page.getByRole('main'), slug).toHaveAttribute('data-world', slug);
  }
  await page.goto('/en/work/le-tigre-cakes/');
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to the plaza' }).first()).toHaveAttribute('href', '/en/#plaza');
  await expect(page.locator('[data-whatsapp-pill]')).toHaveAttribute('href', /^https:\/\/wa\.me\//);
});

test('a case page links to its neighbours', async ({ page }) => {
  await page.goto('/work/questday/');
  const more = page.getByRole('navigation', { name: 'Otros proyectos' });
  await expect(more.locator('a[href="/work/los-3-toboganes/"]')).toHaveCount(1);
  await expect(more.locator('a[href="/work/sakurai/"]')).toHaveCount(1);
});

// The way home is named once: the top link goes home. The last card is "all projects", one place everywhere (Task 6d,
// item 12): the work list, named as the plaza's bar names it.
test('a case page names its way home once, and "all projects" is the work list', async ({ page }) => {
  for (const { prefix } of LOCALES) {
    await page.goto(`${prefix}/work/le-tigre-cakes/`);
    const back = page.getByRole('main').locator('a.case-back');
    const label = (await back.innerText()).trim();
    await expect(page.getByRole('link', { name: label, exact: true }), prefix).toHaveCount(1);
    await expect(page.getByText(label, { exact: true }), prefix).toHaveCount(1);
    const all = page.locator('.case-more__link').last();
    const works = { '': '/trabajos/', '/ca': '/ca/treballs/', '/en': '/en/work/' }[prefix]!;
    await expect(all, prefix).toHaveAttribute('href', works);
    const workName = { '': 'Trabajos', '/ca': 'Treballs', '/en': 'Work' }[prefix]!;
    await expect(all.locator('.case-more__name'), prefix).toHaveText(workName);
    await expect(all, prefix).toHaveAccessibleName(workName);
  }
});

// Task 6d fix round 1 (item 12): "all projects" has one name everywhere it is linked: the plaza's bar and list, the
// calm page's stalls, the footer, the case pages' foot. Every link to the work list is named as the list is titled.
test('every link to the work list has one name, the list\'s own, in each locale', async ({ page }) => {
  for (const { prefix } of LOCALES) {
    const works = { '': '/trabajos/', '/ca': '/ca/treballs/', '/en': '/en/work/' }[prefix]!;
    for (const path of [`${prefix}/`, `${prefix}/work/questday/`]) {
      await page.goto(path);
      const title = await page.request.get(works).then(async (r) => (/<h1[^>]*>([^<]+)</.exec(await r.text()) ?? [])[1]);
      const names = await page.locator(`a[href="${works}"]`).evaluateAll((els) => els.map((e) => {
        const c = e.cloneNode(true) as HTMLElement;
        c.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
        return (e.getAttribute('aria-label') ?? c.textContent ?? '').replace(/\s+/g, ' ').trim();
      }));
      expect(names.length, path).toBeGreaterThan(0);
      expect(new Set(names), path).toEqual(new Set([title]));
    }
  }
});

// At 375 the floating WhatsApp pill sits on the case page's own colour, ringed in it, so it reads as a layer over the picture.
test.describe('375 x 667', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test('the WhatsApp pill is ringed in the page colour', async ({ page }) => {
    await page.goto('/work/le-tigre-cakes/');
    const pill = page.locator('[data-whatsapp-pill]');
    const ring = await pill.evaluate((el) => getComputedStyle(el).boxShadow);
    const bd = await page.getByRole('main').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(ring).toContain(`${bd} 0px 0px 0px 4px`);
  });
});

test('los tres toboganes tells its case in every language', async ({ page }) => {
  for (const { prefix } of LOCALES) {
    await page.goto(`${prefix}/work/los-3-toboganes/`);
    const main = study(page);
    await expect(main.getByRole('heading', { level: 3 })).toHaveCount(4);
    await expect(main.getByRole('link', { name: VISIT })).toHaveAttribute('href', 'https://los-3-toboganes.vercel.app');
    // The site's own first screen: on a desktop, and on a phone standing in front of it.
    await expect(main.getByRole('img')).toHaveCount(2);
  }
});

test('yokaido has no page', async ({ page }) => {
  const response = await page.goto('/work/yokaido/');
  expect(response!.status()).toBe(404);
});

test('live links', async ({ page }) => {
  for (const { url, href } of [
    { url: '/work/questday/', href: 'https://playquestday.com' },
    { url: '/en/work/sakurai/', href: 'https://www.getsakurai.com' },
  ] as const) {
    await page.goto(url);
    const visit = study(page).getByRole('link', { name: VISIT });
    await expect(visit).toHaveAttribute('href', href);
    await expect(visit).toHaveAttribute('target', '_blank');
    await expect(visit).toHaveAttribute('rel', /noopener/);
  }

  // No public URL yet, so no "visit" link in any language.
  for (const { prefix } of LOCALES) {
    await page.goto(`${prefix}/work/rally-voley/`);
    await expect(h1(page)).toHaveText('Rally Voley');
    await expect(study(page).getByRole('link', { name: VISIT })).toHaveCount(0);
  }
});

test('case page shows problem, build, decisions and stack', async ({ page }) => {
  await page.goto('/work/questday/');
  const copy = es.caseStudies.questday;
  const main = study(page);

  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    es.casePage.problem,
    es.casePage.built,
    es.casePage.decisions,
    es.casePage.stack,
  ]);
  await expect(main.getByText(copy.summary)).toBeVisible();
  await expect(main.getByText(copy.problem)).toBeVisible();
  await expect(main.getByText(copy.built)).toBeVisible();
  await expect(main.getByRole('heading', { level: 3 })).toHaveText(
    copy.decisions.map((decision) => decision.title),
  );
  await expect(main.getByText(copy.stackNote)).toBeVisible();

  const stack = main.getByRole('list', { name: es.casePage.stack });
  await expect(stack.getByRole('listitem')).toHaveText(
    projects.find((p) => p.slug === 'questday')!.stack,
  );

  // The product's own screens, each with a real description: the board leads the hero.
  const image = main.locator('[data-world-hero] [data-shot-device="desktop"] img');
  await expect(image).toHaveAttribute('src', '/cases/questday/board-desktop.es-600.webp');
  await expect(image).toHaveAttribute('alt', /QuestDay/);
  await expect(main.getByRole('img')).toHaveCount(4);
});

test('case pages carry their own title, canonical and alternates', async ({ page, baseURL }) => {
  await page.goto('/en/work/sakurai/');
  expect(await page.title()).toContain(en.caseStudies.sakurai.title);

  const href = (selector: string) =>
    page.evaluate((s) => document.querySelector(s)?.getAttribute('href') ?? null, selector);
  const pathOf = async (selector: string) => {
    const value = await href(selector);
    expect(value, selector).not.toBeNull();
    return new URL(value!, baseURL!).pathname;
  };

  expect(await pathOf('link[rel="canonical"]')).toBe('/en/work/sakurai/');
  expect(await pathOf('link[rel="alternate"][hreflang="es"]')).toBe('/work/sakurai/');
  expect(await pathOf('link[rel="alternate"][hreflang="ca"]')).toBe('/ca/work/sakurai/');
  expect(await pathOf('link[rel="alternate"][hreflang="en"]')).toBe('/en/work/sakurai/');
  expect(await pathOf('link[rel="alternate"][hreflang="x-default"]')).toBe('/work/sakurai/');
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('case content is visible', async ({ page }) => {
    await page.goto('/work/sakurai/');
    const copy = es.caseStudies.sakurai;
    const main = study(page);
    await expect(h1(page)).toBeVisible();
    await expect(main.getByText(copy.problem)).toBeVisible();
    await expect(main.getByText(copy.decisions[0].body)).toBeVisible();
  });

  test('the live link stays', async ({ page }) => {
    await page.goto('/work/questday/');
    await expect(study(page).getByRole('link', { name: VISIT })).toBeVisible();
  });
});

// Copy is rendered on the server; only what client components translate is
// sent to the browser as messages. A page's HTML (RSC payload included) holds
// its own case study and none of the others.
test('a page ships no other case study copy', async ({ request }) => {
  const studies = [
    { slug: 'le-tigre-cakes', copy: es.caseStudies.leTigre },
    { slug: 'los-3-toboganes', copy: es.caseStudies.los3Toboganes },
    { slug: 'questday', copy: es.caseStudies.questday },
    { slug: 'sakurai', copy: es.caseStudies.sakurai },
    { slug: 'rally-voley', copy: es.caseStudies.rallyVoley },
  ];
  for (const { slug, copy } of studies) {
    const html = await (await request.get(`/work/${slug}/`)).text();
    expect(html, slug).toContain(copy.decisions[0].title);
    for (const other of studies.filter((study) => study.slug !== slug)) {
      expect(html, `${slug} carries ${other.slug}`).not.toContain(other.copy.decisions[0].title);
    }
  }
  const home = await (await request.get('/')).text();
  for (const { slug, copy } of studies) {
    expect(home, `home carries ${slug}`).not.toContain(copy.decisions[0].title);
  }
});

// Task 6d, item 11: on all five case pages the way back (the paper tag) is the first stop of the keyboard, before
// the languages (they sit at the top right, after the page in the tab order).
test('the first Tab on every case page reaches the way back', async ({ page, browserName }) => {
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (const slug of ['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai', 'rally-voley']) {
    await page.goto(`/work/${slug}/`);
    await page.keyboard.press(tab);
    await expect(page.locator('[data-frame="back"]'), slug).toBeFocused();
  }
});
