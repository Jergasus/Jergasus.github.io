import type { Page } from '@playwright/test';
import { getProject } from '@/content/projects';
import { HUB, hubPose } from '@/features/film/hub';
import { SHOP_STORY, facingPose, storyOf } from '@/features/film/shopTimeline';
import type { Layout } from '@/features/film/timeline';
import { expect, test } from './fixtures';
import { panToward } from './plaza';

// Task 5, stall stories on tap (spec §8f/§8g): a tap (or the keyboard's list) on a
// lit stall flies the camera to face it and the scroll plays its own story: the
// dive through its window, its site building in its own style (Le Tigre flies in,
// Los Tres Toboganes unfolds as paper), the explorable hold (its real site opens),
// and back out. Past its end, "← plaza", Esc or Back return to the plaza where it
// was left, never leaving the site (the @history tests also run on WebKit). A link
// to `?tienda=<slug>` opens the story. Nothing third-party loads before a tap on
// the built page. The client sites are stubbed (no network).

test.describe.configure({ timeout: 150_000 });
const READY = { timeout: 60_000 };
const SITES = { 'le-tigre-cakes': getProject('le-tigre-cakes')!.liveUrl!, 'los-3-toboganes': getProject('los-3-toboganes')!.liveUrl! } as const;
type Slug = keyof typeof SITES;
const SIZES = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** Every request to a client's domain is answered by a stub site (and recorded). */
async function stubClients(page: Page) {
  const hits: string[] = [];
  for (const url of Object.values(SITES)) {
    await page.route(`${url}/**`, (route) => {
      hits.push(route.request().url());
      const path = new URL(route.request().url()).pathname;
      const title = path === '/carta/' ? 'La carta' : 'Inicio';
      const body = `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><a id="go" href="/carta/">Ver la carta</a>`;
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
    });
  }
  return hits;
}

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const state = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      target: f.target,
      layout: f.layout,
      eye: [...f.eye],
      shop: { ...f.shop },
      frame: { hub: f.frame.hub, explore: f.frame.explore, crossed: f.frame.crossed, paper: f.frame.paper, build: f.frame.build, unfold: f.frame.unfold, shop: f.frame.shop },
      hub: { target: { ...f.hub.target }, pan: { ...f.hub.pan } },
      pageRect: { ...f.pageRect },
      maxDrawCalls: f.maxDrawCalls,
      loaded: { ...f.loaded },
    };
  });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const dialog = (page: Page) => page.locator('dialog[data-live-site]');
const back = (page: Page) => page.locator('[data-shop-back]');

async function atPlaza(page: Page, path = '/#plaza') {
  await page.goto(path);
  await waitReady(page);
  await expect.poll(async () => (await state(page)).loaded.plaza, READY).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.hub.hinted && window.__film!.hub.peek === 0), READY).toBe(true);
}

/** Pans the plaza so a stall is on screen (and `z` along), then returns its front's centre (CSS px). */
async function bringOnScreen(page: Page, slug: Slug, z = 0) {
  const slot = HUB.find((s) => s.slug === slug)!;
  const view = page.viewportSize()!;
  const px = panToward(slot, view, z).x;
  await page.evaluate(([x, z]) => {
    window.__film!.hub.target.x = x;
    window.__film!.hub.target.z = z;
  }, [px, z]);
  await expect.poll(async () => {
    const { pan } = (await state(page)).hub;
    return Math.abs(pan.x - px) + Math.abs(pan.z - z);
  }, READY).toBeLessThan(0.01);
  const q = await page.evaluate((i) => window.__film!.hub.quads[i], slot.index);
  expect(q.depth).toBeGreaterThan(0);
  const c = { x: (q.pts[0] + q.pts[2] + q.pts[4] + q.pts[6]) / 4, y: (q.pts[1] + q.pts[3] + q.pts[5] + q.pts[7]) / 4 };
  return { x: Math.min(Math.max(c.x, 6), view.width - 6), y: Math.min(Math.max(c.y, 6), view.height - 6) };
}

