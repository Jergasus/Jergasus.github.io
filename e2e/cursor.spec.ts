import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { expect, test } from './fixtures';

// The visible ink cursor (Task 4e, the owner's addition): a brush tip on a fine pointer, a drying ink-wash
// trail (the finger leaves it too). Words near it stay as they are (Task 9).

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const ready = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
/**
 * A stroke fired from the page itself, one sample per animation frame (a pointer gives one or more per frame), then the
 * trail's clock held (`__inkNow`), so what it laid stays to be measured, whatever the machine's load (fix round 2:
 * real-time moves under load reached the trail late, or dried before the count).
 */
async function strokeByFrames(page: Page, pts: readonly (readonly [number, number])[], pointerType: 'mouse' | 'touch') {
  await page.evaluate(
    ({ pts, pointerType }) =>
      new Promise<void>((done) => {
        delete window.__inkNow;
        const buttons = pointerType === 'touch' ? 1 : 0;
        const fire = (type: string, x: number, y: number) =>
          document.body.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: pointerType === 'touch' ? 3 : 1, pointerType, buttons, clientX: x, clientY: y }));
        let i = 0;
        const tick = () => {
          const [x, y] = pts[i];
          fire(i === 0 && pointerType === 'touch' ? 'pointerdown' : 'pointermove', x, y);
          if (++i < pts.length) requestAnimationFrame(tick);
          // (two frames more: the last samples drawn; then the clock held)
          else requestAnimationFrame(() => requestAnimationFrame(() => {
            window.__inkNow = performance.now() / 1000;
            done();
          }));
        };
        requestAnimationFrame(tick);
      }),
    { pts, pointerType },
  );
}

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
  // (fix round 2: the finger's samples one per frame, as a finger gives them, fired from the page; then the trail's
  // clock held, so the ink laid is measured before it can dry, whatever the machine's load)
  await strokeByFrames(page, Array.from({ length: 13 }, (_, i) => [100 + i * 15, 300 + i * 10] as const), 'touch');
  await expect.poll(async () => (await trail(page)).live).toBeGreaterThan(5);
  await expect.poll(async () => (await trail(page)).ink).toBeGreaterThan(0);
  await page.evaluate(() => delete window.__inkNow);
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

// Owner, Task 9: "Tampoco me gusta lo de que al acercar el cursor las letras se iluminen": text is simply text. A
// heading or a key word under the cursor keeps its colour and takes no glow, no attribute and no custom property.
test('words near the cursor stay as they are: no wet ink, no glow, no attributes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const at of ['/', '/#plaza']) {
    await page.goto(at);
    await ready(page);
    const words = page.locator('h1, h2, h3, strong, .film-name, .hub-name').filter({ visible: true });
    const n = Math.min(await words.count(), 4);
    expect(n, at).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const w = words.nth(i);
      const b = await w.boundingBox();
      if (!b || b.width <= 1) continue;
      const look = () => w.evaluate((e) => ({ color: getComputedStyle(e).color, shadow: getComputedStyle(e).textShadow, style: e.getAttribute('style') ?? '', data: Object.keys((e as HTMLElement).dataset).filter((k) => k.startsWith('ink')) }));
      const before = await look();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForTimeout(150);
      expect(await look(), `${at} word ${i}`).toEqual(before);
      expect(before.data, `${at} word ${i}`).toEqual([]);
    }
  }
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  // Task 5f: the brush tip only (it does not move on its own); no trail
  test('no trail: the brush tip only', async ({ page }) => {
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
  // (its own motion held too: the cue's pulse alone moves its count by 4 % between two captures, with no ink at all)
  await page.addStyleTag({ content: `${sel}, ${sel} * { ${MAGENTA} animation-play-state: paused !important; }` });
  const b = await page.evaluate((s) => {
    const r = document.querySelector(s)!.getBoundingClientRect();
    // (whole pixels round it: a 1 px line sits on a half pixel)
    const x = Math.max(0, Math.floor(r.x) - 1), y = Math.max(0, Math.floor(r.y) - 1);
    return { x, y, w: Math.min(Math.ceil(r.right) + 1, innerWidth) - x, h: Math.min(Math.ceil(r.bottom) + 1, innerHeight) - y };
  }, sel);
  expect(b.w * b.h, `${sel} in view`).toBeGreaterThan(30);
  expect(b.y + b.h, `${sel} in view`).toBeLessThanOrEqual(900);
  // a stroke along the box's long middle line, from just outside it to just past it, one sample a frame (fired from the
  // page), then the trail's clock held while it is measured (fix round 2)
  const from = b.w >= b.h ? [Math.max(1, b.x - 60), b.y + b.h / 2] : [b.x + b.w / 2, Math.max(1, b.y - 30)];
  const to = b.w >= b.h ? [Math.min(1439, b.x + b.w + 60), b.y + b.h / 2] : [b.x + b.w / 2, Math.min(899, b.y + b.h + 30)];
  await strokeByFrames(page, Array.from({ length: 31 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / 30, from[1] + ((to[1] - from[1]) * i) / 30] as const), 'mouse');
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
  // (the trail's clock runs again: it dries)
  await page.evaluate(() => delete window.__inkNow);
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
