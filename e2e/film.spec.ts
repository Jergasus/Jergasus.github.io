import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BEATS, beatMid, beatValues } from '@/content/story';
import { frameAt, type FilmFrame } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Dentro del escaparate (spec §6): the home is one scroll-driven film. Headless
// Chromium has WebGL through SwiftShader, so the whole film runs here.
// window.__film (src/features/film/state.ts) exists only in the E2E build.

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
    return { p: f.p, target: f.target, frame: structuredClone(f.frame), tier: f.tier, fps: f.fps, drawCalls: f.drawCalls, maxDrawCalls: f.maxDrawCalls, canvas: f.canvas, layout: f.layout, lite: f.lite };
  });
const frame = async (page: Page) => (await film(page))!.frame as FilmFrame;

/** The largest gap between two camera poses. */
function cameraGap(a: FilmFrame, b: FilmFrame): number {
  let worst = Math.abs(a.camera.fov - b.camera.fov) + Math.abs(a.camera.roll - b.camera.roll);
  for (let i = 0; i < 3; i++) {
    worst = Math.max(worst, Math.abs(a.camera.position[i] - b.camera.position[i]), Math.abs(a.camera.target[i] - b.camera.target[i]));
  }
  return worst;
}

for (const { locale, prefix, messages } of LOCALES) {
  test(`${locale}: the home is the film, with its beats as sections in order`, async ({ page }) => {
    const response = await page.goto(`${prefix}/`);
    expect(response!.status()).toBe(200);
    const ids = await page.locator('[data-film] section[data-beat]').evaluateAll((nodes) => nodes.map((n) => n.id));
    expect(ids).toEqual(BEATS.map((b) => b.anchor));
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('#noche h1')).toContainText('Jesús García');
    for (const beat of BEATS) {
      const story = messages.film.beats[beat.id];
      const section = page.locator(`#${beat.anchor}`);
      await expect(section.locator(':is(h1, h2)'), beat.id).toContainText(story.title);
      const values = beatValues(beat.id, locale);
      await expect(section.locator('p'), beat.id).toHaveText(story.body.replace(/\{(\w+)\}/g, (_, key: string) => values[key]));
    }
    // No visible subtitles (spec §8d): the story's text is there for screen readers, not on screen.
    for (const beat of BEATS.slice(1)) {
      const box = await page.locator(`#${beat.anchor} h2`).boundingBox();
      expect(box!.width * box!.height, beat.id).toBeLessThanOrEqual(1);
    }
    // The one visible word of the night: his name.
    await expect(page.locator('[data-film-name]')).toBeVisible();
  });
}

test('the scene loads behind the page and draws the night', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const host = page.locator('[data-film-canvas]');
  await expect(host.locator('canvas')).toHaveCount(1);
  await expect(host).toHaveAttribute('aria-hidden', 'true');
  await expect(host).toHaveCSS('pointer-events', 'none');
  const state = (await film(page))!;
  expect(state.tier).toBe('full');
  expect(state.canvas).toBe(true);
  expect(state.frame.beat).toBe('night');
  expect(state.drawCalls).toBeGreaterThan(10);
  expect(state.drawCalls).toBeLessThan(60);
});

// Review Focus 1: a deep link lands on the middle of its beat and snaps: the very first read is the exact frame.
test('/#construccion lands on the built site from the first frame', async ({ page }) => {
  await page.goto('/#construccion');
  await waitReady(page);
  const state = (await film(page))!;
  const build = BEATS.find((b) => b.id === 'build')!;
  expect(state.p).toBeCloseTo(beatMid(build), 3);
  expect(state.frame.beat).toBe('build');
  expect(state.frame.build).toBe(1);
  expect(cameraGap(state.frame, frameAt(state.p, state.layout))).toBeLessThan(1e-9);
});

// Review Focus 2: the film plays backwards to exactly where it started.
test('scrolling to the end and back to the top leaves the night exactly as it was', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  const end = await page.evaluate(() => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    return r.top + window.scrollY + r.height - window.innerHeight;
  });
  // Through the dive and the build in a few steps, then to the end.
  for (const y of [0.2, 0.5, 1]) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), end * y);
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await film(page))!.p, READY).toBeGreaterThan(0.99);
  expect((await frame(page)).build).toBe(1);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await film(page))!.p, READY).toBe(0);
  const f = await frame(page);
  expect(f.build).toBe(0);
  expect(f.flash).toBe(0);
  expect(f.ripple).toBe(0);
  expect(f.crossed).toBe(false);
  expect(cameraGap(f, frameAt(0, (await film(page))!.layout))).toBe(0);
});

test('a phone builds the site in its phone layout and stays under 60 draw calls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#construccion');
  await waitReady(page);
  expect((await film(page))!.layout).toBe('mobile');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const state = (await film(page))!;
  expect(state.drawCalls).toBeGreaterThan(5);
  expect(state.maxDrawCalls).toBeLessThan(60);
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
});

test('the draw calls stay under 60 through the night, the dive and the build', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  for (const beat of BEATS.slice(0, 4)) {
    await page.evaluate((top) => {
      const el = document.querySelector('[data-film]')!;
      const r = el.getBoundingClientRect();
      window.scrollTo({ top: r.top + window.scrollY + top * (r.height - window.innerHeight), behavior: 'instant' });
    }, beatMid(beat));
    await expect.poll(async () => Math.abs((await film(page))!.p - beatMid(beat)), READY).toBeLessThan(0.002);
  }
  const { maxDrawCalls } = (await film(page))!;
  expect(maxDrawCalls).toBeLessThan(60);
});

// The floating WhatsApp pill never interrupts the film: hidden through it, shown from the plaza on.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`the WhatsApp pill hides through the film and shows on the plaza and at contacto (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const pill = page.locator('[data-whatsapp-pill]');
    await page.goto('/#construccion');
    await waitReady(page);
    await expect(pill).toBeHidden();
    expect(await page.locator('[data-dock]').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await page.goto('/#contacto');
    await waitReady(page);
    await expect(pill).toBeVisible();
    expect(await page.locator('[data-dock]').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
    // Back up into the film: it hides again.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(pill).toBeHidden(READY);
    await page.goto('/#plaza');
    await waitReady(page);
    await expect(pill).toBeVisible();
    // WhatsApp stays reachable for screen readers and the keyboard after the film.
    await expect(page.locator('#hablemos a[href^="https://wa.me/"]').first()).toBeAttached();
  });
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('is the static tier: no canvas, the beats read as a calm page', async ({ page }) => {
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(2000);
    await expect(page.locator('canvas')).toHaveCount(0);
    expect((await film(page))!.canvas).toBe(false);
    for (const beat of BEATS) await expect(page.locator(`#${beat.anchor} :is(h1, h2)`), beat.id).toBeVisible();
    await expect(page.locator('#noche [data-stage-still]')).toBeVisible();
    await expect(page.locator('[data-whatsapp-pill]')).toBeVisible();
  });
});

test('a shop that fails to load leaves the calm page', async ({ page }) => {
  await page.route('**/shop/shop.glb', (route) => route.abort());
  await page.goto('/');
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(page.locator('#construccion h2')).toBeVisible();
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
  await page.goto('/#construccion');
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