/** Taps (or clicks) a stall on the plaza; resolves, with the pan it was tapped at, once its story is on and the camera's fly has landed. */
async function tapStall(page: Page, slug: Slug, { touch = false, z = 0 } = {}) {
  const at = await bringOnScreen(page, slug, z);
  const pan = (await state(page)).hub.target;
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await state(page)).shop.slug).toBe(slug);
  // The fly asked for has been taken up by the scene (on its next frame, later on a busy machine) and has landed.
  await expect.poll(async () => {
    const { shop } = await state(page);
    return shop.fly === null && !shop.flying;
  }, READY).toBe(true);
  return pan;
}

/** Scrolls the story to q and waits for its drawn progress to arrive. */
async function storyTo(page: Page, q: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, q);
  await expect.poll(async () => Math.abs((await state(page)).shop.q - q), READY).toBeLessThan(0.002);
}

const HOLD = (SHOP_STORY.hold[0] + SHOP_STORY.hold[1]) / 2;
const near = (a: number[], b: readonly number[], tolerance = 0.05) => a.every((v, i) => Math.abs(v - b[i]) < tolerance);

/** Back on the plaza, on the portfolio's home, where it was left: the scroll, the film, the pan. */
async function expectPlaza(page: Page, before: { y: number; target: number; pan: { x: number; z: number } }) {
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await expect.poll(() => new URL(page.url()).searchParams.has('tienda'), READY).toBe(false);
  await expect(page.locator('html')).not.toHaveAttribute('data-shop', /.*/);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
  // Long enough for any stray extra Back to have landed.
  await page.waitForTimeout(1200);
  const url = new URL(page.url());
  expect(url.hostname).toBe('localhost');
  expect(url.pathname).toBe('/');
  expect(url.search).toBe('');
  await expect(page.locator('[data-film]')).toBeVisible();
  expect(await scrollY(page)).toBe(before.y);
  const at = await state(page);
  expect(at.target).toBeCloseTo(before.target, 3);
  expect(at.hub.target).toEqual(before.pan);
  expect(at.frame.hub).toBe(1);
  // The camera flew back over the plaza, to the pan it left.
  await expect.poll(async () => (await state(page)).shop.flying, READY).toBe(false);
  const layout = at.layout as Layout;
  const pose = hubPose(layout, before.pan);
  await expect.poll(async () => near((await state(page)).eye, pose.position, 0.05), READY).toBe(true);
}

