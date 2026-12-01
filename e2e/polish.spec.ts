import type { Page } from '@playwright/test';
import { BEATS, beatMid } from '@/content/story';
import { nightShopBox } from '@/features/film/loader';
import { CLOSE } from '@/features/film/liveTransition';
import { HUD_COUNT, frameAt, type Layout } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Task 2b, the Igloo-grade polish (spec §8e, items 2-5): the wireframe loader,
// the blueprint HUD during the build, the disarm on hover or hold, and the warm
// open and close of the real site. (Item 1, the blueprint lens, was removed by
// the owner: beat 1 keeps its warm light that follows the finger or cursor.)

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const LIVE = 'https://le-tigre-cakes.vercel.app';
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const BUILD = BEATS.find((b) => b.id === 'build')!;

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const state = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      layout: f.layout,
      disarm: f.disarm,
      explore: f.frame.explore,
      hud: [...f.frame.hud],
      pageRect: { ...f.pageRect },
    };
  });

async function stubClient(page: Page) {
  await page.route(`${LIVE}/**`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><title>Le Tigre</title><h1>Le Tigre</h1>' }),
  );
}

/** Scrolls the film to progress p and waits for the damped p to arrive. */
async function scrollTo(page: Page, p: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await expect.poll(async () => Math.abs((await state(page)).p - p), READY).toBeLessThan(0.0005);
}

/** A p in the build where every HUD label is fully shown (from the pure timeline). */
function hudPeak(layout: Layout): number {
  for (let p = BUILD.from; p < BUILD.to; p += 1e-4) {
    const f = frameAt(p, layout);
    if (f.hud.every((h) => h === 1) && f.decode.every((d) => d === 1)) return p + 2e-4;
  }
  throw new Error('no p shows the whole HUD');
}

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 }, layout: 'mobile' as Layout, size: '390 × 844' },
  { name: '1440', viewport: { width: 1440, height: 900 }, layout: 'desktop' as Layout, size: '1440' },
] as const;

/* ------------------------------------------------------------ item 2: the loader */

