import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BEATS, JOURNEY_END } from '@/content/story';
import { CUT, SWAP, createInkPath, toPlaza, type InkData } from '@/features/film/ink/path';
import type { Layout } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Task 4d (spec §8i): the film is the ink world, all real time. A hanging scroll unrolls while the world
// loads (the loader), scrolling pushes into its painting, which becomes the 3D world; a short climb up the
// stairs into the clouds, a hidden cut, and the clouds part onto the plaza, where the hub's mechanics live.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const data = toPlaza(JSON.parse(readFileSync(join(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData);
const path = createInkPath(data);
/** p for a journey progress u (the journey runs over p 0 .. JOURNEY_END). */
const pAt = (u: number) => u * JOURNEY_END;

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      seq: f.frame.seq,
      plaza: f.frame.plaza,
      onScroll: f.onScroll,
      opening: { ...f.opening },
      eye: [...f.eye],
      view: structuredClone(f.view),
      layout: f.layout,
      fps: f.fps,
      drawCalls: f.drawCalls,
      maxDrawCalls: f.maxDrawCalls,
      plazaAt: f.plazaAt,
    };
  });

/** Scrolls the film to progress p and waits for the damped p to arrive. */
async function scrollTo(page: Page, p: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await expect.poll(async () => Math.abs((await film(page)).p - p), READY).toBeLessThan(0.0003);
}

/* ------------------------------------------------------------ the opening */

test.describe('the opening: the hanging scroll is the loader', () => {
  test('the film opens on the scroll, which never runs ahead of the load and opens as soon as the world is in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Hold the world back: the scroll waits, partly unrolled, on the dark wall.
    let release: () => void = () => undefined;
    const arrived = new Promise<void>((done) => (release = done));
    await page.route('**/film/ink/world.pk.glb', async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto('/');
    await expect.poll(async () => (await page.evaluate(() => window.__film?.canvas)) ?? false, READY).toBe(true);
    await expect(page.locator('[data-film-canvas]')).toHaveCSS('visibility', 'visible');
    await page.waitForTimeout(1500);
    const waiting = await film(page);
    expect(waiting.onScroll).toBe(true);
    expect(waiting.opening.paintedAt).toBe(-1);
    expect(waiting.opening.open).toBeGreaterThan(0);
    expect(waiting.opening.open).toBeLessThanOrEqual(0.1 + 0.82 * waiting.opening.load + 1e-6);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'pending');
    // The world arrives: the film is ready at once, and the scroll hangs fully open within a second.
    release();
    await waitReady(page);
    const t = await page.evaluate(() => performance.now() - window.__film!.opening.paintedAt);
    expect(t).toBeLessThan(1000);
    await expect.poll(async () => (await film(page)).opening.open, { timeout: 2000 }).toBe(1);
  });

  test('scrolling pushes into the painting, then the world is drawn from the painting\'s view', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitReady(page);
    expect((await film(page)).onScroll).toBe(true);
    await scrollTo(page, pAt(SWAP * 0.5));
    expect((await film(page)).onScroll).toBe(true);
    await scrollTo(page, pAt(SWAP + 0.02));
    await expect.poll(async () => (await film(page)).onScroll).toBe(false);
    // and back up into the scroll
    await scrollTo(page, 0);
    await expect.poll(async () => (await film(page)).onScroll).toBe(true);
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('there is no opening at all: the calm page, no 3D, nothing of the ink world fetched', async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/film/ink/')) asked.push(r.url());
      });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
      await page.waitForTimeout(1000);
      await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
      expect(asked).toEqual([]);
    });
  });
});

/* ------------------------------------------------------------ the journey's camera */

