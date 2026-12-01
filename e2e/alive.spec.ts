import type { Page } from '@playwright/test';
import { BEATS, beatMid } from '@/content/story';
import { expect, test } from './fixtures';

// Beat 4, the site comes alive (spec §6, §8d): the built page cross-fades into
// its clip, a small caption offers "Entrar y probarla", "Ver la web" and "Leer
// el caso", and the button opens the REAL site in an iframe over the built page
// (full screen on phones). Nothing loads from the client's domain before the tap.
// The client site is stubbed here (no network): a tiny page with one link.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const LIVE = 'https://le-tigre-cakes.vercel.app';
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const BUILD = BEATS.find((b) => b.id === 'build')!;

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 } },
  { name: '1440', viewport: { width: 1440, height: 900 } },
] as const;

/** Every request to the client's domain is answered by a stub site (and recorded). */
async function stubClient(page: Page) {
  const hits: string[] = [];
  await page.route(`${LIVE}/**`, (route) => {
    hits.push(route.request().url());
    const path = new URL(route.request().url()).pathname;
    const body =
      path === '/carta/'
        ? '<!doctype html><title>Carta</title><h1 id="carta">La carta</h1>'
        : '<!doctype html><title>Le Tigre (stub)</title><h1>Le Tigre</h1><a id="go" href="/carta/">Ver la carta</a>';
    return route.fulfill({ status: 200, contentType: 'text/html', body });
  });
  return hits;
}

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return { p: f.p, target: f.target, alive: f.frame.alive, caption: f.frame.caption, pageRect: { ...f.pageRect } };
  });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const caption = (page: Page) => page.locator('[data-film-caption]');
const enter = (page: Page) => caption(page).getByRole('button', { name: 'Entrar y probarla' });
const dialog = (page: Page) => page.locator('dialog[data-live-site]');
const frame = (page: Page) => dialog(page).locator('iframe');

/** Lands on #vida with the film settled, the caption up. */
async function atAlive(page: Page) {
  await page.goto('/#vida');
  await waitReady(page);
  await expect.poll(async () => (await film(page)).caption, READY).toBe(1);
}