for (const { name, viewport } of SIZES) {
  test(`the loader draws the shopfront as a wireframe where the 3D shop appears, then hands over (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    // Hold the shop back so the loader is seen.
    await page.route('**/shop/shop.glb', async (route) => {
      await new Promise((done) => setTimeout(done, 2500));
      await route.continue();
    });
    await page.goto('/');
    const wire = page.locator('[data-film-wire]');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'pending');
    await expect(wire).toBeVisible();
    await expect(wire).toHaveAttribute('aria-hidden', 'true');
    // The old sign loader is gone from the film.
    await expect(page.locator('.film-loader [data-sign-loader]')).toHaveCount(0);
    // Stroke by stroke: many strokes, drawing.
    expect(await wire.locator('[data-stroke]').count()).toBeGreaterThanOrEqual(10);
    await expect.poll(() => wire.locator('[data-stroke]').first().evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0);
    // Over the hero area, exactly where the shop will stand.
    const box = (await wire.locator('svg').boundingBox())!;
    const shop = nightShopBox(viewport);
    expect(Math.abs(box.x - shop.x)).toBeLessThan(3);
    expect(Math.abs(box.y - shop.y)).toBeLessThan(3);
    expect(Math.abs(box.width - shop.width)).toBeLessThan(3);
    expect(Math.abs(box.height - shop.height)).toBeLessThan(3);
    // Then the lit 3D shop takes over and the wireframe fades.
    await waitReady(page);
    await expect(wire).toHaveCSS('opacity', '0', READY);
  });
}

// Run alone (`PERF=1 npx playwright test --project=perf`): parallel tests would skew the timing.
test('@perf throttled like a mid-range phone, the loader hands over in under 2 s (median of 3 loads)', async ({ browser, browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium', 'CPU throttling needs the Chrome DevTools Protocol');
  const runs: number[] = [];
  for (let i = 0; i < 3; i++) {
    // A fresh context per load: nothing cached from the run before.
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 });
    // Stamped in the page, the moment each stage is set (no polling delay).
    await page.addInitScript(() => {
      const at: Record<string, number> = {};
      (window as unknown as { __stages: Record<string, number> }).__stages = at;
      new MutationObserver(() => {
        const stage = document.documentElement?.dataset.stage;
        if (stage && at[stage] === undefined) at[stage] = performance.now();
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-stage'] });
    });
    await page.goto('/');
    await page.waitForFunction(() => {
      const at = (window as unknown as { __stages: Record<string, number> }).__stages;
      return at.ready !== undefined || at.failed !== undefined;
    }, null, { timeout: 60_000 });
    const at = await page.evaluate(() => (window as unknown as { __stages: Record<string, number> }).__stages);
    await context.close();
    expect(at.ready, JSON.stringify(at)).toBeDefined();
    expect(at.pending, JSON.stringify(at)).toBeDefined();
    runs.push(at.ready - at.pending);
  }
  runs.sort((x, y) => x - y);
  const median = runs[1];
  testInfo.annotations.push({ type: 'loader pending → ready (ms)', description: `${runs.map(Math.round).join(', ')} · median ${Math.round(median)}` });
  // The budget is 2 s; SwiftShader's shader linking is noisy, so the hard gate is 2.5 s.
  expect.soft(median, 'the 2 s budget').toBeLessThan(2000);
  expect(median).toBeLessThan(2500);
});

/* ------------------------------------------------------------ item 3: the HUD */

for (const { name, viewport, layout, size } of SIZES) {
  test(`the blueprint HUD labels the pieces during the build, then fades (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await waitReady(page);
    const hud = page.locator('[data-film-hud]');
    await expect(hud).toHaveAttribute('aria-hidden', 'true');
    await scrollTo(page, hudPeak(layout));
    const labels = hud.locator('[data-hud-label]');
    await expect(labels).toHaveCount(HUD_COUNT);
    await expect(labels.locator('[data-hud-text]')).toHaveText(['CABECERA', 'IMAGEN', 'TEXTO', 'BOTONES ✓', size]);
    for (let i = 0; i < HUD_COUNT; i++) {
      const label = labels.nth(i);
      await expect(label).toHaveCSS('opacity', '1');
      // On the view, never past its edges.
      const box = (await label.locator('[data-hud-text]').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    }
    // Gone once the page has settled.
    await scrollTo(page, beatMid(ALIVE));
    for (let i = 0; i < HUD_COUNT; i++) await expect(labels.nth(i)).toHaveCSS('opacity', '0');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('the HUD speaks the visitor’s language', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/en/');
  await waitReady(page);
  await scrollTo(page, hudPeak('desktop'));
  await expect(page.locator('[data-film-hud] [data-hud-text]')).toHaveText(['HEADER', 'IMAGE', 'TEXT', 'BUTTONS ✓', '1440']);
});

/* ------------------------------------------------------------ item 4: the disarm */

async function atAlive(page: Page) {
  await page.goto('/#vida');
  await waitReady(page);
  await expect.poll(async () => (await state(page)).explore, READY).toBe(1);
}

const pageCentre = async (page: Page) => {
  const { pageRect: r } = await state(page);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

test('a mouse over the built page disarms it into its layers, and leaving re-arms it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atAlive(page);
  expect((await state(page)).disarm).toBe(0);
  const c = await pageCentre(page);
  await page.mouse.move(c.x, c.y);
  await expect.poll(async () => (await state(page)).disarm).toBeGreaterThan(0.95);
  // The faint HUD comes back with it.
  await expect.poll(() => page.locator('[data-film-hud] [data-hud-label]').first().evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.2);
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await state(page)).disarm).toBeLessThan(0.05);
});

test.describe('on a phone (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** A finger pressing the page for `ms`, then lifting (real touch pointer events, as a phone sends). */
  const press = (page: Page, at: { x: number; y: number }, ms: number) =>
    page.evaluate(
      ({ x, y, ms }) =>
        new Promise<void>((done) => {
          const target = document.elementFromPoint(x, y)!;
          const init = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y };
          target.dispatchEvent(new PointerEvent('pointerdown', init));
          setTimeout(() => {
            (window as unknown as { __held: number }).__held = window.__film!.disarm;
            target.dispatchEvent(new PointerEvent('pointerup', { ...init, button: 0 }));
            done();
          }, ms);
        }),
      { x: at.x, y: at.y, ms },
    );

  test('a 300-499 ms press never opens, even when a busy page has not run its hold timer yet', async ({ page }) => {
    await stubClient(page);
    await atAlive(page);
    const c = await pageCentre(page);
    for (const ms of [320, 450]) {
      await page.evaluate(
        ({ x, y, ms }) => {
          const target = document.elementFromPoint(x, y)!;
          const init = { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y };
          target.dispatchEvent(new PointerEvent('pointerdown', init));
          // The main thread is busy for the whole press: no timer can run before the finger lifts.
          const until = performance.now() + ms;
          while (performance.now() < until) {
            /* busy */
          }
          target.dispatchEvent(new PointerEvent('pointerup', init));
        },
        { x: c.x, y: c.y, ms },
      );
      await page.waitForTimeout(400);
      await expect(page.locator('dialog[data-live-site]')).toBeHidden();
      expect(new URL(page.url()).search).toBe('');
    }
  });

  test('press and hold disarms the page; lifting re-arms it and opens nothing; a tap still opens', async ({ page }) => {
    await stubClient(page);
    await atAlive(page);
    const c = await pageCentre(page);
    await press(page, c, 700);
    expect(await page.evaluate(() => (window as unknown as { __held: number }).__held)).toBeGreaterThan(0.8);
    await page.waitForTimeout(300);
    await expect(page.locator('dialog[data-live-site]')).toBeHidden();
    await expect.poll(async () => (await state(page)).disarm).toBeLessThan(0.05);
    await page.touchscreen.tap(c.x, c.y);
    await expect(page.locator('dialog[data-live-site] iframe')).toBeVisible();
  });
});