for (const { width, height, layout } of [
  { width: 390, height: 844, layout: 'mobile' as Layout },
  { width: 1440, height: 900, layout: 'desktop' as Layout },
]) {
  test(`the camera follows the ink path, never rolls, and lands on the hub's camera (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await waitReady(page);
    for (const u of [SWAP + 0.05, 0.3, 0.5, CUT - 0.02, CUT + 0.05, 0.8, 0.97]) {
      await scrollTo(page, pAt(u));
      const f = await film(page);
      const want = path.pose(f.seq, layout);
      f.eye.forEach((v, i) => expect(v, `u ${u} [${i}]`).toBeCloseTo(want.position[i], 3));
      // No roll: the camera's right is level.
      const [x, y, z, w] = f.view.quaternion;
      const rightY = 2 * (x * y + w * z);
      expect(Math.abs(rightY), `u ${u} roll`).toBeLessThan(1e-4);
    }
    await scrollTo(page, 1);
    await expect.poll(async () => (await film(page)).plaza).toBe(true);
    // (once the arrival's pan hint has played: the camera back on the arrival view)
    await expect.poll(() => page.evaluate(() => window.__film!.hub.hinted && window.__film!.hub.peek === 0), READY).toBe(true);
    const end = path.pose(1, layout);
    (await film(page)).eye.forEach((v, i) => expect(v).toBeCloseTo(end.position[i], 3));
  });
}

/* ------------------------------------------------------------ budgets */

test.describe('budgets', () => {
  test('the LCP is the HTML text, at first paint', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'largest-contentful-paint is Chromium\'s');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const lcp = await page.evaluate(
      () =>
        new Promise<{ name: boolean; at: number }>((done) => {
          new PerformanceObserver((list) => {
            const e = list.getEntries().at(-1) as PerformanceEntry & { element?: Element };
            done({ name: e.element?.hasAttribute('data-film-name') ?? false, at: e.startTime });
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        }),
    );
    expect(lcp.name).toBe(true);
    expect(lcp.at).toBeLessThan(2500);
  });

  // The ink world beyond three.js (spec §8i): ≤ ~1 MB gzipped. Everything the phone fetches on its way to the
  // plaza except the page itself (its HTML, JS, CSS and fonts: the 3D chunk has its own budget).
  test('a phone\'s whole way to the plaza fetches within 1 MB, and nothing of the retired frames or photoreal plaza', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'resource sizes are read through Chromium\'s resource timing');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 1);
    await expect.poll(async () => (await film(page)).plazaAt, READY).toBeGreaterThan(0);
    const sizes = await page.evaluate(() => {
      const at = window.__film!.plazaAt;
      const out: Record<string, number> = {};
      for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        const path = new URL(e.name).pathname;
        if (e.startTime > at || path.startsWith('/_next/') || /\.(woff2?|ico|svg)$/.test(path)) continue;
        out[path] = Math.max(out[path] ?? 0, e.encodedBodySize);
      }
      return out;
    });
    for (const f of ['data.json', 'world.pk.glb', 'torii.pk.glb', 'noren.webp']) expect(Object.keys(sizes), f).toContain(`/film/ink/${f}`);
    expect(Object.keys(sizes).filter((p) => /^\/film\/(plaza|journey|shots)\//.test(p))).toEqual([]);
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    test.info().annotations.push({ type: 'phone way to the plaza', description: `${total} B on the wire: ${JSON.stringify(sizes)}` });
    console.log(`phone way to the plaza: ${total} B on the wire ${JSON.stringify(sizes)}`);
    expect(total).toBeLessThanOrEqual(1_000_000);
  });

  test('the lazy 3D chunk stays within 250 KB gzip', () => {
    const dir = join(process.cwd(), 'out/_next/static/chunks');
    test.skip(!existsSync(dir), 'no production build in out/');
    const chunks = readdirSync(dir, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.js'))
      .map((f) => join(dir, f));
    // The scene's chunk: the one with the ink world's shared uniforms.
    const scene = chunks.filter((f) => readFileSync(f, 'utf8').includes('uRevealC'));
    expect(scene.length).toBeGreaterThan(0);
    for (const f of scene) {
      const gz = gzipSync(readFileSync(f)).length;
      test.info().annotations.push({ type: 'lazy 3D chunk', description: `${f.split('/').pop()}: ${gz} B gzip` });
      console.log(`lazy 3D chunk ${f.split('/').pop()}: ${gz} B gzip`);
      expect(gz).toBeLessThanOrEqual(250 * 1024);
    }
  });

  // Sampled on a desktop, on the GPU (playwright.config.ts): the runtime monitor's frame rate over its window.
  test('the frame rate holds on a desktop, along the journey and on the plaza; draw calls stay under 60', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitReady(page);
    const fps: Record<string, number> = {};
    for (const b of BEATS.filter((x) => x.to > x.from)) {
      const p = (b.from + b.to) / 2;
      await scrollTo(page, p);
      await page.waitForTimeout(2200);
      fps[b.id] = (await film(page)).fps;
    }
    const f = await film(page);
    test.info().annotations.push({ type: 'fps (1440)', description: JSON.stringify(fps) });
    console.log(`fps at 1440: ${JSON.stringify(fps)}; max draw calls ${f.maxDrawCalls}`);
    for (const [id, v] of Object.entries(fps)) expect(v, id).toBeGreaterThanOrEqual(30);
    expect(f.maxDrawCalls).toBeLessThan(60);
  });

  test('the journey makes no third-party request', async ({ page, baseURL }) => {
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 1);
    await page.waitForLoadState('networkidle');
    expect(urls.filter((u) => new URL(u).origin !== new URL(baseURL!).origin)).toEqual([]);
  });
});
