import type { Page } from '@playwright/test';
import sharp from 'sharp';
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

// Task 6c, motion audit 5: the tip leans into a quick move and straightens once the mouse rests (it froze tilted);
// the press is an eased scale.
test('the brush tip leans into a quick move, straightens at rest, and presses with an eased scale', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  const angle = () => page.locator('.ink-tip').evaluate((el) => Number(/rotate\(([-\d.]+)deg\)/.exec((el as HTMLElement).style.transform)?.[1] ?? NaN));
  await page.mouse.move(300, 400);
  // (Task 6d fix round 1: the moves are fired from the page, one a frame, and the tip's angle sampled on the same
  // frames: from the test, under load, the moves arrived far apart and slow, and a single read could miss the lean)
  const most = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const tip = document.querySelector<HTMLElement>('.ink-tip')!;
        let i = 0;
        let most = 0;
        const frame = () => {
          most = Math.max(most, Math.abs(Number(/rotate\(([-\d.]+)deg\)/.exec(tip.style.transform)?.[1] ?? 0)));
          if (i++ >= 24) return done(most);
          window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', isPrimary: true, clientX: 300 + i * 30, clientY: 400 }));
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
  expect(most).toBeGreaterThan(3);
  await expect.poll(angle, { timeout: 10_000 }).toBe(0);
  await page.mouse.down();
  await expect(page.locator('html')).toHaveAttribute('data-ink-press', '');
  await expect(page.locator('.ink-tip')).toHaveCSS('scale', '1.14');
  await page.mouse.up();
  await expect(page.locator('.ink-tip')).toHaveCSS('scale', 'none');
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
    // the tip shows in place of the native arrow (review 5f, m10)
    await expect(page.locator('html')).toHaveAttribute('data-ink-tip', '');
    await expect(page.locator('.ink-tip')).toHaveCSS('opacity', '1');
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('none');
  });
});

// Review 5c m3 / 5f I3: no ink ever lands over the cue, the contact block or the footer: the trail is beneath them.
// Measured on screen (elementsFromPoint skips the trail: it takes no pointer events): each one's text turned a pure
// magenta and brought into view, a slow stroke laid across it, its magenta pixels counted with the trail shown and
// hidden. Ink over it would darken them (multiply). And the check can fail: with the trail lifted over the page (a
// broken stacking), the same stroke darkens the cue.
const MAGENTA = 'color: rgb(255, 0, 255) !important; background: rgb(255, 0, 255) !important;';
async function inkOver(page: Page, sel: string, show: (page: Page) => Promise<void>) {
  await show(page);
  await page.addStyleTag({ content: `${sel}, ${sel} * { ${MAGENTA} }` });
  const b = await page.evaluate((s) => {
    const r = document.querySelector(s)!.getBoundingClientRect();
    // (whole pixels round it: a 1 px line sits on a half pixel)
    const x = Math.max(0, Math.floor(r.x) - 1), y = Math.max(0, Math.floor(r.y) - 1);
    return { x, y, w: Math.min(Math.ceil(r.right) + 1, innerWidth) - x, h: Math.min(Math.ceil(r.bottom) + 1, innerHeight) - y };
  }, sel);
  expect(b.w * b.h, `${sel} in view`).toBeGreaterThan(30);
  expect(b.y + b.h, `${sel} in view`).toBeLessThanOrEqual(900);
  // a slow stroke along the box's long middle line (thick, pooled ink), from just outside it to just past it
  if (b.w >= b.h) {
    const y = b.y + b.h / 2;
    await page.mouse.move(Math.max(1, b.x - 60), y);
    await page.mouse.move(Math.min(1439, b.x + b.w + 60), y, { steps: 30 });
  } else {
    const x = b.x + b.w / 2;
    await page.mouse.move(x, Math.max(1, b.y - 30));
    await page.mouse.move(x, Math.min(899, b.y + b.h + 30), { steps: 30 });
  }
  const count = async () => {
    const { data, info } = await sharp(await page.screenshot({ clip: { x: b.x, y: b.y, width: Math.max(b.w, 1), height: Math.max(b.h, 1) } }))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let n = 0;
    // magenta, bright (an edge's half-covered pixel included); ink multiplied over it darkens it below this
    for (let i = 0; i < info.width * info.height * 3; i += 3) if (data[i] > 110 && data[i + 2] > 110 && data[i + 1] < 0.45 * Math.min(data[i], data[i + 2])) n++;
    return n;
  };
  const shown = await count();
  // the ink is really there under it (else the check would prove nothing)
  const ink = await page.evaluate((r) => {
    const c = document.querySelector<HTMLCanvasElement>('[data-ink-trail]')!;
    const k = c.width / innerWidth;
    const d = c.getContext('2d')!.getImageData(Math.round(r.x * k), Math.round(r.y * k), Math.max(1, Math.round(r.w * k)), Math.max(1, Math.round(r.h * k))).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] < 200) dark++;
    return dark;
  }, b);
  await page.addStyleTag({ content: '[data-ink-trail] { opacity: 0 !important; }' });
  const hidden = await count();
  await page.addStyleTag({ content: '[data-ink-trail] { opacity: 1 !important; }' });
  return { shown, hidden, ink, area: Math.max(b.w, 1) * Math.max(b.h, 1) };
}

test('the trail stays beneath the cue, the contact block and the footer (on screen), and idles once dry', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  const focus = (sel: string) => async (p: Page) => {
    // shown while the film plays only with the keyboard's focus in it (it scrolls into view)
    await p.locator(`${sel} a`).first().focus();
    await p.waitForTimeout(1200);
  };
  const out: Record<string, string> = {};
  for (const [sel, show] of [
    ['.film-cue', async () => undefined],
    ['.film-after', focus('.film-after')],
    ['[data-site-footer]', focus('[data-site-footer]')],
  ] as const) {
    const r = await inkOver(page, sel, show);
    out[sel] = JSON.stringify(r);
    expect(r.ink, `${sel}: ink laid under it`).toBeGreaterThan(20);
    expect(r.hidden, `${sel}: its magenta counted`).toBeGreaterThan(20);
    expect(r.ink, `${sel}: much of it inked`).toBeGreaterThan(Math.min(200, r.area * 0.2));
    expect(r.shown, `${sel}: not darkened by the ink`).toBeGreaterThanOrEqual(r.hidden * 0.98);
  }
  test.info().annotations.push({ type: 'magenta shown / hidden, ink under', description: JSON.stringify(out) });
  await page.waitForTimeout(1600);
  expect((await trail(page)).live).toBe(0);
});

test('the trail check can fail: with the cue under the trail, its ink darkens it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await ready(page);
  const r = await inkOver(page, '.film-cue', async (p) => {
    // a broken stacking: the cue put in the film's own layer, under the trail (as a page block would be if the trail
    // were lifted over the page)
    await p.mouse.move(700, 300);
    await p.addStyleTag({ content: '.film-cue { z-index: 0 !important; }' });
    await p.evaluate(() => {
      const host = document.querySelector('[data-film-canvas]')!;
      host.insertBefore(document.querySelector('.film-cue')!, host.querySelector('[data-ink-trail]'));
    });
  });
  test.info().annotations.push({ type: 'broken: magenta shown / hidden', description: JSON.stringify(r) });
  expect(r.ink).toBeGreaterThan(20);
  expect(r.shown).toBeLessThan(r.hidden * 0.9);
});
