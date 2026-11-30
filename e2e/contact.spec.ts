// Contact UI returns with the real home page; until then, the copy rules that
// hold on every page.
import { expect, test } from './fixtures';

// ── No prices ────────────────────────────────────────────────────────────

const caseUrls = ['', '/ca', '/en'].flatMap((prefix) =>
  ['le-tigre-cakes', 'questday', 'sakurai', 'rally-voley'].map((slug) => `${prefix}/work/${slug}/`),
);

for (const path of ['/', '/ca/', '/en/', ...caseUrls]) {
  test(`no prices on page (${path})`, async ({ page }) => {
    const response = await page.goto(path);
    // A 404 page has no prices either; make sure the real page is checked.
    expect(response!.status()).toBe(200);
    // Every window's text, open or not.
    const body = await page.textContent('body');
    expect(body).not.toMatch(/€|\bdesde\s+\d|\bfrom\s+\d|\bdes de\s+\d/i);
  });
}

// ── No CV link ────────────────────────────────────────────────────────────

test('no CV link', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href$=".pdf"]')).toHaveCount(0);
});