for (const viewport of SIZES) {
  test.describe(`at ${viewport.width}`, () => {
    test.use({ viewport });

    test('a tap on Los Tres Toboganes: ?tienda=, the camera flies to face it, its story unfolds as paper, explore opens its site; past the end, back to the plaza where it was', async ({ page }) => {
      const hits = await stubClients(page);
      const urls: string[] = [];
      page.on('request', (r) => urls.push(r.url()));
      await atPlaza(page);
      const story = storyOf('los-3-toboganes')!;
      const before = { y: await scrollY(page), target: (await state(page)).target, pan: { x: 0, z: 0 } };
      // Panned along a little first: the return must come back to that pan.
      before.pan = await tapStall(page, 'los-3-toboganes', { z: -1 });
      // The fly: about a second (owner: 0.8-1.2 s), eased, from the plaza to the stall's front, by the wall clock.
      const flyMs = (await state(page)).shop.flyMs;
      expect(flyMs).toBeGreaterThanOrEqual(800);
      expect(flyMs).toBeLessThanOrEqual(1200);
      expect(new URL(page.url()).searchParams.get('tienda')).toBe('los-3-toboganes');
      await expect(page.locator('html')).toHaveAttribute('data-shop', 'los-3-toboganes');
      await expect(page.locator('[data-film]')).toBeHidden();
      await expect(back(page)).toBeVisible();
      // Landed facing the stall.
      const layout = (await state(page)).layout as Layout;
      expect(near((await state(page)).eye, facingPose(story.slot, layout).position)).toBe(true);
      // The scroll is the story's now: through the window, the paper unfolds.
      await storyTo(page, (SHOP_STORY.build[0] + SHOP_STORY.build[1]) / 2);
      let at = await state(page);
      expect(at.frame.paper).toBe(true);
      expect(at.frame.crossed).toBe(false);
      expect(at.frame.unfold).toBeGreaterThan(0);
      await expect.poll(async () => (await state(page)).loaded.story, READY).toBe('los-3-toboganes');
      // The hold: explorable, its cue shown; nothing from anywhere else so far.
      await storyTo(page, HOLD);
      at = await state(page);
      expect(at.frame.explore).toBe(1);
      await expect(page.locator('[data-film-explore="los-3-toboganes"]')).toHaveAttribute('data-shown', '');
      await expect(page.locator('[data-film-explore="los-3-toboganes"] .film-explore__name')).toBeVisible();
      expect(urls.filter((u) => new URL(u).hostname !== 'localhost')).toEqual([]);
      expect(at.maxDrawCalls).toBeLessThan(60);
      // A tap on the page opens its real site.
      const r = at.pageRect;
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await expect(dialog(page).locator('iframe')).toHaveAttribute('src', SITES['los-3-toboganes']);
      await expect.poll(() => hits.length).toBeGreaterThan(0);
      expect(new URL(page.url()).searchParams.get('tienda')).toBe('los-3-toboganes');
      await dialog(page).getByRole('button', { name: 'Cerrar' }).click();
      await expect(dialog(page)).toBeHidden(READY);
      await expect.poll(() => new URL(page.url()).searchParams.get('live'), READY).toBeNull();
      expect(new URL(page.url()).searchParams.get('tienda')).toBe('los-3-toboganes');
      expect((await state(page)).shop.slug).toBe('los-3-toboganes');
      // Scrolling past the end: out through its window, then back to the plaza where it was left.
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await expectPlaza(page, before);
    });

    test('a tap on Le Tigre replays its story: it flies in over the washi sketch and holds explorable', async ({ page }) => {
      await stubClients(page);
      await atPlaza(page);
      await tapStall(page, 'le-tigre-cakes');
      const story = storyOf('le-tigre-cakes')!;
      const layout = (await state(page)).layout as Layout;
      expect(near((await state(page)).eye, facingPose(story.slot, layout).position)).toBe(true);
      await storyTo(page, (SHOP_STORY.build[0] + SHOP_STORY.build[1]) / 2);
      const at = await state(page);
      expect(at.frame.crossed).toBe(true);
      expect(at.frame.paper).toBe(false);
      expect(at.frame.build).toBeGreaterThan(0);
      // Task 5c: a brush sketch on washi, never the old blue blueprint: the view, mid-build, is warm paper
      // the ground: a strip down the view's left edge, clear of the page (it never reaches the edge)
      const vh = page.viewportSize()!.height;
      const shot = await page.screenshot({ clip: { x: 0, y: Math.round(vh * 0.35), width: 8, height: Math.round(vh * 0.3) } });
      const { data } = await (await import('sharp')).default(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const mean = [0, 0, 0];
      for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c++) mean[c] += data[i + c] / (data.length / 3);
      test.info().annotations.push({ type: 'build ground (sRGB mean, left edge)', description: mean.map((v) => v.toFixed(0)).join(' ') });
      expect(mean[2]).toBeLessThanOrEqual(mean[0]);
      expect(mean[0]).toBeGreaterThan(170);
      await storyTo(page, HOLD);
      expect((await state(page)).frame.explore).toBe(1);
      await expect(page.locator('[data-film-explore="le-tigre-cakes"]')).toHaveAttribute('data-shown', '');
      const r = (await state(page)).pageRect;
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await expect(dialog(page).locator('iframe')).toHaveAttribute('src', SITES['le-tigre-cakes']);
    });
  });
}

