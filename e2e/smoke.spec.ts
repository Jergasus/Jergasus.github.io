import { expect, test } from './fixtures';
import { HOME_PAGES } from './pages';

for (const path of HOME_PAGES) {
  test(`home is a plain document (${path})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    const response = await page.goto(path);
    expect(response!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Jesús García');
    await expect(page.locator('[data-os]')).toHaveCount(0);
    expect(errors, 'console errors').toEqual([]);
  });
}
