import type { Page } from '@playwright/test';
import { BEATS, FEATURED, beatMid } from '@/content/story';
import { NEXT_PHASES, frameAt, type FilmFrame } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Beat 5 (spec §6): the camera pulls back out through the first site's window,
// glides down a short night street, dives into the next featured shop's window
// (featured[1] from the data, Los Tres Toboganes) and its site unfolds like
// folded paper, ending explorable like beat 4: a click or a tap opens the real
// site. The street kit and the next shot load lazily, as beat 4 plays.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const NEXT = BEATS.find((b) => b.id === 'next')!;
const BUILD = BEATS.find((b) => b.id === 'build')!;
const LIVE = 'https://los-3-toboganes.vercel.app';

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 } },
  { name: '1440', viewport: { width: 1440, height: 900 } },
] as const;

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      layout: f.layout,
      lite: f.lite,
      frame: structuredClone(f.frame) as FilmFrame,
      drawCalls: f.drawCalls,
      maxDrawCalls: f.maxDrawCalls,
      loaded: { ...f.loaded },
      pageRect: { ...f.pageRect },
    };
  });
const loaded = (page: Page) => expect.poll(async () => (await film(page)).loaded, READY).toEqual({ street: true, next: true });

function cameraGap(a: FilmFrame, b: FilmFrame): number {
  let worst = Math.abs(a.camera.fov - b.camera.fov) + Math.abs(a.camera.roll - b.camera.roll);
  for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(a.camera.position[i] - b.camera.position[i]), Math.abs(a.camera.target[i] - b.camera.target[i]));
  return worst;
}

/** Scrolls the film to progress p and waits for the damped p to arrive. */
async function scrollTo(page: Page, p: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await expect.poll(async () => Math.abs((await film(page)).p - p), READY).toBeLessThan(0.0005);
}

const cue = (page: Page, anchor: string) => page.locator(`#${anchor} [data-film-explore]`);

for (const { name, viewport } of SIZES) {
  test.describe(`at ${name}`, () => {
    test.use({ viewport });

    // Review Focus 2: a deep link lands on the next site built, and the film plays back to the first one, exactly.
    test('#siguiente lands on the next site unfolded and explorable; a reverse scroll returns to Le Tigre alive', async ({ page }) => {
      await page.goto('/#siguiente');
      await waitReady(page);
      await loaded(page);
      const at = await film(page);
      expect(at.p).toBeCloseTo(beatMid(NEXT), 3);
      expect(at.frame.beat).toBe('next');
      expect(at.frame.paper).toBe(true);
      expect(at.frame.unfold).toBe(1);
      expect(at.frame.exploreCase).toBe(1);
      expect(at.frame.explore).toBe(1);
      expect(cameraGap(at.frame, frameAt(at.p, at.layout))).toBeLessThan(1e-9);
      // Its cue (the next client's name and the label), not the first one's.
      await expect(cue(page, 'siguiente')).toHaveAttribute('data-shown', '');
      await expect(cue(page, 'vida')).not.toHaveAttribute('data-shown', /.*/);
      await expect(cue(page, 'siguiente').locator('.film-explore__name')).toHaveText('Los Tres Toboganes · El Prat');
      await expect(cue(page, 'siguiente').locator('.film-explore__label')).toBeVisible();
      // The page is drawn where the cue says: in the view.
      expect(at.pageRect.width).toBeGreaterThan(viewport.width * 0.4);

      // Back up through the street and into Le Tigre's blueprint: beat 4 exactly as it was.
      await scrollTo(page, beatMid(ALIVE));
      const back = await film(page);
      expect(back.frame.beat).toBe('alive');
      expect(back.frame.crossed).toBe(true);
      expect(back.frame.paper).toBe(false);
      expect(back.frame.street).toBe(0);
      expect(back.frame.exploreCase).toBe(0);
      expect(back.frame.explore).toBe(1);
      expect(back.frame.unfold).toBe(0);
      expect(cameraGap(back.frame, frameAt(back.p, back.layout))).toBeLessThan(1e-9);
      await expect(cue(page, 'vida')).toHaveAttribute('data-shown', '');
      await expect(cue(page, 'siguiente')).not.toHaveAttribute('data-shown', /.*/);
    });

    // Measured per tier, the tier pinned: the runtime monitor may not quietly drop a slow machine to lite.
    for (const tier of ['full', 'lite'] as const) {
      test(`every frame of beat 5 (and the holds after it) stays under 60 draw calls (${tier})`, async ({ page }) => {
        await page.addInitScript((lite) => {
          (window as unknown as { __filmHoldTier: boolean }).__filmHoldTier = true;
          if (lite) Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
        }, tier === 'lite');
        await page.goto('/#vida');
        await waitReady(page);
        await loaded(page);
        expect((await film(page)).lite).toBe(tier === 'lite');
        for (let p = NEXT.from; p <= NEXT.to + 1e-9; p += 0.01) await scrollTo(page, Math.min(p, NEXT.to));
        await scrollTo(page, 1);
        const { maxDrawCalls, lite } = await film(page);
        expect(lite).toBe(tier === 'lite');
        test.info().annotations.push({ type: 'max draw calls', description: `${tier} ${name}: ${maxDrawCalls}` });
        expect(maxDrawCalls).toBeGreaterThan(15);
        expect(maxDrawCalls).toBeLessThan(60);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
    }

    test('nothing loads from the next client before the click; a click on its page opens its real site, Esc returns to the same p', async ({ page }) => {
      const hits: string[] = [];
      await page.route(`${LIVE}/**`, (route) => {
        hits.push(route.request().url());
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><title>Toboganes</title><h1>Los Tres Toboganes</h1>' });
      });
      await page.goto('/#siguiente');
      await waitReady(page);
      await loaded(page);
      await page.waitForLoadState('networkidle');
      expect(hits).toEqual([]);
      const before = await film(page);
      const y = await page.evaluate(() => window.scrollY);
      const r = before.pageRect;
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      const dialog = page.locator('dialog[data-live-site]');
      await expect(dialog.locator('iframe')).toHaveAttribute('src', LIVE);
      await expect(page.frameLocator('dialog[data-live-site] iframe').locator('h1')).toHaveText('Los Tres Toboganes');
      expect(page.url()).toContain(`?live=${FEATURED[1]}`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden(READY);
      await expect.poll(() => new URL(page.url()).search, READY).toBe('');
      expect(await page.evaluate(() => window.scrollY)).toBe(y);
      await expect.poll(async () => (await film(page)).p).toBeCloseTo(before.p, 4);
    });
  });
}

test('the street and the next shot load lazily: not during the build, once beat 4 plays', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/\/street\/|los-3-toboganes\.(390|1440)\.webp/.test(r.url())) asked.push(r.url());
  });
  await page.goto('/#construccion');
  await waitReady(page);
  await page.waitForLoadState('networkidle');
  expect(asked).toEqual([]);
  expect((await film(page)).loaded).toEqual({ street: false, next: false });
  await scrollTo(page, ALIVE.to - 0.01);
  await loaded(page);
  expect(asked.some((u) => u.endsWith('/street/street.glb'))).toBe(true);
  expect(asked.some((u) => u.endsWith('/street/lightmap-0.webp'))).toBe(true);
});