for (const { name, viewport } of SIZES) {
  test.describe(`at ${name}`, () => {
    test.use({ viewport });

    test('the clip loads only near beat 4, and #vida shows the site alive with its caption', async ({ page }) => {
      const clips: string[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/film/clips/')) clips.push(new URL(r.url()).pathname);
      });
      await page.goto('/');
      await waitReady(page);
      await page.waitForLoadState('networkidle');
      // Mid-build: still nothing.
      await page.evaluate((p) => {
        const el = document.querySelector('[data-film]')!;
        const r = el.getBoundingClientRect();
        window.scrollTo({ top: r.top + window.scrollY + p * (r.height - window.innerHeight), behavior: 'instant' });
      }, beatMid(BUILD));
      await expect.poll(async () => Math.abs((await film(page)).p - beatMid(BUILD)), READY).toBeLessThan(0.002);
      await page.waitForTimeout(300);
      expect(clips).toEqual([]);
      await expect(caption(page)).toHaveCSS('opacity', '0');
      // At beat 4: the clip of this layout's size, and the caption.
      await page.goto('/#vida');
      await waitReady(page);
      await expect.poll(() => clips, READY).toContain(`/film/clips/le-tigre-cakes.${name}.mp4`);
      expect(clips.every((c) => c.endsWith(`.${name}.mp4`))).toBe(true);
      const state = await film(page);
      expect(state.p).toBeCloseTo(beatMid(ALIVE), 3);
      expect(state.alive).toBe(1);
      await expect(caption(page)).toHaveCSS('opacity', '1');
      await expect(enter(page)).toBeInViewport({ ratio: 1 });
      await expect(caption(page)).toContainText('Le Tigre Cakes');
      // No story subtitles (spec §8d): the caption is the only visible text.
      const box = await page.locator('#vida h2').boundingBox();
      expect(box!.width * box!.height).toBeLessThanOrEqual(1);
    });

    test('the caption links go to the live site (new tab) and the case page', async ({ page }) => {
      await atAlive(page);
      const visit = caption(page).getByRole('link', { name: /Ver la web/ });
      await expect(visit).toHaveAttribute('href', LIVE);
      await expect(visit).toHaveAttribute('target', '_blank');
      await expect(visit).toHaveAttribute('rel', /noopener/);
      await expect(caption(page).getByRole('link', { name: /Leer el caso/ })).toHaveAttribute('href', '/work/le-tigre-cakes/');
      // Big enough to tap.
      for (const el of [visit, enter(page)]) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('nothing loads from the client before the tap; the tap opens the real site in an iframe', async ({ page }) => {
      const hits = await stubClient(page);
      await atAlive(page);
      await page.waitForLoadState('networkidle');
      expect(hits).toEqual([]);
      await expect(frame(page)).toHaveCount(0);
      await enter(page).click();
      await expect(dialog(page)).toBeVisible();
      const iframe = frame(page);
      await expect(iframe).toHaveAttribute('src', LIVE);
      await expect(iframe).toHaveAttribute('title', /Le Tigre Cakes/);
      await expect(iframe).toHaveAttribute('loading', 'lazy');
      await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
      const sandbox = (await iframe.getAttribute('sandbox'))!.split(/\s+/);
      for (const token of ['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-popups']) expect(sandbox).toContain(token);
      await expect(page.frameLocator('dialog[data-live-site] iframe').locator('h1')).toHaveText('Le Tigre');
      expect(hits.length).toBeGreaterThan(0);
      expect(page.url()).toContain('?live=le-tigre-cakes');
      // The Volver button has the focus.
      await expect(dialog(page).getByRole('button', { name: 'Volver' })).toBeFocused();
      // Where it opens: full screen on a phone, exactly on the built page on a desktop.
      const box = (await iframe.boundingBox())!;
      if (name === '390') {
        expect(box.x).toBe(0);
        expect(box.width).toBeCloseTo(390, 0);
        expect(box.y + box.height).toBeGreaterThan(844 - 2);
      } else {
        const { pageRect } = await film(page);
        expect(Math.abs(box.x - pageRect.x)).toBeLessThan(2);
        expect(Math.abs(box.y - pageRect.y)).toBeLessThan(2);
        expect(Math.abs(box.width - pageRect.width)).toBeLessThan(2);
        expect(Math.abs(box.height - pageRect.height)).toBeLessThan(2);
      }
    });

    for (const how of ['Volver', 'Escape', 'Back'] as const) {
      test(`${how} closes the site and returns to the exact film position`, async ({ page }) => {
        await stubClient(page);
        await atAlive(page);
        const y = await scrollY(page);
        const before = await film(page);
        const button = enter(page);
        await button.click();
        await expect(frame(page)).toBeVisible();
        // The scroll is locked while it is open: the film cannot fight the iframe.
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(300);
        expect(await scrollY(page)).toBe(y);
        if (how === 'Volver') await dialog(page).getByRole('button', { name: 'Volver' }).click();
        if (how === 'Escape') await page.keyboard.press('Escape');
        if (how === 'Back') await page.goBack();
        await expect(dialog(page)).toBeHidden();
        await expect(frame(page)).toHaveCount(0);
        expect(new URL(page.url()).search).toBe('');
        expect(new URL(page.url()).pathname).toBe('/');
        await expect.poll(() => scrollY(page)).toBe(y);
        const after = await film(page);
        expect(after.target).toBeCloseTo(before.target, 6);
        await expect.poll(async () => (await film(page)).p).toBeCloseTo(before.p, 4);
        await expect(button).toBeFocused();
      });
    }
  });
}

test('navigating inside the site, then Volver, closes it and stays on the home', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  const y = await scrollY(page);
  await enter(page).click();
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await site.locator('#go').click();
  await expect(site.locator('#carta')).toHaveText('La carta');
  await dialog(page).getByRole('button', { name: 'Volver' }).click();
  await expect(dialog(page)).toBeHidden(READY);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(new URL(page.url()).search).toBe('');
  await expect.poll(() => scrollY(page)).toBe(y);
  // The home is still the current page, and still works.
  await expect(enter(page)).toBeVisible();
});

test('a double close never leaves the site', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  await enter(page).click();
  await expect(frame(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await dialog(page).getByRole('button', { name: 'Volver' }).click({ force: true, timeout: 1000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(new URL(page.url()).search).toBe('');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('[data-film]')).toBeAttached();
});

test('Forward onto an old live entry opens nothing and cleans the URL', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  await enter(page).click();
  await expect(frame(page)).toBeVisible();
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  await page.goForward();
  await expect.poll(() => new URL(page.url()).search).toBe('');
  await expect(dialog(page)).toBeHidden();
});

test('a keyboard visitor reaching the caption lands on beat 4', async ({ page }) => {
  await page.goto('/');
  await waitReady(page);
  await enter(page).focus();
  await expect.poll(async () => Math.abs((await film(page)).p - beatMid(ALIVE)), READY).toBeLessThan(0.002);
  await expect(caption(page)).toHaveCSS('opacity', '1');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the static tier keeps the caption and the live site in the calm page', async ({ page }) => {
    await stubClient(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await expect(caption(page).getByRole('link', { name: /Leer el caso/ })).toBeVisible();
    await enter(page).click();
    await expect(frame(page)).toHaveAttribute('src', LIVE);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(enter(page)).toBeFocused();
  });
});
