import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { projects } from '@/content/projects';
import { projectMessageKey } from '@/i18n/project-message-key';
import { expect, test } from './fixtures';

// The work list (spec §8c/§8f "Trabajos"): every project as a light HTML grid,
// in each locale at its own slug, each linking to its live site and its case
// page where they exist. Real data only (projects.ts and the messages).
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const LOCALES = [
  { locale: 'es', path: '/trabajos/', prefix: '', messages: readJson('messages/es.json') },
  { locale: 'ca', path: '/ca/treballs/', prefix: '/ca', messages: readJson('messages/ca.json') },
  { locale: 'en', path: '/en/work/', prefix: '/en', messages: readJson('messages/en.json') },
] as const;

for (const { locale, path, prefix, messages } of LOCALES) {
  test(`${locale}: ${path} lists every project, each with its live site and its case page`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response!.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('h1')).toHaveText(messages.works.title);
    const cards = page.locator('[data-work]');
    await expect(cards).toHaveCount(projects.length);
    for (const project of projects) {
      const card = page.locator(`[data-work="${project.slug}"]`);
      await expect(card.locator('h2')).toHaveText(project.name);
      await expect(card).toContainText(messages.projects[projectMessageKey[project.slug]].oneLiner);
      const live = card.locator(`a[href="${project.liveUrl}"]`);
      if (project.liveUrl) {
        await expect(live).toHaveAttribute('target', '_blank');
        await expect(live).toHaveAttribute('rel', /noopener/);
      } else await expect(card.locator('a[target="_blank"]')).toHaveCount(0);
      if (project.hasCaseStudy) await expect(card.locator(`a[href="${prefix}/work/${project.slug}/"]`)).toHaveCount(1);
    }
    // Its canonical and alternates name each locale's own slug.
    const alternates = await page.locator('link[rel="alternate"][hreflang]').evaluateAll((links) => links.map((l) => `${l.getAttribute('hreflang')} ${new URL(l.getAttribute('href')!).pathname}`));
    expect(alternates).toEqual(expect.arrayContaining(['es /trabajos/', 'ca /ca/treballs/', 'en /en/work/']));
    expect(new URL((await page.locator('link[rel="canonical"]').getAttribute('href'))!).pathname).toBe(path);
    // The language switcher goes to the other locales' slugs.
    const langs = await page.locator('[data-language-switcher] a').evaluateAll((links) => links.map((l) => l.getAttribute('href')));
    expect(langs).toEqual(['/trabajos/', '/ca/treballs/', '/en/work/']);
  });
}

// (`serve` lists a directory that holds case pages, so /ca/work/ and /work/ are checked in the export itself.)
test('the other locales have no work list at the wrong slug', async ({ request }) => {
  for (const path of ['/en/treballs/', '/ca/trabajos/']) expect((await request.get(path)).status(), path).toBe(404);
  for (const file of ['out/ca/work/index.html', 'out/work/index.html', 'out/en/treballs/index.html']) expect(existsSync(join(process.cwd(), file)), file).toBe(false);
  for (const file of ['out/trabajos/index.html', 'out/ca/treballs/index.html', 'out/en/work/index.html']) expect(existsSync(join(process.cwd(), file)), file).toBe(true);
});

test('the sitemap lists the work list in every locale', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const path of ['/trabajos/', '/ca/treballs/', '/en/work/']) expect(xml).toContain(`${path}</loc>`);
});

test('the home links to the work list from the plaza\'s list and from the footer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('[data-hub-list] a[href="/trabajos/"]')).toHaveCount(1);
  await expect(page.locator('[data-site-footer] a[href="/trabajos/"]')).toHaveCount(1);
});

// Task 6d, item 5: the work list is in the house: the ink world's sumi, the case pages' frame (the paper tag back to
// the plaza, first in the tab order; the washi foot with the brush rule and the seal, a way back and a way to talk).
test('the work list wears the ink frame: back to the plaza first, the washi foot, the seal', async ({ page }) => {
  await page.goto('/trabajos/');
  const back = page.locator('[data-frame="back"]');
  await expect(back).toHaveAttribute('href', '/#plaza');
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  const foot = page.locator('[data-frame="foot"]');
  await expect(foot.locator('[data-seal]')).toHaveCount(1);
  await expect(foot.locator('[data-brush-rule]')).toHaveCount(1);
  await expect(foot.locator('a[href="/#plaza"]')).toHaveCount(1);
  await expect(foot.locator('a[href^="mailto:"]')).toHaveCount(1);
  expect(await page.getByRole('main').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(30, 24, 20)');
  expect(await page.locator('[data-backdrop="navy"]').count()).toBe(0);
});