/* ------------------------------------------------------------ item 5: open and close */

for (const { name, viewport } of SIZES) {
  test(`the real site opens with a zoom into the page that ends in a blur, sharp at the end; it closes back to the same p (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await stubClient(page);
    await atAlive(page);
    const before = await state(page);
    const y = await page.evaluate(() => window.scrollY);
    const c = await pageCentre(page);
    const at = { x: Math.round(c.x + 20), y: Math.round(c.y - 30) };
    await page.mouse.click(at.x, at.y);
    const dialog = page.locator('dialog[data-live-site]');
    await expect(dialog.locator('iframe')).toBeAttached();
    await expect(dialog).toHaveAttribute('data-origin', `${at.x} ${at.y}`);
    // The film zooms toward the tap point, then blurs.
    const canvas = page.locator('[data-film-canvas]');
    const zoom = await canvas.evaluate((el) => {
      const a = el.getAnimations().find((x) => (x.effect as KeyframeEffect).getKeyframes().some((k) => 'transform' in k));
      const frames = a ? (a.effect as KeyframeEffect).getKeyframes() : [];
      return { origin: (el as HTMLElement).style.transformOrigin, transforms: frames.map((k) => String(k.transform)), filters: frames.map((k) => String(k.filter)) };
    });
    expect(zoom.origin).toBe(`${at.x}px ${at.y}px`);
    expect(zoom.transforms[0]).toBe('scale(1)');
    expect(zoom.transforms.at(-1)).toMatch(/^scale\(1\.3/);
    expect(zoom.filters.at(-1)).toMatch(/^blur\(1\dpx\)/);
    // The site arrives from the blur and ends sharp; ✕ is an icon (owner, 2026-12-01: no brackets).
    const frame = dialog.locator('.live__frame');
    await expect(frame).toHaveCSS('filter', 'none', { timeout: 3000 });
    await expect(frame).toHaveCSS('opacity', '1');
    await expect(frame).toHaveCSS('transform', 'none');
    // The panel grew out of the tap point (owner, 2026-12-01): its transform origin is the tap, in its own box.
    const box = (await frame.boundingBox())!;
    expect(await frame.evaluate((el) => (el as HTMLElement).style.transformOrigin)).toBe(`${Math.round(at.x - box.x)}px ${Math.round(at.y - box.y)}px`);
    const close = dialog.getByRole('button', { name: 'Cerrar' });
    await expect(close).not.toHaveAttribute('data-brackets', /.*/);
    await expect(close.locator('svg')).toHaveCount(1);
    // The close is the reverse: off the screen fast, the film un-zoomed on the same frame.
    await close.click();
    // Off the screen fast: the shared exit length plus a margin for a busy machine (parallel runs).
    await expect(dialog).toBeHidden({ timeout: CLOSE.total + 1000 });
    await expect(canvas).toHaveCSS('transform', 'none');
    await expect(canvas).toHaveCSS('filter', 'none');
    await expect.poll(async () => (await state(page)).p).toBeCloseTo(before.p, 4);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
    // No burst and no dissolve any more.
    await expect(page.locator('[data-live-burst], .live__burn')).toHaveCount(0);
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the site opens and closes at once: no zoom, no blur', async ({ page }) => {
    await stubClient(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await page.getByRole('button', { name: 'Explorar la web de Le Tigre Cakes' }).click();
    const dialog = page.locator('dialog[data-live-site]');
    await expect(dialog.locator('iframe')).toBeAttached();
    expect(await dialog.locator('.live__frame').evaluate((el) => el.getAnimations().length)).toBe(0);
    await expect(dialog.locator('.live__frame')).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 100 });
  });
});
