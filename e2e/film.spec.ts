import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BEATS, JOURNEY_END, beatMid, beatValues } from '@/content/story';
import { rollerBox } from '@/features/film/ink/opening';
import { expectChromeHidden, expectChromeShown } from './chrome';
import { expect, test } from './fixtures';

// Dentro del escaparate (spec §6, §8i): the home is one scroll-driven film in
// real time, the ink world: the hanging scroll, the climb, the clouds and down
// onto the plaza. Headless Chromium has WebGL through SwiftShader,
// so the whole film runs here. window.__film (src/features/film/state.ts)
// exists only in the E2E build.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };

const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Story = { film: { beats: Record<string, { title: string; body: string }> } };
const LOCALES = [
  { locale: 'es', prefix: '', messages: readJson('messages/es.json') as Story },
  { locale: 'ca', prefix: '/ca', messages: readJson('messages/ca.json') as Story },
  { locale: 'en', prefix: '/en', messages: readJson('messages/en.json') as Story },
] as const;

const html = (page: Page) => page.locator('html');
const waitReady = (page: Page) => expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film;
    if (!f) return null;
    return {
      p: f.p,
      target: f.target,
      frame: structuredClone(f.frame),
      tier: f.tier,
      fps: f.fps,
      drawCalls: f.drawCalls,
      maxDrawCalls: f.maxDrawCalls,
      canvas: f.canvas,
      layout: f.layout,
      lite: f.lite,
      glShown: f.glShown,
      onScroll: f.onScroll,
    };
  });

for (const { locale, prefix, messages } of LOCALES) {
  test(`${locale}: the home is the film, with its beats as sections in order`, async ({ page }) => {
    const response = await page.goto(`${prefix}/`);
    expect(response!.status()).toBe(200);
    const ids = await page.locator('[data-film] section[data-beat]').evaluateAll((nodes) => nodes.map((n) => n.id));
    expect(ids).toEqual(BEATS.map((b) => b.anchor));
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('#inicio h1')).toContainText('Jesús García');
    for (const beat of BEATS) {
      const story = messages.film.beats[beat.id];
      const section = page.locator(`#${beat.anchor}`);
      await expect(section.locator(':is(h1, h2)'), beat.id).toContainText(story.title);
      const values = beatValues(beat.id, locale);
      await expect(section.locator('.beat__body'), beat.id).toHaveText(story.body.replace(/\{(\w+)\}/g, (_, key: string) => values[key]));
    }
    // No visible subtitles (spec §8d): the story's text is there for screen readers, not on screen.
    for (const beat of BEATS.slice(1)) {
      const box = await page.locator(`#${beat.anchor} h2`).boundingBox();
      expect(box!.width * box!.height, beat.id).toBeLessThanOrEqual(1);
    }
    // The one visible word of the opening: his name.
    await expect(page.locator('[data-film-name]')).toBeVisible();
  });
}

test('the film opens on the hanging scroll: the scene is on screen from its first picture', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const host = page.locator('[data-film-canvas]');
  await expect(host.locator('canvas:not(.ink-trail)')).toHaveCount(1);
  await expect(host).toHaveAttribute('aria-hidden', 'true');
  await expect(host).toHaveCSS('pointer-events', 'none');
  await expect(host).toHaveCSS('visibility', 'visible');
  const state = (await film(page))!;
  expect(state.tier).toBe('full');
  expect(state.canvas).toBe(true);
  expect(state.glShown).toBe(true);
  expect(state.onScroll).toBe(true);
  expect(state.frame.beat).toBe('foot');
  // The scroll is its own small scene.
  expect(state.drawCalls).toBeLessThan(12);
});

// Review Focus 1: a deep link lands on its beat and snaps: the very first read is the exact frame.
test('/#subida lands mid-climb from the first read, in the world', async ({ page }) => {
  await page.goto('/#subida');
  await waitReady(page);
  const climb = BEATS.find((b) => b.id === 'climb')!;
  const state = (await film(page))!;
  expect(state.p).toBeCloseTo(beatMid(climb), 3);
  expect(state.frame.beat).toBe('climb');
  expect(state.frame.seq).toBeCloseTo(beatMid(climb) / JOURNEY_END, 3);
  await expect.poll(async () => (await film(page))!.onScroll, READY).toBe(false);
});

