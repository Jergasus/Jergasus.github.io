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

/** Everything a visitor acts on stays on the page when the stage fails: the CTAs and the stills. */
async function expectWholePage(page: Page) {
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('[data-stage-canvas]')).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('#hero h1')).toBeVisible();
  await expect(page.locator('[data-stage-still="hero"]')).toBeVisible();
  for (const id of ['le-tigre-cakes', 'los-3-toboganes', 'process', 'contact', 'opening']) {
    await expect(page.locator(`[data-stage-still="${id}"]`), id).toBeVisible();
  }
  const ctas = page.locator('main a.btn, .case-card__actions :is(a, button)');
  expect(await ctas.count()).toBeGreaterThanOrEqual(4);
  for (const cta of await ctas.all()) await expect(cta).toBeVisible();
  // The hero's still is in the page and decoded: the shop is there, drawn.
  const img = page.locator('#hero [data-stage-still] img');
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
}

// Review Focus 3: whatever goes wrong with the 3D (a missing kit or lightmap at load, a lost GL context
// after ready), the page stays whole: the renders take the shop's place.
const loseContext = async (page: Page) => {
  await waitReady(page);
  await expect(page.locator('[data-stage-canvas] canvas')).toHaveCount(1);
  await page.evaluate(() => {
    const canvas = document.querySelector('[data-stage-canvas] canvas') as HTMLCanvasElement;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext;
    gl.getExtension('WEBGL_lose_context')!.loseContext();
  });
};
const FAILURES: { name: string; before?: (page: Page) => Promise<unknown>; after?: (page: Page) => Promise<unknown> }[] = [
  { name: 'a shop.glb that fails to load', before: (page) => page.route('**/shop/shop.glb', (route) => route.abort()) },
  { name: 'a shop.glb that is a 404', before: (page) => page.route('**/shop/shop.glb', (route) => route.fulfill({ status: 404, body: 'x' })) },
  { name: 'a lightmap that is a 404', before: (page) => page.route('**/shop/lightmap-0.webp', (route) => route.fulfill({ status: 404, body: 'x' })) },
  { name: 'a lost WebGL context after ready', after: loseContext },
];
for (const { name, before, after } of FAILURES) {
  test(`${name} leaves the page whole`, async ({ page }) => {
    await before?.(page);
    await page.goto('/');
    await after?.(page);
    await expectWholePage(page);
  });
}

