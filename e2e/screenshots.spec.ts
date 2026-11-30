import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { SAMPLE_PAGES } from './pages';

// Visual QA: screenshots of the plain pages at 375, 768 and 1440 px. Taken
// with reduced motion so nothing is caught mid-animation. Written to
// test-results/screens/ (gitignored, cleared by every run), or to SCREENS_DIR
// when set.
test.use({ reducedMotion: 'reduce' });

const DIR = process.env.SCREENS_DIR ?? 'test-results/screens';
const WIDTHS = [375, 768, 1440];

const nameOf = (path: string) => path.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'home-es';

/** Waits for every image, lazy ones too, so none is caught blank. */
async function settleImages(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    const images = [...document.images];
    images.forEach((image) => (image.loading = 'eager'));
    await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  });
}

for (const path of SAMPLE_PAGES) {
  for (const width of WIDTHS) {
    test(`screenshot ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(path);
      expect(response!.status()).toBe(200);
      await settleImages(page);
      await page.screenshot({ path: `${DIR}/${nameOf(path)}-${width}.png`, fullPage: true });
    });
  }
}