// Review Focus 2: the film plays backwards to exactly where it started.
test('scrolling to the end and back to the top leaves the opening exactly as it was', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const end = await page.evaluate(() => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    return r.top + window.scrollY + r.height - window.innerHeight;
  });
  for (const y of [0.2, 0.5, 1]) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), end * y);
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await film(page))!.p, READY).toBeGreaterThan(0.999);
  expect((await film(page))!.onScroll).toBe(false);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await film(page))!.p, READY).toBe(0);
  const state = (await film(page))!;
  expect(state.onScroll).toBe(true);
  expect(state.frame.seq).toBe(0);
  expect(state.frame.plaza).toBe(false);
});

test('a phone lands on the plaza in the phone layout and stays under 60 draw calls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#plaza');
  await waitReady(page);
  expect((await film(page))!.layout).toBe('mobile');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const at = (await film(page))!;
  expect(at.drawCalls).toBeGreaterThan(5);
  expect(at.maxDrawCalls).toBeLessThan(60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the draw calls stay under 60 through the journey and onto the plaza', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  for (const p of [...BEATS.filter((b) => b.to > b.from).map(beatMid), JOURNEY_END - 0.001, 1]) {
    await page.evaluate((top) => {
      const el = document.querySelector('[data-film]')!;
      const r = el.getBoundingClientRect();
      window.scrollTo({ top: r.top + window.scrollY + top * (r.height - window.innerHeight), behavior: 'instant' });
    }, p);
    await expect.poll(async () => Math.abs((await film(page))!.p - p), READY).toBeLessThan(0.002);
  }
  const { maxDrawCalls } = (await film(page))!;
  expect(maxDrawCalls).toBeGreaterThan(10);
  expect(maxDrawCalls).toBeLessThan(60);
});

// The floating WhatsApp pill never interrupts the film: hidden through it (the whole descent included), shown once the
// arrival on the plaza is complete (Task 8, point 5).
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`the WhatsApp pill hides through the film and shows on the plaza and at contacto (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const pill = page.locator('[data-whatsapp-pill]');
    await page.goto('/#subida');
    await waitReady(page);
    // (unseen, inert, not clickable, not in the accessibility tree: it stays a layer, Task 6c fix round 1, I5)
    await expectChromeHidden(page, pill, 'the pill');
    expect(await page.locator('[data-dock]').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await page.goto('/#contacto');
    await waitReady(page);
    await expectChromeShown(page, pill, 'the pill');
    expect(await page.locator('[data-dock]').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
    // Back up into the film: it hides again.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(page.locator('[data-dock]')).toHaveAttribute('inert', '', READY);
    await expectChromeHidden(page, pill, 'the pill');
    // the whole descent, to just short of the arrival: still hidden
    for (const share of [0.8, 0.9, 0.97]) {
      await page.evaluate((t) => {
        const el = document.querySelector('[data-film]')!;
        const r = el.getBoundingClientRect();
        window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
      }, share * JOURNEY_END);
      await expect.poll(() => page.evaluate((t) => Math.abs(window.__film!.p - t), share * JOURNEY_END), READY).toBeLessThan(0.0005);
      await expectChromeHidden(page, pill, `the pill at ${share * 100} % of the journey`);
    }
    await page.goto('/#plaza');
    await waitReady(page);
    await expectChromeShown(page, pill, 'the pill');
    // WhatsApp stays reachable for screen readers and the keyboard after the film.
    await expect(page.locator('#hablemos a[href^="https://wa.me/"]').first()).toBeAttached();
  });
}

// Task 6d, item 6 (the owner's call): a clear, wordless scroll cue under the hanging scroll: a brushed stroke, seen,
// breathing, gone at the first scroll; never the page's largest paint; none on the calm page.
test('a clear brushed scroll cue under the scroll, gone at the first scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  const cue = page.locator('.film-cue');
  await expect(cue).toBeVisible();
  const box = (await cue.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(Number(await cue.evaluate((el) => getComputedStyle(el).opacity))).toBe(1);
  // under the scroll, at the bottom middle
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  expect(box.y).toBeGreaterThan(900 * 0.8);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => cue.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(0);
});

// Review 8, m11: the scroll is laid out in the large viewport (lvh); a phone's toolbar showing at first load hides its
// bottom. The cue is inside what shows (a 390 × 844 phone showing 390 × 660: --view-visible stands in for 100svh,
// which a desktop browser cannot shrink), and never on the roller and its knobs.
for (const [width, height, visible] of [[390, 844, 660], [375, 667, 667], [360, 640, 640], [768, 1024, 1024], [1440, 900, 900]] as const)
  test(`the cue shows at first load, clear of the roller (${width} × ${height}, ${visible} showing)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    if (visible !== height) await page.evaluate((v) => document.documentElement.style.setProperty('--view-visible', `${v}px`), visible);
    const cue = (await page.locator('.film-cue').boundingBox())!;
    const unit = await page.evaluate(() => {
      const probe = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;width:var(--wall-unit)' }));
      const u = probe.getBoundingClientRect().width;
      probe.remove();
      return u;
    });
    const r = rollerBox();
    const roller = { top: height / 2 + r.top * unit, bottom: height / 2 + r.bottom * unit, left: width / 2 - r.half * unit, right: width / 2 + r.half * unit };
    const note = `cue ${cue.x.toFixed(0)},${cue.y.toFixed(1)} ${cue.width.toFixed(0)}×${cue.height.toFixed(1)} (bottom ${(cue.y + cue.height).toFixed(1)}); roller ${roller.top.toFixed(1)}–${roller.bottom.toFixed(1)}`;
    test.info().annotations.push({ type: `cue ${width} × ${height}`, description: note });
    console.log(`cue ${width} × ${height} (${visible}): ${note}`);
    expect(cue.height).toBeGreaterThan(20);
    expect(cue.y).toBeGreaterThanOrEqual(0);
    expect(cue.x).toBeGreaterThanOrEqual(0);
    expect(cue.x + cue.width).toBeLessThanOrEqual(width);
    expect(cue.y + cue.height, 'inside what shows').toBeLessThanOrEqual(visible + 0.5);
    const overlaps = cue.x < roller.right && cue.x + cue.width > roller.left && cue.y < roller.bottom && cue.y + cue.height > roller.top;
    expect(overlaps, 'on the roller').toBe(false);
    // where there is room, under the roller
    if (visible === height) expect(cue.y).toBeGreaterThan(roller.bottom);
  });