test('the keyboard: the next site has its own explore button, which brings the film to beat 5 and opens the site', async ({ page }) => {
  await page.route(`${LIVE}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>T</title><h1>T</h1>' }));
  await page.goto('/#construccion');
  await waitReady(page);
  const button = page.getByRole('button', { name: 'Explorar la web de Los Tres Toboganes' });
  await button.focus();
  await expect.poll(async () => Math.abs((await film(page)).p - beatMid(NEXT)), READY).toBeLessThan(0.002);
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[data-live-site] iframe')).toHaveAttribute('src', LIVE);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[data-live-site]')).toBeHidden();
  await expect(button).toBeFocused();
});

test('lite keeps only the shops near the camera and drops the billboards: fewer draw calls on the street', async ({ browser }) => {
  const glide = NEXT.from + 0.5 * (NEXT_PHASES.cross - NEXT.from);
  const calls: Record<string, number> = {};
  for (const tier of ['full', 'lite'] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    // Each tier forced, never left to the frame-rate monitor (it holds the tier asked for).
    await context.addInitScript((lite) => {
      (window as unknown as { __filmHoldTier: boolean }).__filmHoldTier = true;
      if (lite) Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
    }, tier === 'lite');
    const page = await context.newPage();
    await page.goto('/#vida');
    await waitReady(page);
    await loaded(page);
    await scrollTo(page, glide);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const at = await film(page);
    expect(at.lite).toBe(tier === 'lite');
    calls[tier] = at.drawCalls;
    await context.close();
  }
  expect(calls.lite).toBeLessThan(calls.full);
});

test('a street that fails to load is asked for once, not every frame: the beat goes on without it', async ({ page }) => {
  const asked = { glb: 0, lightmap: 0 };
  await page.route('**/street/street.glb', (route) => {
    asked.glb++;
    return route.abort();
  });
  await page.route('**/street/lightmap-0.webp', (route) => {
    asked.lightmap++;
    return route.abort();
  });
  await page.goto('/#vida');
  await waitReady(page);
  await scrollTo(page, NEXT.from + 0.5 * (NEXT_PHASES.cross - NEXT.from));
  // A couple of seconds of frames past the load point.
  await page.waitForTimeout(2000);
  expect(asked.glb).toBeGreaterThanOrEqual(1);
  expect(asked.glb).toBeLessThanOrEqual(2);
  expect(asked.lightmap).toBeLessThanOrEqual(2);
  const at = await film(page);
  expect(at.loaded.street).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready');
  // The rest of the beat still plays: the next site unfolds and is explorable.
  await scrollTo(page, beatMid(NEXT));
  await expect.poll(async () => (await film(page)).frame.explore).toBe(1);
});

test('a next shot that fails to load is asked for once, and the paper still unfolds (blank)', async ({ page }) => {
  let asked = 0;
  await page.route(/los-3-toboganes\.(390|1440)\.webp/, (route) => {
    asked++;
    return route.abort();
  });
  await page.goto('/#siguiente');
  await waitReady(page);
  await page.waitForTimeout(2000);
  expect(asked).toBeLessThanOrEqual(2);
  const at = await film(page);
  expect(at.loaded.next).toBe(false);
  expect(at.frame.paper).toBe(true);
  // The folded sheet and its flaps are drawn, blank, over the paper backdrop.
  expect(at.drawCalls).toBeGreaterThanOrEqual(3);
});

test('a deep link to #siguiente shows the folded paper right away while the shot loads, then prints it', async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => (release = done));
  await page.route(/los-3-toboganes\.(390|1440)\.webp/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/#siguiente');
  await waitReady(page);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const waiting = await film(page);
  expect(waiting.loaded.next).toBe(false);
  expect(waiting.drawCalls).toBeGreaterThanOrEqual(3);
  release();
  await expect.poll(async () => (await film(page)).loaded.next, READY).toBe(true);
});

test('the build beat is untouched by beat 5: #construccion still lands on the built first site', async ({ page }) => {
  await page.goto('/#construccion');
  await waitReady(page);
  const at = await film(page);
  expect(at.frame.beat).toBe('build');
  expect(at.frame.build).toBe(1);
  expect(at.frame.paper).toBe(false);
  expect(at.p).toBeCloseTo(beatMid(BUILD), 3);
});
