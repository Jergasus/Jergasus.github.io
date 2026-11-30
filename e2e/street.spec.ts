import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// The live 3D street (spec §8.3, §8.6). Headless Chromium has WebGL through
// SwiftShader, so the full gate runs here: the scene lazy-loads on idle after
// `load`, marks <html data-street="ready"> after its first frame, and its
// camera follows the scroll. window.__street (typed in
// src/features/street/state.ts) exists only in the E2E build.

// SwiftShader compiles shaders on the CPU: the first frame can take a while.
test.describe.configure({ timeout: 90_000 });
const READY = { timeout: 60_000 };

const street = (page: Page) => page.evaluate(() => window.__street ?? null);
const nearStall = (page: Page) => page.evaluate(() => window.__street?.nearStall ?? null);
const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-street', 'ready', READY);

test('the street loads behind the page and its camera follows the scroll', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);

  const canvas = page.locator('[data-street-canvas] canvas');
  await expect(canvas).toHaveCount(1);
  await expect(page.locator('[data-street-canvas]')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('[data-street-canvas]')).toHaveCSS('pointer-events', 'none');
  expect((await street(page))?.tier).toBe('full');
  expect(await nearStall(page)).toBeNull();

  await page.locator('#sakurai').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect.poll(() => nearStall(page), READY).toBe('sakurai');
});

test('the street makes no third-party request, even once loaded', async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto('/');
  await waitReady(page);
  await page.waitForLoadState('networkidle');
  expect(urls.some((url) => url.endsWith('/street/street.glb'))).toBe(true);
  const origin = new URL(baseURL!).origin;
  expect(urls.filter((url) => !url.startsWith('data:') && !url.startsWith('blob:') && new URL(url).origin !== origin)).toEqual([]);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('stays static: no canvas at all', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-street', 'static');
    // Give an idle load the chance to (wrongly) start.
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(2500);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-street', 'static');
  });
});

test('no WebGL: static, no canvas', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-street', 'static');
  await page.waitForTimeout(2500);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('low memory gets the lite tier, not the static one', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
  });
  await page.goto('/');
  await waitReady(page);
  expect((await street(page))?.tier).toBe('lite');
});

// Review Focus 1: a deep link starts the camera at that stall; it never walks
// in from the entrance, so the very first read after ready is already there.
test('a deep link starts the camera at its stall', async ({ page }) => {
  await page.goto('/#sakurai');
  await waitReady(page);
  expect(await nearStall(page)).toBe('sakurai');
});

// Review Focus 4: a background tab stops rendering (frameloop "never").
test('a hidden tab pauses the street', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  expect((await street(page))?.active).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await street(page))?.active).toBe(false);
  // No more frames: the clock stands still.
  await page.waitForTimeout(300);
  const before = (await street(page))!.time;
  await page.waitForTimeout(600);
  expect((await street(page))!.time).toBe(before);
});

// Review Focus 5: a keyboard jump through the stall index moves the camera too.
test('keyboard: the stall index jump to 四 walks the camera to Rally Voley', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const target = page.locator('[data-stall-index] a[href="#rally-voley"]');
  await expect(target).toContainText('四');
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((link) => link === document.activeElement)) break;
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => nearStall(page), READY).toBe('rally-voley');
});
