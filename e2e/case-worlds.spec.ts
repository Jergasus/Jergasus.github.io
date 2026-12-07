import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/*
 * Task 7: each product's case page lives in its product's own world (its palette, its type feel, its real screens),
 * and all five case pages share one frame in the home's ink language (the way back, the brush rule, the seal, the
 * neighbours and the languages).
 */
test.use({ reducedMotion: 'reduce' });

const PRODUCTS = ['questday', 'sakurai', 'rally-voley'] as const;
const CASES = ['le-tigre-cakes', 'los-3-toboganes', ...PRODUCTS] as const;
const WASHI = 'rgb(242, 233, 213)';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const main = (page: Page) => page.getByRole('main');

test('each product page is set in its own world', async ({ page }) => {
  const grounds: string[] = [];
  for (const slug of PRODUCTS) {
    await page.goto(`/work/${slug}/`);
    await expect(main(page), slug).toHaveAttribute('data-world', slug);
    grounds.push(await page.locator('[data-world-hero]').evaluate((el) => getComputedStyle(el).backgroundColor));
  }
  // three different grounds, none of them the old template's cream or grey
  expect(new Set(grounds).size).toBe(3);
  for (const ground of grounds) expect(['rgb(241, 234, 219)', 'rgb(215, 214, 211)']).not.toContain(ground);
});

test('a product hero is composed from a real desktop view and a real phone view', async ({ page }) => {
  for (const [prefix, lang] of [['', 'es'], ['/en', 'en']] as const) {
    for (const slug of PRODUCTS) {
      await page.goto(`${prefix}/work/${slug}/`);
      const hero = page.locator('[data-world-hero]');
      for (const device of ['desktop', 'phone']) {
        const img = hero.locator(`[data-shot-device="${device}"] img`);
        await expect(img, `${slug} ${device}`).toHaveCount(1);
        await expect(img).toHaveAttribute('width', /\d+/);
        await expect(img).toHaveAttribute('height', /\d+/);
        // the alt describes the screen (a sentence, not "screenshot of X")
        expect((await img.getAttribute('alt'))!.length, `${slug} ${device} alt`).toBeGreaterThan(40);
        // localized products show their own language's UI; Rally Voley is Spanish-only
        const src = (await img.getAttribute('src'))!;
        expect(src).toMatch(new RegExp(`^/cases/${slug}/`));
        if (slug !== 'rally-voley') expect(src, `${slug} ${lang}`).toContain(`.${lang}-`);
      }
      // the hero's pictures load at once; the body's wait for the scroll
      await expect(hero.locator('img[loading="lazy"]')).toHaveCount(0);
      const body = page.locator('[data-shot-body] img');
      expect(await body.count(), slug).toBeGreaterThan(0);
      for (const img of await body.all()) await expect(img).toHaveAttribute('loading', 'lazy');
    }
  }
});

test('Rally Voley says it is in development and links nowhere it cannot go', async ({ page }) => {
  for (const [prefix, status] of [['', 'En desarrollo'], ['/ca', 'En desenvolupament'], ['/en', 'Building']] as const) {
    await page.goto(`${prefix}/work/rally-voley/`);
    await expect(page.locator('[data-world-hero]').getByText(status, { exact: true })).toBeVisible();
    await expect(main(page).locator('a[target="_blank"]')).toHaveCount(0);
  }
});

test('the five case pages share one ink frame', async ({ page }) => {
  const treatments = new Set<string>();
  for (const prefix of ['', '/en']) {
    for (const slug of CASES) {
      const url = `${prefix}/work/${slug}/`;
      await page.goto(url);
      const back = page.locator('[data-frame="back"]');
      await expect(back, url).toHaveAttribute('href', `${prefix}/`);
      const foot = page.locator('[data-frame="foot"]');
      await expect(foot.locator('[data-seal]'), url).toHaveCount(1);
      await expect(foot.locator('[data-brush-rule]'), url).toHaveCount(1);
      await expect(foot.getByRole('navigation').getByRole('link'), url).toHaveCount(3);
      const style = await Promise.all([
        back.evaluate((el) => getComputedStyle(el).backgroundColor),
        foot.evaluate((el) => getComputedStyle(el).backgroundColor),
        page.locator('[data-language-switcher] ul').evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(style[0], url).toBe(WASHI);
      expect(style[1], url).toBe(WASHI);
      treatments.add(style.join('|'));
    }
  }
  expect(treatments.size).toBe(1);
});

test('frame and hero targets are at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const slug of CASES) {
    await page.goto(`/work/${slug}/`);
    const targets = page.locator('[data-frame] a, [data-language-switcher] a, [data-world-hero] a');
    for (const target of await targets.all()) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height), `${slug}: ${await target.innerText()}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test.describe('375 px', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('no case page scrolls sideways', async ({ page }) => {
    for (const prefix of ['', '/ca', '/en']) {
      for (const slug of CASES) {
        await page.goto(`${prefix}/work/${slug}/`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${prefix}/${slug}`).toBeLessThanOrEqual(0);
      }
    }
  });
});

for (const prefix of ['', '/en']) {
  for (const slug of PRODUCTS) {
    test(`axe finds nothing on ${prefix}/work/${slug}/`, async ({ page }) => {
      await page.goto(`${prefix}/work/${slug}/`);
      await page.evaluate(() => document.fonts.ready);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
    });
  }
}

test('one heading order on a product page: h1, then h2 sections, then h3 decisions', async ({ page }) => {
  for (const slug of PRODUCTS) {
    await page.goto(`/work/${slug}/`);
    const levels = await main(page).locator('h1, h2, h3, h4').evaluateAll((els) => els.map((el) => Number(el.tagName[1])));
    expect(levels[0], slug).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `${slug} at ${i}`).toBeLessThanOrEqual(1);
  }
});
