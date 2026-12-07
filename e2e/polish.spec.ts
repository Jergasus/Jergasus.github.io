import type { Page } from '@playwright/test';
import { CLOSE } from '@/features/film/liveTransition';
import { SHOP_STORY } from '@/features/film/shopTimeline';
import { HUD_COUNT, SPIKE_CLOCK as T, spikeFrameAt, type Layout } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Task 2b, the Igloo-grade polish (spec §8e, items 3-5), now in Le Tigre's
// stall story (spec §8g: the journey replaced the guided first story): the
// build HUD during the build, the disarm on hover or hold, and the warm
// open and close of the real site. (The opening's loader is the torii loader
// now: journey.spec.ts.)

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const LIVE = 'https://le-tigre-cakes.vercel.app';
const STORY = '?tienda=le-tigre-cakes';
const HOLD = (SHOP_STORY.hold[0] + SHOP_STORY.hold[1]) / 2;

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const state = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.shop.q,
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

/** Opens Le Tigre's story (a link to it), the camera's fly landed. */
async function atStory(page: Page) {
  await page.goto(`/${STORY}`);
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug === 'le-tigre-cakes' && !window.__film!.shop.flying), READY).toBe(true);
}

/** Scrolls the story to progress q and waits for its drawn q to arrive. */
async function scrollTo(page: Page, q: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, q);
  await expect.poll(async () => Math.abs((await state(page)).p - q), READY).toBeLessThan(0.0005);
}

/** A story q in the build where every HUD label is fully shown (from the pure timeline: the build on the spike clock). */
function hudPeak(layout: Layout): number {
  const [a, b] = SHOP_STORY.build;
  for (let s = T.pl; s < T.end; s += 1e-4) {
    const f = spikeFrameAt(s, layout);
    if (f.hud.every((h) => h === 1) && f.decode.every((d) => d === 1)) return a + ((s - T.pl) / (T.end - T.pl)) * (b - a) + 2e-4;
  }
  throw new Error('no q shows the whole HUD');
}

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 }, layout: 'mobile' as Layout, size: '390 × 844' },
  { name: '1440', viewport: { width: 1440, height: 900 }, layout: 'desktop' as Layout, size: '1440' },
] as const;

/* ------------------------------------------------------------ item 3: the HUD */

for (const { name, viewport, layout, size } of SIZES) {
  test(`the build HUD labels the pieces during the build, then fades (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await atStory(page);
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
    // Review 5c m8: the sumi leader and the dot's ring carry a washi halo, so they read over Le Tigre's near-black page.
    const halo = await hud.evaluate((el) => ({
      leader: getComputedStyle(el.querySelector('.film-hud__leader path')!).filter,
      dot: getComputedStyle(el.querySelector('.film-hud__dot')!).boxShadow,
    }));
    expect(halo.leader).toContain('drop-shadow');
    expect(halo.dot).toMatch(/inset/);
    // Gone once the page has settled.
    await scrollTo(page, HOLD);
    for (let i = 0; i < HUD_COUNT; i++) await expect(labels.nth(i)).toHaveCSS('opacity', '0');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('the HUD speaks the visitor’s language', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/${STORY}`);
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug === 'le-tigre-cakes' && !window.__film!.shop.flying), READY).toBe(true);
  await scrollTo(page, hudPeak('desktop'));
  await expect(page.locator('[data-film-hud] [data-hud-text]')).toHaveText(['HEADER', 'IMAGE', 'TEXT', 'BUTTONS ✓', '1440']);
});

/* ------------------------------------------------------------ item 4: the disarm */

async function atAlive(page: Page) {
  await atStory(page);
  await scrollTo(page, HOLD);
  await expect.poll(async () => (await state(page)).explore, READY).toBe(1);
  // Settled (the story's q damps toward the scroll): the frame a close must come back to.
  await expect.poll(() => page.evaluate(() => Math.abs(window.__film!.shop.q - window.__film!.shop.target)), READY).toBeLessThan(1e-6);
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
      expect(new URL(page.url()).search).toBe(STORY);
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

// The build HUD needs the fly build's page: with a slow shot the story holds at the end of its dive (no
// label shows over an empty sketch), then the labels decode as the page flies in.
test('a slow shot: no HUD label over an empty sketch; the story holds, then builds with its labels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let release: () => void = () => undefined;
  const arrived = new Promise<void>((done) => (release = done));
  await page.route('**/film/shots/le-tigre-cakes.*', async (route) => {
    await arrived;
    await route.continue();
  });
  await atStory(page);
  const peak = hudPeak('desktop');
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, peak);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.held), READY).toBe(true);
  await page.waitForTimeout(600);
  const labels = page.locator('[data-film-hud] [data-hud-label]');
  for (let i = 0; i < HUD_COUNT; i++) await expect(labels.nth(i)).toHaveCSS('opacity', '0');
  release();
  await expect.poll(async () => Math.abs((await state(page)).p - peak), READY).toBeLessThan(0.0005);
  for (let i = 0; i < HUD_COUNT; i++) await expect(labels.nth(i)).toHaveCSS('opacity', '1');
});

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