for (const how of ['← plaza', 'Escape', 'Back'] as const) {
  test(`@history ${how} returns from a story to the plaza where it was, never leaving the site`, async ({ page }) => {
    await atPlaza(page);
    const before = { y: await scrollY(page), target: (await state(page)).target, pan: { x: 0, z: 0 } };
    before.pan = await tapStall(page, 'le-tigre-cakes');
    await storyTo(page, 0.3);
    if (how === '← plaza') {
      await expect(back(page)).toHaveAttribute('aria-label', 'Volver a la plaza');
      await back(page).click();
    }
    if (how === 'Escape') await page.keyboard.press('Escape');
    if (how === 'Back') await page.goBack();
    await expectPlaza(page, before);
  });
}

test('@history without the Navigation API, "← plaza" and Back still land on the plaza, never off the site', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  });
  await stubClients(page);
  await atPlaza(page);
  const before = { y: await scrollY(page), target: (await state(page)).target, pan: { x: 0, z: 0 } };
  before.pan = await tapStall(page, 'le-tigre-cakes');
  // The real site opened and navigated inside, closed: its entries are behind ours.
  await storyTo(page, HOLD);
  const r = (await state(page)).pageRect;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await expect(site.locator('h1')).toHaveText('Inicio');
  await site.locator('#go').click();
  await expect(site.locator('h1')).toHaveText('La carta');
  await dialog(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('live'), READY).toBeNull();
  await page.waitForTimeout(800);
  await back(page).click();
  await expectPlaza(page, before);
  // And once more, with the phone's Back.
  before.pan = await tapStall(page, 'le-tigre-cakes');
  await page.goBack();
  await expectPlaza(page, before);
});

test('@history the real site opened in a story, a navigation inside it, closed, then Back: the plaza, still the portfolio', async ({ page }) => {
  await stubClients(page);
  await atPlaza(page);
  const before = { y: await scrollY(page), target: (await state(page)).target, pan: { x: 0, z: 0 } };
  before.pan = await tapStall(page, 'le-tigre-cakes');
  await storyTo(page, HOLD);
  const r = (await state(page)).pageRect;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await expect(site.locator('h1')).toHaveText('Inicio');
  await site.locator('#go').click();
  await expect(site.locator('h1')).toHaveText('La carta');
  await dialog(page).getByRole('button', { name: 'Cerrar' }).click();
  await expect(dialog(page)).toBeHidden(READY);
  await expect.poll(() => new URL(page.url()).searchParams.get('live'), READY).toBeNull();
  await page.waitForTimeout(1200);
  expect((await state(page)).shop.slug).toBe('le-tigre-cakes');
  await page.goBack();
  await expectPlaza(page, before);
});

