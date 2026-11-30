import type { Page } from '@playwright/test';
import { STOP_ORDER } from '@/content/stalls';
import { CAMERA_STOPS } from '@/features/street/layout';
import { poseAt } from '@/features/street/rail';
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

/** How far the live camera is from the rail pose for the current scroll (m). The idle bob is ±1.2 cm. */
async function offRail(page: Page) {
  const { t, camera } = (await page.evaluate(() => ({ t: window.__street!.t, camera: window.__street!.camera })))!;
  const [x, y, z] = poseAt(t, CAMERA_STOPS).position;
  return Math.hypot(camera.x - x, camera.y - y, camera.z - z);
}
const SNAPPED = 0.05;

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
  // The camera itself, not just the scroll: already on the 三 pose, not walking in from the entrance.
  await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);
  const sakurai = CAMERA_STOPS[STOP_ORDER.indexOf('sakurai')].position;
  const camera = (await street(page))!.camera;
  expect(Math.abs(camera.z - sakurai[2])).toBeLessThan(SNAPPED);
});

// Review Focus 1 again, after a remount: leave for a case study and come back.
test('coming back from a case study snaps the camera again', async ({ page }) => {
  await page.goto('/#sakurai');
  await waitReady(page);
  await page.locator('#sakurai a[href="/work/sakurai/"]').click();
  await expect(page).toHaveURL(/\/work\/sakurai\/$/);
  await expect(page.locator('[data-street-canvas]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#sakurai$/);
  await waitReady(page);
  expect(await nearStall(page)).toBe('sakurai');
  await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);
});

// The 3D fails after the gate passed: the page carries on without it.
test('a street.glb that fails to load leaves the page whole', async ({ page }) => {
  await page.route('**/street/street.glb', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-street', 'failed', READY);
  await expect(page.locator('[data-street-canvas]')).toHaveCount(0);
  await expect(page.locator('#entrance h1')).toBeVisible();
  await expect(page.locator('[data-stall-index]')).toBeVisible();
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
  const before = (await street(page))!.camera.z;
  await page.keyboard.press('Enter');
  await expect.poll(() => nearStall(page), READY).toBe('rally-voley');
  // The camera walks there: it leaves the entrance and settles on the 四 pose.
  const stopZ = CAMERA_STOPS[STOP_ORDER.indexOf('rally-voley')].position[2];
  await expect.poll(async () => Math.abs((await street(page))!.camera.z - stopZ), READY).toBeLessThan(0.1);
  expect(Math.abs(before - stopZ)).toBeGreaterThan(5);
  await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);
});

// Task 8: a stall's site plays on its counter only while the camera is near it.
test.describe('stall screens', () => {
  const loaded = (page: Page) => page.evaluate(() => [...window.__street!.screensLoaded]);

  test('load only for the stall you are at', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    expect(await loaded(page)).toEqual([]);

    await page.locator('#questday').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect.poll(() => nearStall(page), READY).toBe('questday');
    await expect.poll(() => loaded(page), READY).toContain('questday');
    expect(await loaded(page)).not.toContain('sakurai');
  });

  test('a fast scroll past a stall does not kill its screen', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    // Instant jumps to a section's centre (smooth scrolling can drop a second jump on a loaded machine).
    const go = (id: string) =>
      page.evaluate((stall) => {
        const rect = document.getElementById(stall)!.getBoundingClientRect();
        window.scrollTo({ top: rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2, behavior: 'instant' });
      }, id);
    await go('questday');
    await expect.poll(() => nearStall(page), READY).toBe('questday');
    await expect.poll(() => loaded(page), READY).toContain('questday');
    // Past it and back before play() settles: pause() aborts the pending play().
    await go('sakurai');
    await expect.poll(() => nearStall(page), READY).toBe('sakurai');
    await page.waitForTimeout(60);
    await go('questday');
    await expect.poll(() => nearStall(page), READY).toBe('questday');
    await page.waitForTimeout(800);
    expect(await loaded(page)).toContain('questday');
    expect(await page.evaluate(() => [...window.__street!.screensFailed])).toEqual([]);
  });

  test('a deep link to the still stall loads no video', async ({ page }) => {
    await page.goto('/#rally-voley');
    await waitReady(page);
    expect(await nearStall(page)).toBe('rally-voley');
    await page.waitForTimeout(500);
    expect(await loaded(page)).toEqual([]);
  });

  test.describe('lite tier', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
      });
    });

    test('shows posters only: no video ever loads', async ({ page }) => {
      await page.goto('/#questday');
      await waitReady(page);
      expect((await street(page))?.tier).toBe('lite');
      expect(await nearStall(page)).toBe('questday');
      await page.waitForTimeout(800);
      expect(await loaded(page)).toEqual([]);
    });
  });
});

// Task 9: floating stall names, the desktop look-around and the lantern loader.
test.describe('stall labels', () => {
  const label = (page: Page, id: string) => page.locator(`[data-stall-label="${id}"]`);

  test('only the stalls within one stop of you are named', async ({ page }) => {
    await page.goto('/#questday');
    await waitReady(page);
    await expect(label(page, 'questday')).toBeVisible(READY);
    await expect(label(page, 'questday')).toContainText('QuestDay');
    await expect(label(page, 'yokaido')).toBeHidden();
    // Decorative duplicates of the headings: nothing for a screen reader.
    await expect(page.locator('[data-stall-labels]')).toHaveAttribute('aria-hidden', 'true');
    const box = await label(page, 'questday').boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  });

  test('walking on swaps which names are lit', async ({ page }) => {
    await page.goto('/#questday');
    await waitReady(page);
    await expect(label(page, 'questday')).toBeVisible(READY);
    await page.locator('#yokaido').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect.poll(() => nearStall(page), READY).toBe('yokaido');
    await expect(label(page, 'yokaido')).toBeVisible(READY);
    await expect(label(page, 'questday')).toBeHidden(READY);
  });

  test('the empty stall is named too, the shrine is not', async ({ page }) => {
    await page.goto('/#tu-negocio');
    await waitReady(page);
    await expect(label(page, 'tu-negocio')).toBeVisible(READY);
    await expect(page.locator('[data-stall-label]')).toHaveCount(6);
  });

  test.describe('static tier', () => {
    test.use({ reducedMotion: 'reduce' });

    test('has no labels and no loader', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-street', 'static');
      await expect(page.locator('[data-stall-label]')).toHaveCount(0);
      await expect(page.locator('[data-lantern-loader]')).toHaveCount(0);
    });
  });
});

