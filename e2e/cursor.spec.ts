import type { Page } from '@playwright/test';
import { contrast, parseRgb } from '@/features/film/inkWords';
import { expect, test } from './fixtures';

// The visible ink cursor (Task 4e, the owner's addition): a brush tip on a fine pointer, a drying ink-wash
// trail (the finger leaves it too), and words that turn to wet ink near the cursor with their contrast only
// ever rising.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const ready = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
/** The trail canvas: how many dabs are still wet, and how much ink is on it (the sum of its alpha). */
const trail = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-ink-trail]');
    if (!c) return { live: 0, ink: 0, inHost: false };
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let ink = 0;
    for (let i = 3; i < d.length; i += 16) ink += d[i];
    return { live: Number(c.dataset.live), ink, inHost: !!c.closest('[data-film-canvas]') };
  });

test('the trail draws as the cursor moves and has dried away about 1.2 s after it stops', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  expect((await trail(page)).ink).toBe(0);
  await page.mouse.move(300, 300);
  await page.mouse.move(700, 420, { steps: 20 });
  const wet = await trail(page);
  expect(wet.live).toBeGreaterThan(5);
  expect(wet.ink).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(await trail(page)).toEqual({ live: 0, ink: 0, inHost: true });
});

test('a finger dragging leaves the trail too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const fire = (type: string, x: number, y: number, buttons: number) =>
      document.body.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 3, pointerType: 'touch', buttons, clientX: x, clientY: y }));
    fire('pointerdown', 100, 300, 1);
    for (let i = 1; i <= 12; i++) fire('pointermove', 100 + i * 15, 300 + i * 10, 1);
  });
  await expect.poll(async () => (await trail(page)).live).toBeGreaterThan(5);
  expect((await trail(page)).ink).toBeGreaterThan(0);
});

test('a brush tip on a fine pointer; links and buttons keep the native cursor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#plaza');
  await ready(page);
  await page.mouse.move(700, 120);
  await page.mouse.move(720, 130);
  await expect(page.locator('html')).toHaveAttribute('data-ink-tip', '');
  await expect(page.locator('.ink-tip')).toHaveCSS('opacity', '1');
  expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('none');
  const link = page.locator('[data-hub-bar] a').filter({ visible: true }).first();
  const b = (await link.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('html')).not.toHaveAttribute('data-ink-tip', /.*/);
  expect(await link.evaluate((e) => getComputedStyle(e).cursor)).not.toBe('none');
});

test('words near the cursor turn to wet ink, and their contrast only ever rises', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const at of ['/', '/#plaza']) {
    await page.goto(at);
    await ready(page);
    const words = page.locator('h1, h2, h3, strong, .film-name, .hub-name, [data-ink-word]').filter({ visible: true });
    const n = Math.min(await words.count(), 4);
    for (let i = 0; i < n; i++) {
      const w = words.nth(i);
      const b = await w.boundingBox();
      if (!b || b.width <= 1) continue;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await expect(w).toHaveAttribute('data-ink-lit', '', READY);
      await page.waitForTimeout(100);
      const s = await w.evaluate((e) => ({ base: e.style.getPropertyValue('--ink-base'), lit: getComputedStyle(e).color, ground: (e as HTMLElement).dataset.inkGround ?? '' }));
      const ground = parseRgb(s.ground);
      const before = contrast(parseRgb(s.base), ground);
      const after = contrast(parseRgb(s.lit), ground);
      test.info().annotations.push({ type: `contrast ${at} #${i}`, description: `${before.toFixed(2)} -> ${after.toFixed(2)} on ${s.ground}` });
      expect(after, `${at} word ${i}: ${JSON.stringify(s)} tag ${await w.evaluate((e) => e.outerHTML.slice(0, 80))}`).toBeGreaterThanOrEqual(before - 0.01);
    }
  }
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('no trail and no brush tip: the native cursor and a static highlight only', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await page.mouse.move(200, 200);
    await page.mouse.move(600, 400, { steps: 10 });
    await expect(page.locator('[data-ink-trail]')).toHaveCount(0);
    await expect(page.locator('[data-ink-tip]')).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).not.toBe('none');
  });
});
