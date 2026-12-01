import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { DRESSINGS } from '@/content/dressings';
import { expect, test } from './fixtures';

// The static tier (spec §8 "Static tier"): the film's beats read as a calm
// page, with the existing Blender renders where they fit (night, the first
// site alive, a lit client on the plaza, the finale), the neutral sign in the visitor's language. The
// new per-beat stills come in Task 6.
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Messages = { home: { stillAlt: Record<string, string> } };

const LOCALES = [
  { locale: 'es', prefix: '/', messages: readJson('messages/es.json') as Messages },
  { locale: 'ca', prefix: '/ca/', messages: readJson('messages/ca.json') as Messages },
  { locale: 'en', prefix: '/en/', messages: readJson('messages/en.json') as Messages },
] as const;
/** Beat anchor → the render it shows. */
const STILLS = { noche: 'hero', vida: 'le-tigre-cakes', plaza: 'los-3-toboganes', contacto: 'contact' } as const;
const WITH_SIGN = new Set(['hero', 'contact']);
const READY = { timeout: 60_000 };

const stills = (page: Page) => page.locator('[data-stage-still]');

test.describe('static tier', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const { locale, prefix, messages } of LOCALES) {
    test(`${locale}: one still per beat that has one, each with its localized alt`, async ({ page }) => {
      await page.goto(prefix);
      await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
      await expect(stills(page)).toHaveCount(Object.keys(STILLS).length);
      const sign = DRESSINGS.neutral.sign.text[locale];
      for (const [anchor, id] of Object.entries(STILLS)) {
        const img = page.locator(`#${anchor} [data-stage-still] img`);
        const alt = messages.home.stillAlt[id].replace('{sign}', sign);
        await expect(img, anchor).toHaveAttribute('alt', alt);
        if (WITH_SIGN.has(id)) expect(alt, anchor).toContain(sign);
      }
    });

    test(`${locale}: the night still is the one drawn with the ${locale} sign`, async ({ page }) => {
      await page.goto(prefix);
      const img = page.locator('#noche [data-stage-still] img');
      await expect(img).toHaveJSProperty('complete', true);
      expect(await img.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(new RegExp(`/stage/stills/hero\\.${locale}(-m)?(-600)?\\.(avif|webp)$`));
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    });
  }

  test('every still loads once its beat is near, and is not decorative', async ({ page }) => {
    await page.goto('/en/');
    for (const anchor of Object.keys(STILLS)) {
      const img = page.locator(`#${anchor} [data-stage-still] img`);
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth), { message: anchor }).toBeGreaterThan(0);
      expect(await img.getAttribute('alt'), anchor).not.toBe('');
    }
  });
});

// The live tier never pays for the stills (LCP): not one request for them.
test('the live film downloads no still', async ({ page }) => {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/stage/stills/')) seen.push(request.url());
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(1000);
  await expect(stills(page)).toHaveCount(0);
  expect(seen).toEqual([]);
});