test.describe('look-around', () => {
  test('a fine pointer turns the view a few degrees and never moves the camera', async ({ page }) => {
    await page.goto('/#questday');
    await waitReady(page);
    const look = () => page.evaluate(() => ({ ...window.__street!.look }));
    expect((await look()).yaw).toBeCloseTo(0, 6);

    const { width, height } = page.viewportSize()!;
    await page.mouse.move(width - 2, 2);
    await expect.poll(async () => (await look()).yaw, READY).toBeGreaterThan(0.06);
    const turned = await look();
    expect(turned.yaw).toBeLessThanOrEqual((4 * Math.PI) / 180 + 1e-6);
    expect(turned.pitch).toBeGreaterThan(0.03);
    expect(turned.pitch).toBeLessThanOrEqual((2.5 * Math.PI) / 180 + 1e-6);
    await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);

    await page.mouse.move(width / 2, height / 2);
    await expect.poll(async () => Math.abs((await look()).yaw), READY).toBeLessThan(0.005);
  });

  test.describe('no fine pointer', () => {
    test.use({ hasTouch: true, isMobile: true });

    test('never looks around', async ({ page }) => {
      await page.goto('/#questday');
      await waitReady(page);
      await page.touchscreen.tap(20, 20);
      await page.waitForTimeout(500);
      const look = await page.evaluate(() => ({ ...window.__street!.look }));
      expect(look).toEqual({ yaw: 0, pitch: 0 });
    });
  });
});

test.describe('lantern loader', () => {
  test('draws behind the hero text while the street loads, then steps away', async ({ page }) => {
    await page.route('**/street/street.glb', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-street', 'pending');
    const loader = page.locator('[data-lantern-loader]');
    await expect(loader).toBeVisible();
    await expect(loader).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#entrance h1')).toBeVisible();
    // Behind the copy: the loader never takes a click from the hero.
    await expect(loader).toHaveCSS('pointer-events', 'none');
    // Never stuck at nothing: the creep gives it a few percent.
    await expect.poll(() => loader.getAttribute('data-progress')).not.toBe('0');

    await waitReady(page);
    await expect(loader).toBeHidden();
  });
});

// Task 10: the living street (spec §8.4). Wind, people and stall idle life all
// run from one clock; the life layer must stay inside the draw-call budget.
test.describe('life layer', () => {
  test('the clock runs and the full tier fills the street with people', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    const first = (await street(page))!.time;
    await page.waitForTimeout(500);
    expect((await street(page))!.time).not.toBe(first);
    // The life clock follows the street clock.
    expect((await street(page))!.lifeTime).toBeGreaterThan(0);
    expect((await street(page))!.crowd).toBe(24);
  });

  test('stays under 100 draw calls at the entrance, 一, 三 and the shrine', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    const calls: Record<string, number> = {};
    for (const stop of ['entrance', 'le-tigre-cakes', 'sakurai', 'shrine']) {
      await page.evaluate((id) => {
        const el = document.querySelector(`[data-street-stop="${id}"]`)!;
        const rect = el.getBoundingClientRect();
        const top = id === 'entrance' ? 0 : rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2;
        window.scrollTo({ top, behavior: 'instant' });
      }, stop);
      await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);
      await page.waitForTimeout(300);
      calls[stop] = (await street(page))!.drawCalls;
    }
    expect(Math.min(...Object.values(calls))).toBeGreaterThan(0);
    expect(Math.max(...Object.values(calls)), JSON.stringify(calls)).toBeLessThan(100);
  });

  test('keeps the sight line to a stall screen clear of people', async ({ page }) => {
    // At life time 11 s a walker crosses the line from the 二 stop to QuestDay's screen (seeded crowd, crowd-paths.ts).
    await page.goto('/?still=11#questday');
    await waitReady(page);
    await expect.poll(() => offRail(page), READY).toBeLessThan(SNAPPED);
    const sight = () => page.evaluate(() => ({ ...window.__street!.sight }));
    await expect.poll(async () => (await sight()).stall, READY).toBe('questday');
    await expect.poll(async () => (await sight()).inCorridor, READY).toBeGreaterThanOrEqual(1);
    // Whoever stands in the line is dissolved, never drawn whole over the screen.
    expect((await sight()).opaque).toBe(0);
  });

  test('?still= freezes the life clock for captures', async ({ page }) => {
    await page.goto('/?still=12.5');
    await waitReady(page);
    expect((await street(page))!.lifeTime).toBe(12.5);
    await page.waitForTimeout(500);
    expect((await street(page))!.lifeTime).toBe(12.5);
  });

  test.describe('lite tier', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
      });
    });

    test('has fewer people', async ({ page }) => {
      await page.goto('/');
      await waitReady(page);
      expect((await street(page))!.crowd).toBe(10);
    });
  });
});
