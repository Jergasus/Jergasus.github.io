import type { Page } from '@playwright/test';
import { SHOP_STORY } from '@/features/film/shopTimeline';
import { expect, test } from './fixtures';

// Task 6d, items 1 and 15 (final review 1.1, 1.4): whenever the film ends (a thrown frame stands for every failure:
// the monitor's last resort, a lost context), every mode it set on <html> ends with it, and the calm page is whole:
// it scrolls, its contact block and its WhatsApp pill show. Forced at each moment a visitor can be in: the pond
// open, the pond surfacing, mid-fly to a stall, in a story, with the live site open (then closed), and during the
// pipeline warm-up before ready.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const MODES = ['data-pond', 'data-explore', 'data-hub', 'data-hub-hover', 'data-hub-drag', 'data-shop', 'data-live'];
const fail = (page: Page) => page.evaluate(() => ((window as Window & { __filmThrow?: boolean }).__filmThrow = true));

async function atPlaza(page: Page) {
  await page.goto('/#plaza');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
}

/** The calm page, whole: no film mode left, it scrolls, its contact block and its pill show and take a tap. */
async function calmAndWhole(page: Page) {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('canvas:not(.ink-trail)')).toHaveCount(0);
  for (const m of MODES) await expect(html, m).not.toHaveAttribute(m, /.*/);
  // nothing of the page left inert (the pond and the live site make the rest inert while open: Task 6d fix round 1)
  expect(await page.evaluate(() => ['main', '[data-site-footer]', '#hablemos', '[data-dock]'].filter((q) => document.querySelector(q)?.closest('[inert]'))), 'left inert').toEqual([]);
  // it scrolls
  const y = await page.evaluate(() => window.scrollY);
  await page.evaluate((to) => window.scrollTo({ top: to, behavior: 'instant' }), y > 400 ? y - 300 : y + 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).not.toBe(y);
  // its contact block shows
  await page.locator('#hablemos').scrollIntoViewIfNeeded();
  await expect(page.locator('#hablemos')).toBeVisible();
  await expect(page.locator('#hablemos')).toBeInViewport();
  // and its pill
  const pill = page.locator('[data-whatsapp-pill]');
  await expect(pill).toBeVisible();
  expect(await page.locator('[data-dock]').evaluate((el) => ({ inert: (el as HTMLElement).inert, opacity: getComputedStyle(el).opacity }))).toEqual({ inert: false, opacity: '1' });
  const box = (await pill.boundingBox())!;
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-whatsapp-pill]') !== null, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe(true);
}

test('the pond open', async ({ page }) => {
  await atPlaza(page);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-pond-key]')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  await fail(page);
  await calmAndWhole(page);
});

test('the pond surfacing', async ({ page }) => {
  await atPlaza(page);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-pond-key]')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'surfacing', READY);
  await fail(page);
  await calmAndWhole(page);
});

test('mid-fly to a stall', async ({ page }) => {
  await atPlaza(page);
  // (fix round 2: the scene's clock in fixed steps, so the fly lasts its frames whatever the machine's load (it lasts a
  // second of the scene's time: a poll from here could miss it whole); the failure thrown from the page on the first
  // scene frame the fly is under way)
  await page.evaluate(() => {
    const w = window as Window & { __filmThrow?: boolean; __flew?: boolean };
    window.__filmStep = 1 / 60;
    let last = -1;
    const tick = () => {
      const f = window.__film!;
      if (f.frames !== last) {
        last = f.frames;
        if (f.shop.flying) {
          w.__flew = true;
          w.__filmThrow = true;
          return;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // the keyboard's list chooses a stall: the camera flies to it
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-hub-list] [data-hub-slot][role="button"]')!.click());
  await expect.poll(() => page.evaluate(() => (window as Window & { __flew?: boolean }).__flew === true), READY).toBe(true);
  await calmAndWhole(page);
});

test('in a story', async ({ page }) => {
  await page.goto('/?tienda=le-tigre-cakes');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug), READY).toBe('le-tigre-cakes');
  await fail(page);
  await calmAndWhole(page);
});

test('with the live site open: closed, the calm page at the stall, not at the film\'s old scroll', async ({ page }) => {
  await page.route('https://le-tigre-cakes.vercel.app/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Le Tigre</title><h1>Le Tigre</h1>' }));
  await page.goto('/?tienda=le-tigre-cakes');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug === 'le-tigre-cakes' && !window.__film!.shop.flying), READY).toBe(true);
  const hold = (SHOP_STORY.hold[0] + SHOP_STORY.hold[1]) / 2;
  await page.evaluate((t) => {
    const r = document.querySelector('[data-shop-story]')!.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, hold);
  await expect.poll(() => page.evaluate(() => window.__film!.frame.explore), READY).toBe(1);
  // a click on the built page opens its real site (as a visitor does)
  const r = await page.evaluate(() => ({ ...window.__film!.pageRect }));
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  const dialog = page.locator('dialog[data-live-site]');
  await expect(dialog.locator('iframe')).toBeVisible(READY);
  // (the scene rests under the site, drawing no frame: its context is lost instead, the iPhone's case)
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-film-canvas] canvas:not(.ink-trail)')!;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
    gl.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'failed', READY);
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(dialog).toBeHidden(READY);
  // landed on the calm page's own place for that stall
  await expect.poll(() => page.locator('[data-calm-stall="le-tigre-cakes"]').evaluate((el) => Math.round(el.getBoundingClientRect().top)), READY).toBeLessThan(120);
  await expect.poll(() => page.locator('[data-calm-stall="le-tigre-cakes"]').evaluate((el) => Math.round(el.getBoundingClientRect().bottom))).toBeGreaterThan(0);
  await calmAndWhole(page);
});

test('during the pipeline warm-up, before ready', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as Window & { __filmThrow?: boolean };
    const watch = () => {
      // the world is in, the scene is warming its pipelines up: the stage is not ready yet
      // (the painting is verified: opening.way set; the warm-up follows it, before ready)
      if (w.__film?.opening.way && document.documentElement.dataset.stage === 'pending') w.__filmThrow = true;
      else if (document.documentElement.dataset.stage !== 'failed') requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await page.goto('/');
  await calmAndWhole(page);
});
