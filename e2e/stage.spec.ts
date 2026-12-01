import type { Page } from '@playwright/test';
import { SECTION_ORDER, type SectionId } from '@/content/showcase';
import { frameAt, sectionProgress, shownDressing, type StageFrame } from '@/features/stage/director';
import { expect, test } from './fixtures';

// The live clay shop (spec §7, §8.1). Headless Chromium has WebGL through
// SwiftShader, so the whole gate runs here: the scene lazy-loads on idle after
// `load`, marks <html data-stage="ready"> after its first frame, and the
// scroll director poses and dresses the shop. window.__stage (typed in
// src/features/stage/state.ts) exists only in the E2E build.

// SwiftShader compiles shaders on the CPU: the first frame can take a while.
test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
/** Damped values settle within this of the director's frame. */
const NEAR = 0.02;

const html = (page: Page) => page.locator('html');
const waitReady = (page: Page) => expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
const stage = (page: Page) => page.evaluate(() => window.__stage ?? null);
const frame = (page: Page) => page.evaluate(() => (window.__stage ? structuredClone(window.__stage.frame) : null));

/** Where the director wants the shop for the current scroll (Desktop Chrome is 1280 wide: the desktop layout). */
async function target(page: Page): Promise<StageFrame> {
  const { rects, vh } = await page.evaluate((ids) => {
    const list = ids.map((id) => {
      // The same anchor as the Director: the section, or its `[data-stage-span]` part.
      const stop = document.querySelector(`[data-stage-stop="${id}"]`)!;
      const r = (stop.querySelector('[data-stage-span]') ?? stop).getBoundingClientRect();
      return { top: r.top, height: r.height };
    });
    return { rects: list, vh: window.innerHeight };
  }, [...SECTION_ORDER]);
  const { index, progress } = sectionProgress(rects, vh);
  return frameAt(index, progress, 'desktop');
}

/** The largest gap between the live (damped) frame and the director's, 0 when settled. */
async function offTarget(page: Page): Promise<number> {
  const want = await target(page);
  const got = await frame(page);
  if (!got) return Infinity;
  if (shownDressing(got) !== shownDressing(want) || got.section !== want.section || got.visible !== want.visible) return Infinity;
  const keys = ['shutter', 'door', 'explode', 'lights', 'dressingMix'] as const;
  let worst = 0;
  for (const k of keys) worst = Math.max(worst, Math.abs(got[k] - want[k]));
  for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(got.pose.position[i] - want.pose.position[i]));
  worst = Math.max(worst, Math.abs(got.pose.scale - want.pose.scale), Math.abs(got.pose.rotationY - want.pose.rotationY));
  return worst;
}

/** Centres a section in the view, instantly (smooth scrolling can drop a jump on a loaded machine). */
const centre = (page: Page, id: SectionId) =>
  page.evaluate((section) => {
    const rect = document.getElementById(section)!.getBoundingClientRect();
    window.scrollTo({ top: rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2, behavior: 'instant' });
  }, id);

test('the shop loads behind the copy on a transparent canvas', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const host = page.locator('[data-stage-canvas]');
  await expect(host.locator('canvas')).toHaveCount(1);
  await expect(host).toHaveAttribute('aria-hidden', 'true');
  await expect(host).toHaveCSS('pointer-events', 'none');
  expect((await stage(page))?.tier).toBe('full');
  // The colour belongs to each section: it moves to the section's own ::before, under the canvas.
  await expect(page.locator('#hero')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await page.locator('#hero').evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe('rgb(14, 26, 61)');
  // The stills stand in only for a static or failed stage.
  await expect(page.locator('[data-stage-still="hero"]')).toBeHidden();
});

test('at the opening the shutter rises with the scroll', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await centre(page, 'opening');
  const want = await target(page);
  expect(want.section).toBe('opening');
  expect(want.shutter).toBeGreaterThan(0.2);
  expect(want.shutter).toBeLessThan(1);
  await expect.poll(async () => Math.abs((await frame(page))!.shutter - (await target(page)).shutter), READY).toBeLessThan(NEAR);
});

test('Le Tigre dresses the shop and puts its site in the window', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await centre(page, 'le-tigre-cakes');
  await expect.poll(async () => (await frame(page))?.section, READY).toBe('le-tigre-cakes');
  await expect.poll(async () => offTarget(page), READY).toBeLessThan(NEAR);
  const f = (await frame(page))!;
  expect(f.dressing).toBe('le-tigre-cakes');
  expect(shownDressing(f)).toBe('le-tigre-cakes');
  expect(f.screen).toBe('le-tigre-cakes');
});

// Review Focus 1: index jumps fired back to back settle on the director's frame, the dressing included.
test('the section index jumps process → hero → contact at once and the shop follows', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  for (const id of ['process', 'hero', 'contact'] as const) await page.locator(`[data-section-index] a[href="#${id}"]`).click();
  await expect.poll(async () => (await target(page)).section, READY).toBe('contact');
  await expect.poll(async () => offTarget(page), READY).toBeLessThan(NEAR);
  const f = (await frame(page))!;
  expect(f.section).toBe('contact');
  expect([0, 1]).toContain(Math.round(f.dressingMix * 1000) / 1000);
});

// Review Focus 2: a deep link snaps; the very first read after ready is already dressed.
test('a deep link to Los 3 Toboganes is dressed from the first frame', async ({ page }) => {
  await page.goto('/#los-3-toboganes');
  await waitReady(page);
  // The very first read: already on the director's frame, not damping in from the top.
  expect(await offTarget(page)).toBeLessThan(NEAR);
  const f = (await frame(page))!;
  expect(f.section).toBe('los-3-toboganes');
  expect(shownDressing(f)).toBe('los-3-toboganes');
  expect(f.screen).toBe('los-3-toboganes');
});