// Re-review 6a-1 (56295b4): back from a story the plaza lands on the pixel it left when nothing changed size; a phone
// turned meanwhile lands on the same progress instead (the recomputed branch).
// Task 6c (motion audit 8 and 14): past a story's end the camera drifts out and flies back without a still half
// second in between; Esc mid-fly turns it round from where it is, at the speed it had (never from a standstill).
test('past a story\'s end the camera flows into the fly back; Esc mid-fly turns it round without stopping', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await tapStall(page, 'los-3-toboganes');
  await storyTo(page, 0.94);
  // every frame's eye from here: the end of the story's scroll, the return
  await page.evaluate(() => {
    const w = window as unknown as { __eyes: [number, number, number, number][] };
    w.__eyes = [];
    const tick = (t: number) => {
      const f = window.__film!;
      w.__eyes.push([t, f.eye[0], f.eye[1], f.eye[2]]);
      // until the fly back has landed
      if (f.shop.slug !== null || f.shop.flying || w.__eyes.length < 3) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await expect.poll(() => page.evaluate(() => !window.__film!.shop.flying), READY).toBe(true);
  const eyes = await page.evaluate(() => (window as unknown as { __eyes: [number, number, number, number][] }).__eyes);
  // the longest still stretch (under 2 mm a frame) before the camera has landed back (its last frames: landing)
  let still = 0, run = 0;
  for (let i = 1; i < eyes.length - 6; i++) {
    const d = Math.hypot(eyes[i][1] - eyes[i - 1][1], eyes[i][2] - eyes[i - 1][2], eyes[i][3] - eyes[i - 1][3]);
    run = d < 0.002 ? run + (eyes[i][0] - eyes[i - 1][0]) : 0;
    still = Math.max(still, run);
  }
  test.info().annotations.push({ type: 'still before the fly back (ms)', description: still.toFixed(0) });
  expect(still).toBeLessThan(150);

  // Esc mid-fly-in, at the fly's peak speed: the camera turns round from where it is, at the velocity it had (no drop
  // to a standstill, no clipped speed: fix round 1, I2). Deterministic under load: Esc is fired from the page on the
  // scene frame at half the fly, and velocities are measured on the scene's own frame clock (filmState.frameTime).
  // (Task 6d, item 21: and on the scene's fixed-step clock, so every frame's change of velocity is over the same
  // interval, however long the frames run under load)
  await page.waitForTimeout(800);
  await page.evaluate(() => (window.__filmStep = 1 / 60));
  const at = await bringOnScreen(page, 'los-3-toboganes', 0);
  await page.evaluate(() => {
    const w = window as unknown as { __eyes: number[][] };
    w.__eyes = [];
    let seen = -1, flyFrom = -1, fired = false;
    const tick = () => {
      const f = window.__film!;
      if (f.frames !== seen) {
        seen = f.frames;
        w.__eyes.push([f.frameTime, f.eye[0], f.eye[1], f.eye[2], f.shop.slug === null ? 1 : 0]);
        if (f.shop.flying && flyFrom < 0) flyFrom = f.frameTime;
        if (!fired && flyFrom >= 0 && f.frameTime - flyFrom >= 0.5) {
          fired = true;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      }
      if (w.__eyes.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await expect.poll(() => page.evaluate(() => !window.__film!.shop.flying), READY).toBe(true);
  const path = await page.evaluate(() => (window as unknown as { __eyes: number[][] }).__eyes);
  const vel: { v: number[]; out: number }[] = [];
  for (let i = 1; i < path.length; i++) {
    const dt = path[i][0] - path[i - 1][0];
    if (dt > 0) vel.push({ v: [1, 2, 3].map((k) => (path[i][k] - path[i - 1][k]) / dt), out: path[i][4] });
  }
  // the hand-over: the first frame back out after the fly in had begun (a frame or two before the click, the plaza at
  // rest, can be sampled too: Task 6d, the full run)
  const began = vel.findIndex((v) => v.out === 0);
  const h = vel.findIndex((v, i) => i > began && v.out === 1);
  expect(began).toBeGreaterThanOrEqual(0);
  expect(h - began).toBeGreaterThan(5);
  const speed = Math.hypot(...vel[h - 1].v);
  expect(speed).toBeGreaterThan(10);
  const step = (i: number) => Math.hypot(...vel[i].v.map((x, k) => x - vel[i - 1].v[k]));
  // the fly's own change a frame just before (it was still gathering speed), and the change across the hand-over
  const own = Math.max(step(h - 4), step(h - 3), step(h - 2));
  const across = Math.max(step(h - 1), step(h), step(h + 1), step(h + 2));
  test.info().annotations.push({ type: 'Esc mid-fly: change a frame across the hand-over / the fly\'s own / speed', description: `${across.toFixed(2)} / ${own.toFixed(2)} / ${speed.toFixed(2)} m/s` });
  // no visible step: no more than the fly's own change a frame plus 5 % of its speed (a stop would be all of it)
  expect((across - own) / speed).toBeLessThan(0.05);
});

// Re-review 6a-2: a progress short of the scroll's end, so the two restore branches differ: the exact saved pixel, at
// the turned size, would be another progress (at p = 1 both clamp to the same end). Task 8, point 5: the plaza is live
// only once the arrival is complete, so no longer mid-sink: in the hold after the arrival, short of p = 1 (on a turned
// phone the saved pixel is past the shorter film's end, the end itself).
test('back from a story after the phone has turned: the plaza at the same progress, in the hold short of the end', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const at = 0.99;
  await page.evaluate((p) => {
    const r = document.querySelector('[data-film]')!.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + p * (r.height - window.innerHeight), behavior: 'instant' });
  }, at);
  await expect.poll(async () => Math.abs((await state(page)).p - at), READY).toBeLessThan(0.0005);
  const before = await state(page);
  expect(before.frame.hub).toBe(1);
  expect(before.target).toBeLessThan(0.995);
  await tapStall(page, 'los-3-toboganes');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await page.waitForTimeout(600);
  const after = await state(page);
  expect(after.target).toBeCloseTo(before.target, 3);
  // and the scroll is where that progress is, at the new size
  const y = await page.evaluate((p) => {
    const r = document.querySelector('[data-film]')!.getBoundingClientRect();
    return Math.abs(window.scrollY - (r.top + window.scrollY + p * (r.height - window.innerHeight)));
  }, before.target);
  expect(y).toBeLessThan(2);
});

test('@history a link to ?tienda= opens that story straight; Back lands on the plaza, never off the site', async ({ page }) => {
  await page.goto('/?tienda=los-3-toboganes');
  await waitReady(page);
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBe('los-3-toboganes');
  expect(new URL(page.url()).searchParams.get('tienda')).toBe('los-3-toboganes');
  await expect(page.locator('[data-film]')).toBeHidden();
  // Screen readers hear where they are; the keyboard's next Tab starts in the story (re-review 6a-1, I2)
  await expect(page.locator('[data-story="los-3-toboganes"] h2')).toBeFocused();
  // Straight onto its first frame (no fly from anywhere), facing the stall.
  const at = await state(page);
  expect(at.shop.q).toBe(0);
  await expect.poll(async () => near((await state(page)).eye, facingPose(storyOf('los-3-toboganes')!.slot, at.layout as Layout).position), READY).toBe(true);
  await page.goBack();
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await page.waitForTimeout(1000);
  const url = new URL(page.url());
  expect(url.hostname).toBe('localhost');
  expect(url.search).toBe('');
  expect((await state(page)).frame.hub).toBe(1);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
});

for (const slug of ['no-such-stall', 'questday'] as const) {
  test(`@history a link to ?tienda=${slug} (no story) lands on the plaza and cleans the URL`, async ({ page }) => {
    await page.goto(`/?tienda=${slug}`);
    await waitReady(page);
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect.poll(async () => (await state(page)).frame.hub, READY).toBe(1);
    expect((await state(page)).shop.slug).toBeNull();
    await expect(page.locator('html')).not.toHaveAttribute('data-shop', /.*/);
  });
}

test('the keyboard: the list enters a story (its heading focused), Tab reaches its explore button (the story comes to its hold) and the real site; Esc twice, back on the list', async ({ page }) => {
  await stubClients(page);
  await atPlaza(page);
  const enter = page.getByRole('button', { name: 'Entrar en Los Tres Toboganes' });
  await enter.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).shop.slug).toBe('los-3-toboganes');
  await expect(page.locator('[data-story="los-3-toboganes"] h2')).toBeFocused();
  await page.keyboard.press('Tab');
  const explore = page.getByRole('button', { name: 'Explorar la web de Los Tres Toboganes' });
  await expect(explore).toBeFocused();
  await expect.poll(async () => (await state(page)).frame.explore, READY).toBe(1);
  // Then its case link, then "← plaza" (after the story in the tab order).
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-story="los-3-toboganes"] a[href="/work/los-3-toboganes/"]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(back(page)).toBeFocused();
  await explore.focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('iframe')).toHaveAttribute('src', SITES['los-3-toboganes']);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden(READY);
  await expect.poll(() => new URL(page.url()).searchParams.get('live'), READY).toBeNull();
  await expect(explore).toBeFocused();
  // Still in the story; the next Esc returns to the plaza, the focus back on the stall it chose.
  expect((await state(page)).shop.slug).toBe('los-3-toboganes');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  await expect(enter).toBeFocused();
});