// On demand: a settled shop draws nothing; scrolling wakes it and it draws until it settles again.
// (At a case the window's clip asks for its frames: see the next test.)
test('a settled shop stops drawing and a scroll wakes it', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await centre(page, 'process');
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

// A playing clip draws only its own frames; scrolled off the glass it pauses and the loop rests.
test('the window clip keeps the loop drawing only while it plays', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await centre(page, 'le-tigre-cakes');
  await expect.poll(async () => (await frame(page))?.screen, READY).toBe('le-tigre-cakes');
  const playable = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"') !== '');
  test.skip(!playable, 'This Chromium cannot play H.264: the window shows posters and never draws for a clip');
  await expect.poll(async () => (await stage(page))!.screensLoaded, READY).toContain('le-tigre-cakes');
  // Settled, yet the clock runs: each new video frame asks for a frame.
  await expect.poll(async () => offTarget(page), READY).toBeLessThan(NEAR);
  const before = (await stage(page))!.time;
  await page.waitForTimeout(800);
  expect((await stage(page))!.time).toBeGreaterThan(before);
  await centre(page, 'process');
  await settled(page);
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

/** Stops drawing once settled: the clock holds still over 600 ms. */
async function settled(page: Page) {
  const still = async () => {
    const before = (await stage(page))!.time;
    await page.waitForTimeout(600);
    return (await stage(page))!.time === before;
  };
  await expect.poll(still, READY).toBe(true);
}

const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

// The loop comes back from "never" on its own: no scroll or pointer is needed for the first frame.
test('a tab shown again draws its first frame at once', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await settled(page);
  await setHidden(page, true);
  await expect.poll(async () => (await stage(page))?.active).toBe(false);
  await page.waitForTimeout(300);
  const before = (await stage(page))!.time;
  await setHidden(page, false);
  await expect.poll(async () => (await stage(page))!.time, READY).toBeGreaterThan(before);
});

test.describe('sign loader', () => {
  /** Holds shop.glb until `release()`, so the stage stays pending. */
  async function holdShop(page: Page) {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    await page.route('**/shop/shop.glb', async (route) => {
      await held;
      await route.continue();
    });
    return () => release();
  }

  test('reads the localized sign while the shop loads, lights its letters with the progress, then fades', async ({ page }) => {
    const release = await holdShop(page);
    await page.goto('/en/');
    await expect(html(page)).toHaveAttribute('data-stage', 'pending', READY);
    const loader = page.locator('[data-sign-loader]');
    await expect(loader).toBeVisible();
    await expect(loader).toHaveAttribute('aria-hidden', 'true');
    await expect(loader).toContainText('YOUR BUSINESS');
    const letters = loader.locator('[data-letter]');
    await expect(letters).toHaveCount('YOURBUSINESS'.length);
    // Half the shop in: half the letters are lit, in order.
    await page.evaluate(() => {
      window.__stage!.loadProgress = 0.5;
    });
    await expect.poll(() => loader.locator('[data-letter][data-on="true"]').count()).toBe(6);
    await expect(letters.first()).toHaveAttribute('data-on', 'true');
    await expect(letters.last()).toHaveAttribute('data-on', 'false');
    // The unlit tubes still read: a faint outline, about half opacity.
    const tubes = await loader.locator('.sign-loader__tubes').evaluate((el) => Number(getComputedStyle(el).strokeOpacity));
    expect(tubes).toBeGreaterThanOrEqual(0.45);
    expect(tubes).toBeLessThanOrEqual(0.55);
    release();
    await waitReady(page);
    await expect(loader).toBeHidden();
  });

  test('reads TU NEGOCIO in Spanish', async ({ page }) => {
    const release = await holdShop(page);
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'pending', READY);
    await expect(page.locator('[data-sign-loader]')).toContainText('TU NEGOCIO');
    await expect(page.locator('[data-sign-loader]')).toBeVisible();
    release();
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 375, height: 667 },
    { width: 1440, height: 900 },
  ]) {
    test(`never overlaps the headline at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const release = await holdShop(page);
      await page.goto('/');
      await expect(html(page)).toHaveAttribute('data-stage', 'pending', READY);
      await page.evaluate(() => document.fonts.ready);
      const sign = (await page.locator('[data-sign-loader] .sign-loader__frame').boundingBox())!;
      const h1 = (await page.locator('#hero h1').boundingBox())!;
      expect(sign.width).toBeGreaterThan(100);
      const apart = sign.y >= h1.y + h1.height || sign.y + sign.height <= h1.y || sign.x >= h1.x + h1.width || sign.x + sign.width <= h1.x;
      expect(apart, JSON.stringify({ sign, h1 })).toBe(true);
      // Inside the view.
      expect(sign.y + sign.height).toBeLessThanOrEqual(viewport.height);
      release();
    });
  }

  test('never shows on the static tier', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await expect(page.locator('[data-sign-loader]')).toBeHidden();
    await expect(page.locator('[data-lantern-loader]')).toHaveCount(0);
  });
});

// The pointer leaving the page eases the cursor light and the parallax back, with no other input.
test('the pointer leaving the page draws the light back to rest', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await page.mouse.move(300, 300);
  await expect.poll(async () => (await stage(page))!.pointer.active).toBe(true);
  await settled(page);
  const before = (await stage(page))!.time;
  await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })));
  expect((await stage(page))!.pointer.active).toBe(false);
  await expect.poll(async () => (await stage(page))!.time, READY).toBeGreaterThan(before);
  await settled(page);
});

// Phones: the touch light eases in once and then moves only with the scroll, so the loop idles.
test.describe('touch, 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the loop idles in the hero once the light has eased in', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    await settled(page);
    expect((await frame(page))!.section).toBe('hero');
  });

  test('settled at the process the loop stops drawing', async ({ page }) => {
    await page.goto('/#process');
    await waitReady(page);
    await settled(page);
    const calls = (await stage(page))!.drawCalls;
    const time = (await stage(page))!.time;
    await page.waitForTimeout(800);
    expect((await stage(page))!.time).toBe(time);
    expect((await stage(page))!.drawCalls).toBe(calls);
  });
});

// A phone held sideways (director.ts LANDSCAPE_QUERY): the copy keeps the left half, the shop
// stands right of it, and the index leaves the dock so it never covers an action.
test.describe('a phone held sideways (844 x 390)', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  /** The right edge of the section's copy, in CSS px. */
  const copyRight = (page: Page, selector: string) =>
    page.locator(selector).evaluate((el) => Math.max(...[...el.querySelectorAll('*')].map((n) => n.getBoundingClientRect().right)));

  for (const [id, copy, action] of [
    ['hero', '#hero .hero__copy', '#hero .hero__cta'],
    ['le-tigre-cakes', '#le-tigre-cakes .case-card', '#le-tigre-cakes .case-card .btn'],
  ] as const) {
    test(`${id}: the shop stands right of the copy and nothing covers the action`, async ({ page }) => {
      await page.goto(`/#${id}`);
      await waitReady(page);
      await expect(page.locator('[data-section-index]')).toBeHidden();
      await expect.poll(async () => (await stage(page))?.windowSpot.visible, READY).toBe(true);
      await expect.poll(async () => (await stage(page))!.windowSpot.x - (await copyRight(page, copy)), READY).toBeGreaterThan(80);
      const button = page.locator(action).first();
      const box = (await button.boundingBox())!;
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a, button')?.outerHTML ?? '', [box.x + box.width / 2, box.y + box.height / 2]);
      expect(hit).toBe(await button.evaluate((el) => el.outerHTML));
    });
  }
});
