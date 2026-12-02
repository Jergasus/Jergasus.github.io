import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BEATS, JOURNEY_END, beatMid, beatValues } from '@/content/story';
import { frameAt, type FilmFrame } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Dentro del escaparate (spec §6, §8g): the home is one scroll-driven film, the
// journey's frames up the torii path and down onto the plaza, where the
// real-time scene takes over. Headless Chromium has WebGL through SwiftShader,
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
      journey: { format: f.journey.format, count: f.journey.count, drawn: { ...f.journey.drawn } },
    };
  });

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
    await expect(page.locator('#inicio h1')).toContainText('Jesús García');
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
    // The one visible word of the opening: his name.
    await expect(page.locator('[data-film-name]')).toBeVisible();
  });
}

test('the journey plays at the top; the plaza\'s scene loads behind it, hidden until the hand-off', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await expect(page.locator('[data-journey-canvas]')).toHaveAttribute('data-drawn', '', READY);
  const host = page.locator('[data-film-canvas]');
  await expect(host.locator('canvas')).toHaveCount(1);
  await expect(host).toHaveAttribute('aria-hidden', 'true');
  await expect(host).toHaveCSS('pointer-events', 'none');
  await expect(host).toHaveCSS('visibility', 'hidden');
  const state = (await film(page))!;
  expect(state.tier).toBe('full');
  expect(state.canvas).toBe(true);
  expect(state.glShown).toBe(false);
  expect(state.frame.beat).toBe('foot');
  expect(state.journey.drawn.a).toBe(0);
  // Under the journey the scene draws nothing of the plaza.
  expect(state.drawCalls).toBeLessThan(5);
});

// Review Focus 1: a deep link lands on its beat and snaps: the very first read is the exact frame.
test('/#subida lands mid-climb on its frame from the first read', async ({ page }) => {
  await page.goto('/#subida');
  await waitReady(page);
  const climb = BEATS.find((b) => b.id === 'climb')!;
  const state = (await film(page))!;
  expect(state.p).toBeCloseTo(beatMid(climb), 3);
  expect(state.frame.beat).toBe('climb');
  expect(state.frame.seq).toBeCloseTo(beatMid(climb) / JOURNEY_END, 3);
  // (The page's camera is the manifest's hand-off camera, which the Node-side frameAt has to within ~1e-5 m.)
  expect(cameraGap(state.frame, frameAt(state.p, state.layout))).toBeLessThan(1e-4);
  const want = Math.floor(state.frame.seq * (state.journey.count - 1));
  await expect.poll(async () => (await film(page))!.journey.drawn.a, READY).toBe(want);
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
  expect((await film(page))!.glShown).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(async () => (await film(page))!.p, READY).toBe(0);
  const state = (await film(page))!;
  expect(state.glShown).toBe(false);
  expect(state.frame.seq).toBe(0);
  expect(state.frame.plaza).toBe(false);
  await expect.poll(async () => (await film(page))!.journey.drawn.a, READY).toBe(0);
  // (The page's camera is the manifest's hand-off camera, which the Node-side frameAt has to within ~1e-5 m.)
  expect(cameraGap(state.frame, frameAt(0, state.layout))).toBeLessThan(1e-4);
});

test('a phone plays the phone frames, lands on the plaza in the phone layout and stays under 60 draw calls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#plaza');
  await waitReady(page);
  const state = (await film(page))!;
  expect(state.layout).toBe('mobile');
  expect(state.journey.format).toBe('phone');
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

// The floating WhatsApp pill never interrupts the film: hidden through it, shown from the plaza on.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`the WhatsApp pill hides through the film and shows on the plaza and at contacto (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const pill = page.locator('[data-whatsapp-pill]');
    await page.goto('/#subida');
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
    await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
    await expect(page.locator('[data-journey-canvas]')).toBeHidden();
    expect((await film(page))!.canvas).toBe(false);
    for (const beat of BEATS) await expect(page.locator(`#${beat.anchor} :is(h1, h2)`), beat.id).toBeVisible();
    await expect(page.locator('#inicio [data-stage-still]')).toBeVisible();
    // No journey, no loader: the calm page only.
    await expect(page.locator('.journey')).toBeHidden();
    await expect(page.locator('[data-torii-loader]')).toBeHidden();
    await expect(page.locator('[data-whatsapp-pill]')).toBeVisible();
  });
});

test('a plaza that fails to load leaves the calm page', async ({ page }) => {
  await page.route('**/film/plaza/stalls.glb', (route) => route.abort());
  await page.goto('/#plaza');
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
  await expect(page.locator('.journey')).toBeHidden();
  await expect(page.locator('#subida h2')).toBeVisible();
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