test('"← plaza" is labelled in each language and sits clear of the story\'s name', async ({ page }) => {
  for (const [path, label] of [
    ['/?tienda=le-tigre-cakes', 'Volver a la plaza'],
    ['/ca/?tienda=le-tigre-cakes', 'Torna a la plaça'],
    ['/en/?tienda=le-tigre-cakes', 'Back to the plaza'],
  ] as const) {
    await page.goto(path);
    await waitReady(page);
    await expect(back(page)).toBeVisible(READY);
    await expect(back(page)).toHaveAttribute('aria-label', label);
    const box = (await back(page).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await storyTo(page, HOLD);
  const name = (await page.locator('[data-film-explore="le-tigre-cakes"] .film-explore__name').boundingBox())!;
  const button = (await back(page).boundingBox())!;
  expect(name.x).toBeGreaterThan(button.x + button.width);
});

test('with reduced motion the fly is instant: the camera is at the stall\'s front at once', async ({ page }) => {
  await atPlaza(page);
  // Turned on after the film started (the calm page is chosen on load).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await tapStall(page, 'los-3-toboganes');
  const at = await state(page);
  expect(at.shop.flyMs).toBeLessThan(100);
  expect(near(at.eye, facingPose(storyOf('los-3-toboganes')!.slot, at.layout as Layout).position)).toBe(true);
});

// With no back/forward cache (an unload listener rules it out in Chromium), Back reloads the page.
for (const from of ['the plaza', 'a story'] as const) {
  test(`"Leer el caso" from ${from}, then Back with no back/forward cache: the plaza, where it was`, async ({ page }) => {
    await page.addInitScript(() => window.addEventListener('unload', () => undefined));
    await atPlaza(page);
    let pan = { x: 0, z: 0 };
    if (from === 'the plaza') {
      await page.evaluate(() => {
        window.__film!.hub.target.x = -2;
        window.__film!.hub.target.z = -1;
      });
      pan = { x: -2, z: -1 };
      await page.goto('/work/le-tigre-cakes/');
    } else {
      pan = await tapStall(page, 'los-3-toboganes', { z: -1 });
      await storyTo(page, HOLD);
      await page.locator('[data-story="los-3-toboganes"] a[href="/work/los-3-toboganes/"]').evaluate((a) => (a as HTMLAnchorElement).click());
    }
    await page.waitForURL(/\/work\//);
    await page.goBack();
    await waitReady(page);
    const at = await state(page);
    expect(at.shop.slug).toBeNull();
    expect(new URL(page.url()).search).toBe('');
    expect(at.frame.hub).toBe(1);
    expect(at.target).toBeGreaterThan(0.99);
    expect(at.hub.target).toEqual(pan);
    // It stays there (no late scroll restoration takes it back into the film).
    await page.waitForTimeout(1000);
    expect((await state(page)).target).toBeGreaterThan(0.99);
  });
}

test('a reload on a story keeps one plaza entry under it: Back lands on the plaza, and the history did not grow', async ({ page }) => {
  await atPlaza(page);
  await tapStall(page, 'le-tigre-cakes');
  const entries = await page.evaluate(() => (window as unknown as { navigation: { entries(): unknown[] } }).navigation.entries().length);
  await page.reload();
  await waitReady(page);
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBe('le-tigre-cakes');
  expect(await page.evaluate(() => (window as unknown as { navigation: { entries(): unknown[] } }).navigation.entries().length)).toBe(entries);
  await page.goBack();
  await waitReady(page);
  await expect.poll(async () => (await state(page)).shop.slug, READY).toBeNull();
  expect(new URL(page.url()).search).toBe('');
  await expect.poll(async () => (await state(page)).frame.hub, READY).toBe(1);
});

test.describe('on a phone (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a finger taps a stall into its story, and the story scrolls natively (no plaza pan)', async ({ page }) => {
    await atPlaza(page);
    await tapStall(page, 'los-3-toboganes', { touch: true });
    await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).touchAction)).toBe('auto');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 600, yDistance: -500, speed: 1500 });
    await cdp.detach();
    await expect.poll(async () => (await state(page)).shop.target).toBeGreaterThan(0.01);
  });
});
