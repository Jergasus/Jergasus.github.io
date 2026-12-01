import { themeColor, themeColorDark } from '@/design/theme-color';
import { expect, test } from './fixtures';
import { SAMPLE_PAGES } from './pages';

// Quality gate: nothing breaks at 375px, the browser chrome follows the page
// colour and the site icon resolves.

test.describe('375 x 812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of SAMPLE_PAGES) {
    test(`no horizontal scroll (${path})`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response!.status()).toBe(200);
      // Measure with the real fonts.
      await page.evaluate(() => document.fonts.ready);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(375);
    });
  }

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    for (const path of SAMPLE_PAGES) {
      test(`no horizontal scroll in the document (${path})`, async ({ page }) => {
        const response = await page.goto(path);
        expect(response!.status()).toBe(200);
        const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(scrollWidth).toBeLessThanOrEqual(375);
      });
    }
  });
});

const rgb = (hex: string) => {
  const [r, g, b] = hex.match(/[0-9a-f]{2}/gi)!.map((pair) => parseInt(pair, 16));
  return `rgb(${r}, ${g}, ${b})`;
};

test('the browser chrome takes the page colour, by day and by night', async ({ page }) => {
  await page.goto('/');
  const metas = await page
    .locator('meta[name="theme-color"]')
    .evaluateAll((elements) =>
      elements.map((meta) => ({ media: meta.getAttribute('media'), color: meta.getAttribute('content') })),
    );
  expect(metas).toEqual([
    { media: '(prefers-color-scheme: light)', color: themeColor },
    { media: '(prefers-color-scheme: dark)', color: themeColorDark },
  ]);
  for (const [colorScheme, color] of [
    ['light', themeColor],
    ['dark', themeColorDark],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    const background = await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    expect(background, colorScheme).toBe(rgb(color));
  }
});

// A tab with no icon reads as unfinished, and browsers that find no icon
// link ask for /favicon.ico anyway: a 404 there is a console error.
test('the site icon resolves', async ({ page, request }) => {
  await page.goto('/');
  const icons = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(icons.length).toBeGreaterThanOrEqual(2);
  for (const href of [...icons, '/favicon.ico']) {
    expect((await request.get(href)).status(), href).toBe(200);
  }
});