test('coming back from a case page snaps the shop again', async ({ page }) => {
  await page.goto('/#le-tigre-cakes');
  await waitReady(page);
  await page.locator('#le-tigre-cakes a[href="/work/le-tigre-cakes/"]').click();
  await expect(page).toHaveURL(/\/work\/le-tigre-cakes\/$/);
  await expect(page.locator('[data-stage-canvas]')).toHaveCount(0);
  await page.goBack();
  await waitReady(page);
  expect(shownDressing((await frame(page))!)).toBe('le-tigre-cakes');
});

test('the shop hides for the products and stays under 60 draw calls everywhere', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const calls: Record<string, number> = {};
  for (const id of SECTION_ORDER) {
    await centre(page, id);
    await expect.poll(async () => offTarget(page), READY).toBeLessThan(NEAR);
    // Two more frames, so the count is of a frame drawn at this pose.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    calls[id] = (await stage(page))!.drawCalls;
  }
  console.log('draw calls per section', JSON.stringify(calls));
  for (const id of SECTION_ORDER) expect(calls[id], id).toBeLessThan(60);
  for (const id of SECTION_ORDER) if (id !== 'products') expect(calls[id], id).toBeGreaterThan(10);
  expect(calls.products).toBeLessThan(5);
});

// Each section paints its own colour (under the canvas) and scrolls with it: at a hand-over the copy
// still sits on its own section's colour, never on a cross-fade of two.
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`section colours at ${viewport.width}`, () => {
    test.use({ viewport });

    test('the copy sits on its own section colour at 90% of a section', async ({ page }) => {
      await page.goto('/');
      await waitReady(page);
      await expect(page.locator('[data-stage-backdrop]')).toHaveCount(0);
      for (const id of ['products', 'le-tigre-cakes'] as const) {
        await page.evaluate((section) => {
          const r = document.getElementById(section)!.getBoundingClientRect();
          window.scrollTo({ top: r.top + window.scrollY + r.height * 0.9 - window.innerHeight / 2, behavior: 'instant' });
        }, id);
        const seen = await page.evaluate((section) => {
          const el = document.getElementById(section)!;
          const texts = [...el.querySelectorAll<HTMLElement>('[data-card] p, [data-card] h2, .product__line, .product__name')].filter((t) => {
            const r = t.getBoundingClientRect();
            const y = r.top + r.height / 2;
            return r.height > 0 && y > 0 && y < window.innerHeight;
          });
          const owners = texts.map((t) => {
            const r = t.getBoundingClientRect();
            const hit = document.elementsFromPoint(r.left + Math.min(8, r.width / 2), r.top + r.height / 2);
            return hit.find((e) => e.matches('[data-backdrop]'))?.id ?? null;
          });
          return {
            texts: texts.length,
            owners,
            own: getComputedStyle(el, '::before').backgroundColor,
            bg: getComputedStyle(el).backgroundColor,
          };
        }, id);
        const token = await page.evaluate((section) => {
          const name = document.getElementById(section)!.dataset.backdrop!;
          return getComputedStyle(document.documentElement).getPropertyValue(`--bd-${name}`).trim();
        }, id);
        expect(seen.texts, id).toBeGreaterThan(0);
        expect(new Set(seen.owners), id).toEqual(new Set([id]));
        expect(seen.own, id).toBe(rgb(token));
        expect(seen.bg, id).toBe('rgba(0, 0, 0, 0)');
      }
    });
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('stays static: no canvas, the stills and colours stay', async ({ page }) => {
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(2500);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await expect(page.locator('[data-stage-still="hero"]')).toBeVisible();
    await expect(page.locator('#hero')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });
});

test('low memory gets the lite tier, not the static one', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
  });
  await page.goto('/');
  await waitReady(page);
  expect((await stage(page))?.tier).toBe('lite');
});

test('a shop.glb that fails to load leaves the page whole', async ({ page }) => {
  await page.route('**/shop/shop.glb', (route) => route.abort());
  await page.goto('/');
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('[data-stage-canvas]')).toHaveCount(0);
  await expect(page.locator('#hero h1')).toBeVisible();
  await expect(page.locator('[data-stage-still="hero"]')).toBeVisible();
});

// On demand: a settled shop draws nothing; scrolling wakes it and it draws until it settles again.
test('a settled shop stops drawing and a scroll wakes it', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await centre(page, 'le-tigre-cakes');
  // Once everything has eased in (rail, glass), the clock stops: no frames are drawn.
  const still = async () => {
    const before = (await stage(page))!.time;
    await page.waitForTimeout(600);
    return (await stage(page))!.time === before;
  };
  await expect.poll(still, READY).toBe(true);
  const settled = (await stage(page))!.time;
  expect(await offTarget(page)).toBeLessThan(NEAR);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await stage(page))!.time, READY).toBeGreaterThan(settled);
  await expect.poll(async () => offTarget(page), READY).toBeLessThan(NEAR);
});

// A background tab stops rendering (frameloop "never").
test('a hidden tab stops the frames', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  expect((await stage(page))?.active).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await stage(page))?.active).toBe(false);
  await page.waitForTimeout(300);
  const before = (await stage(page))!.time;
  await page.waitForTimeout(600);
  expect((await stage(page))!.time).toBe(before);
});
