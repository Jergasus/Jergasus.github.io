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
  // Task 5f: the brush tip only (it does not move on its own); no trail
  test('no trail: the brush tip only, and a static highlight', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await page.mouse.move(200, 200);
    await page.mouse.move(600, 400, { steps: 10 });
    await expect(page.locator('[data-ink-trail]')).toHaveCount(0);
    await expect(page.locator('.ink-tip')).toHaveCount(1);
  });
});

// Review 5c m3: no ink ever lands over the cue, the contact block or the footer: the trail is beneath them (the
// trail's canvas comes after each in the stack at its own points), and it idles once dry.
test('the trail stays beneath the cue, the contact block and the footer, and idles once dry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  // a stroke across the cue at the top of the film
  await page.mouse.move(200, 820);
  await page.mouse.move(1200, 860, { steps: 25 });
  const order = await page.evaluate(() => {
    const out: Record<string, string> = {};
    for (const sel of ['.film-cue', '.film-after', '[data-site-footer]']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight) {
        out[sel] = 'off view';
        continue;
      }
      const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
      const stack = document.elementsFromPoint(x, y);
      const trail = stack.findIndex((e) => e.matches('[data-ink-trail]'));
      const own = stack.findIndex((e) => e === el || el.contains(e));
      out[sel] = trail < 0 || (own >= 0 && own < trail) ? 'above the trail' : 'UNDER the trail';
    }
    return out;
  });
  test.info().annotations.push({ type: 'stacking', description: JSON.stringify(order) });
  for (const [sel, where] of Object.entries(order)) expect(where, sel).not.toBe('UNDER the trail');
  await page.waitForTimeout(1600);
  expect((await trail(page)).live).toBe(0);
});