// Review 8, m2: the scroll's arrival sway is over by time before the film is ready (the scroll released, the push
// possible): still and flat from the moment the visitor can push in.
test('the scroll hangs still by the time the film is ready', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const w = window as Window & { __swayAtReady?: number[]; __swayBefore?: number };
    w.__swayAtReady = [];
    w.__swayBefore = 0;
    const tick = () => {
      const f = w.__film;
      if (f) {
        if (document.documentElement.dataset.stage === 'ready') w.__swayAtReady!.push(f.opening.sway);
        else w.__swayBefore = Math.max(w.__swayBefore!, Math.abs(f.opening.sway));
      }
      if (w.__swayAtReady!.length < 30) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto('/');
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => (window as Window & { __swayAtReady?: number[] }).__swayAtReady!.length), READY).toBeGreaterThanOrEqual(30);
  const { at, before } = await page.evaluate(() => {
    const w = window as Window & { __swayAtReady?: number[]; __swayBefore?: number };
    return { at: w.__swayAtReady!, before: w.__swayBefore! };
  });
  test.info().annotations.push({ type: 'sway', description: `peak before ready ${before.toExponential(2)} rad; from ready ${Math.max(...at.map(Math.abs))}` });
  expect(at.every((s) => s === 0)).toBe(true);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('is the static tier: no canvas, the beats read as a calm page', async ({ page }) => {
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(2000);
    await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
    expect((await film(page))!.canvas).toBe(false);
    for (const beat of BEATS) await expect(page.locator(`#${beat.anchor} :is(h1, h2)`), beat.id).toBeVisible();
    await expect(page.locator('#inicio [data-calm-still="foot"]')).toBeVisible();
    await expect(page.locator('.film-cue')).toBeHidden();
    await expect(page.locator('[data-whatsapp-pill]')).toBeVisible();
  });
});

