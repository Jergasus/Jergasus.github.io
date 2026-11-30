import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { SAMPLE_PAGES } from './pages';

// Quality gate (WCAG 2.2 AA): axe finds no violation on the home page and on
// one case page per locale, by day and by night. Reduced motion, so nothing
// is mid-animation when axe looks.
test.use({ reducedMotion: 'reduce' });

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    for (const path of SAMPLE_PAGES) {
      test(`no axe violations (${path})`, async ({ page }) => {
        const response = await page.goto(path);
        expect(response!.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(
          violations.flatMap((violation) =>
            violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`),
          ),
        ).toEqual([]);
      });
    }
  });
}
