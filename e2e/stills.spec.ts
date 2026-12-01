import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { DRESSINGS } from '@/content/dressings';
import { expect, test } from './fixtures';

// The static tier (spec §7): the Blender renders of the shop stand where the
// live 3D would be, one per section that has a shop, with the neutral sign
// in the visitor's language in the hero and the opening.
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Alts = Record<string, string>;
type Messages = { home: { stillAlt: Alts } };

const LOCALES = [
  { locale: 'es', prefix: '/', messages: readJson('messages/es.json') as Messages },
  { locale: 'ca', prefix: '/ca/', messages: readJson('messages/ca.json') as Messages },
  { locale: 'en', prefix: '/en/', messages: readJson('messages/en.json') as Messages },
] as const;
const SHOP_SECTIONS = ['hero', 'opening', 'le-tigre-cakes', 'los-3-toboganes', 'process', 'contact'] as const;
const WITH_SIGN = new Set(['hero', 'opening', 'process', 'contact']);
const READY = { timeout: 60_000 };

const stills = (page: Page) => page.locator('[data-stage-still]');

test.describe('static tier', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const { locale, prefix, messages } of LOCALES) {
    test(`${locale}: one still per shop section, each with its localized alt`, async ({ page }) => {
      await page.goto(prefix);
      await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
      await expect(stills(page)).toHaveCount(SHOP_SECTIONS.length);
      for (const id of SHOP_SECTIONS) {
        const section = page.locator(`#${id}`);
        await expect(section.locator('[data-stage-still]'), id).toHaveCount(1);
        const sign = DRESSINGS.neutral.sign.text[locale];
        const alt = messages.home.stillAlt[id].replace('{sign}', sign);
        const img = section.locator('[data-stage-still] img');
        await expect(img, id).toHaveAttribute('alt', alt);
        if (WITH_SIGN.has(id)) expect(alt, id).toContain(sign);
      }
      // The products strip has no shop.
      await expect(page.locator('#products [data-stage-still]')).toHaveCount(0);
    });

    test(`${locale}: the hero still is the one drawn with the ${locale} sign`, async ({ page }) => {
      await page.goto(prefix);
      const img = page.locator('#hero [data-stage-still] img');
      await expect(img).toHaveJSProperty('complete', true);
      expect(await img.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(new RegExp(`/stage/stills/hero\\.${locale}(-600)?\\.(avif|webp)$`));
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    });
  }

  test('every still loads once its section is near, and is not decorative', async ({ page }) => {
    await page.goto('/en/');
    for (const id of SHOP_SECTIONS) {
      const img = page.locator(`#${id} [data-stage-still] img`);
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth), { message: id }).toBeGreaterThan(0);
      expect(await img.getAttribute('alt'), id).not.toBe('');
    }
  });

  test('the case stills are the same for every language', async ({ page }) => {
    await page.goto('/ca/');
    const img = page.locator('#le-tigre-cakes [data-stage-still] img');
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(/\/stage\/stills\/le-tigre-cakes(-600)?\.(avif|webp)$/);
  });
});

// The live tier never pays for the stills (LCP): not one request for them.
test('the live stage downloads no still', async ({ page }) => {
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