test('an ink world that fails to load leaves the calm page', async ({ page }) => {
  await page.route('**/film/ink/world.pk.glb', (route) => route.abort());
  await page.goto('/#plaza');
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
  await expect(page.locator('#subida h2')).toBeVisible();
});

// Review 4d (fix round 2): the film owns its renderer (no R3F): mounting it anew twice leaves exactly one canvas
// and no extra live WebGL context (each unmount disposes its renderer and gives its context back).
test('mounting and unmounting the film twice leaks no canvas and no WebGL context', async ({ page }) => {
  await page.addInitScript(() => {
    // Every WebGL context the page makes, and whether it has been given back (its lost flag, set at once by
    // forceContextLoss; the event announcing it comes later and, on a removed canvas, not reliably).
    const w = window as unknown as { __gl: { made: number; lost: number }; __glAll: WebGLRenderingContext[] };
    w.__glAll = [];
    const seen = new WeakSet<HTMLCanvasElement>();
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const ctx = (get as (...a: unknown[]) => unknown).call(this, type, ...rest);
      if (ctx && /webgl/.test(type) && !seen.has(this)) {
        seen.add(this);
        w.__glAll.push(ctx as WebGLRenderingContext);
      }
      return ctx;
    } as typeof get;
    Object.defineProperty(w, '__gl', { get: () => ({ made: w.__glAll.length, lost: w.__glAll.filter((c) => c.isContextLost()).length }) });
  });
  await page.goto('/');
  await waitReady(page);
  const count = () => page.evaluate(() => ({ ...(window as unknown as { __gl: { made: number; lost: number } }).__gl }));
  const before = await count();
  for (let round = 1; round <= 2; round++) {
    const at = await page.evaluate(() => performance.now());
    // The scene unmounts (its renderer disposed, its context given back) and mounts anew, its world painted again.
    await page.evaluate(() => window.__filmRemount!());
    await expect.poll(async () => (await count()).made, READY).toBe(before.made + round);
    await expect.poll(() => page.evaluate(() => window.__film!.opening.paintedAt), READY).toBeGreaterThan(at);
    await expect(page.locator('[data-film-canvas] canvas:not(.ink-trail)')).toHaveCount(1);
  }
  const after = await count();
  // Two contexts made, two given back: as many live as before (the film's one, plus any the page held).
  expect(after.made - after.lost).toBe(before.made - before.lost);
  expect(after.lost - before.lost).toBe(2);
  // the film's one canvas (the ink trail's 2D canvas is its own, inkCursor.ts)
  await expect(page.locator('[data-film-canvas] canvas:not(.ink-trail)')).toHaveCount(1);
});

// Re-review 2, B1 (re-review 6a-2: make it a test that can fail): unmounting the scene while the scroll's painting is
// under way (its readback pending) stops that paint where it is: nothing drawn on the renderer being torn down
// (counted, E2E only: window.__filmDeadDraws), no error, and the new scene paints and gets ready. The unmount comes
// exactly as the paint starts (the scene's 'film:painting'), not at a guessed moment.
test('remounting the scene while it paints draws nothing on the old renderer, and the film gets ready', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    let n = 0;
    addEventListener('film:painting', () => {
      // the first two paints: unmounted at once (the second scene's paint too), then one left to finish
      if (n++ < 2) window.__filmRemount?.();
    });
  });
  await page.goto('/');
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => window.__film!.opening.paintedAt), READY).toBeGreaterThan(0);
  // (a moment for a stray paint step to run on)
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__filmDeadDraws ?? 0)).toBe(0);
  await expect(page.locator('[data-film-canvas] canvas:not(.ink-trail)')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('low memory gets the lite tier', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
  });
  await page.goto('/');
  await waitReady(page);
  const state = (await film(page))!;
  expect(state.tier).toBe('lite');
  expect(state.lite).toBe(true);
});

test('the scene makes no third-party request, even after it loads', async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  await page.goto('/#plaza');
  await waitReady(page);
  await page.waitForLoadState('networkidle');
  const origin = new URL(baseURL!).origin;
  expect(urls.filter((url) => new URL(url).origin !== origin)).toEqual([]);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`no axe violations (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/');
    if (reducedMotion === 'no-preference') await waitReady(page);
    await page.evaluate(() => document.fonts.ready);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
  });
}
