import type { Page } from '@playwright/test';
import { PANEL, livePanel, panelOrigin } from '@/features/film/livePlacement';
import { CLOSE } from '@/features/film/liveTransition';
import { SHOP_STORY } from '@/features/film/shopTimeline';
import { expect, test } from './fixtures';

// The built site's hold (owner, 2026-12-01), now in Le Tigre's stall story on
// the plaza (spec §8g: the journey replaced the guided first story; a tap on
// its stall, or `?tienda=le-tigre-cakes`, plays it): once its site is built,
// the page itself is explorable. A soft outline glows around it and a small label says "Toca para
// explorar" ("Clic" with a mouse); a click or a tap on the page opens the REAL
// site in a near full screen panel (full screen on phones; owner, 2026-12-01,
// Igloo style), in its own responsive layout. No video, no
// buttons under the page; the keyboard gets a real button, hidden until focused.
// Nothing loads from the client's domain before the tap.
// The client site is stubbed here (no network): a page with a full-document link
// and a client-side (pushState) link, like the real sites, which are Next.js apps.
// The history tests (@history) also run on WebKit (playwright.config.ts): every iOS
// browser is WebKit, and its history differs (a stale history.state after an iframe
// traversal once made a close leave the portfolio).

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const LIVE = 'https://le-tigre-cakes.vercel.app';
const SLUG = 'le-tigre-cakes';
/** Its story's URL: the page the built site belongs to. */
const STORY = `?tienda=${SLUG}`;
/** The middle of the story's explorable hold (where a keyboard focus also brings it). */
const HOLD = (SHOP_STORY.hold[0] + SHOP_STORY.hold[1]) / 2;

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 } },
  { name: '1440', viewport: { width: 1440, height: 900 } },
] as const;

/** Every request to the client's domain is answered by a stub site (and recorded). */
async function stubClient(page: Page, { slowReturn = 0 } = {}) {
  const hits: string[] = [];
  let homes = 0;
  await page.route(`${LIVE}/**`, async (route) => {
    hits.push(route.request().url());
    const path = new URL(route.request().url()).pathname;
    // A slow network: going back to the site's first page takes a while to load again.
    if (path === '/' && homes++ > 0 && slowReturn > 0) await new Promise((done) => setTimeout(done, slowReturn));
    const title = path === '/carta/' ? 'La carta' : 'Le Tigre';
    // Two links: a full document (/carta/) and a client-side navigation, as Next's <Link> does
    // (a pushState inside the iframe, no new document).
    const body =
      `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><a id="go" href="/carta/">Ver la carta</a><a id="push" href="/menu/">Menú</a>` +
      '<script>let n=0;document.getElementById("push").addEventListener("click",(e)=>{e.preventDefault();n++;history.pushState({n},"","/menu/"+n+"/");document.querySelector("h1").textContent="Menú "+n;});</script>';
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  });
  return hits;
}

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
/** The story's progress as drawn (`p`) and as scrolled (`target`), the explore cue, the built page on screen. */
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return { p: f.shop.q, target: f.shop.target, explore: f.frame.explore, pageRect: { ...f.pageRect }, frames: f.frames, slug: f.shop.slug, flying: f.shop.flying };
  });
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
const cue = (page: Page) => page.locator(`[data-story="${SLUG}"] [data-film-explore]`);
const label = (page: Page) => page.locator(`[data-story="${SLUG}"] .film-explore__label`);
/** What the label shows (one of its two wordings is hidden by the pointer media query). */
const labelText = (page: Page) => label(page).evaluate((el) => (el as HTMLElement).innerText.trim().toLowerCase());
const exploreButton = (page: Page) => cue(page).getByRole('button', { name: 'Explorar la web de Le Tigre Cakes' });
const dialog = (page: Page) => page.locator('dialog[data-live-site]');
const frame = (page: Page) => dialog(page).locator('iframe');
const close = (page: Page) => dialog(page).getByRole('button', { name: 'Cerrar' });
/** How long a close may take on a busy machine: the shared exit length plus a margin for parallel load. */
const CLOSED_WITHIN = { timeout: CLOSE.total + 1500 };

/** Opens Le Tigre's story (a link to it), the camera's fly landed. */
async function atStory(page: Page) {
  await page.goto(`/${STORY}`);
  await waitReady(page);
  await expect.poll(async () => {
    const f = await film(page);
    return f.slug === SLUG && !f.flying;
  }, READY).toBe(true);
}

/** Scrolls the story to its hold and waits for the page to be explorable. */
async function atAlive(page: Page) {
  await atStory(page);
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, HOLD);
  await expect.poll(async () => Math.abs((await film(page)).p - HOLD), READY).toBeLessThan(0.002);
  await expect.poll(async () => (await film(page)).explore, READY).toBe(1);
  // Settled (the story's q damps toward the scroll): the frame a close must come back to.
  await expect.poll(async () => {
    const f = await film(page);
    return Math.abs(f.p - f.target);
  }, READY).toBeLessThan(1e-6);
}

/** The centre of the drawn page, in CSS px. */
async function pageCentre(page: Page) {
  const { pageRect: r } = await film(page);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Opens the real site the way a visitor does: a click on the built page. */
async function clickPage(page: Page) {
  const c = await pageCentre(page);
  await page.mouse.click(c.x, c.y);
  await expect(frame(page)).toBeVisible();
  // It arrives out of the film's blur (a short scale and fade): settled before anything is measured.
  await dialog(page)
    .locator('.live__frame')
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

/** Closed, on the portfolio's home in Le Tigre's story, at the same scroll and the same story frame, and it stays there. */
async function expectHome(page: Page, y: number, before: { p: number; target: number }) {
  await expect(dialog(page)).toBeHidden(READY);
  await expect(frame(page)).toHaveCount(0);
  // The site leaves the screen at once; the history may still be unwinding behind it (no Navigation API).
  await expect.poll(() => new URL(page.url()).search, READY).toBe(STORY);
  await expect(page.locator('html')).not.toHaveAttribute('data-live', /.*/, READY);
  // Long enough for any stray extra Back to have landed.
  await page.waitForTimeout(1200);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/');
  expect(url.search).toBe(STORY);
  await expect(page.locator('[data-film]')).toBeAttached();
  await expect.poll(() => scrollY(page)).toBe(y);
  const after = await film(page);
  expect(after.target).toBeCloseTo(before.target, 6);
  await expect.poll(async () => (await film(page)).p).toBeCloseTo(before.p, 4);
}

for (const { name, viewport } of SIZES) {
  test.describe(`at ${name}`, () => {
    test.use({ viewport });

    test('the film plays no video; the story\'s hold shows the built page explorable, with its label and no buttons', async ({ page }) => {
      const media: string[] = [];
      page.on('request', (r) => {
        if (r.resourceType() === 'media' || /\.(mp4|webm)(\?|$)/.test(r.url())) media.push(r.url());
      });
      await page.goto('/');
      await waitReady(page);
      // Through the whole film: the journey and onto the plaza.
      for (const p of [0.3, 0.7, 1]) {
        await page.evaluate((t) => {
          const el = document.querySelector('[data-film]')!;
          const r = el.getBoundingClientRect();
          window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
        }, p);
        await page.waitForTimeout(400);
      }
      await atAlive(page);
      await page.waitForLoadState('networkidle');
      expect(media).toEqual([]);
      await expect(page.locator('video')).toHaveCount(0);
      await expect.poll(async () => (await film(page)).explore, READY).toBe(1);
      // The label, small, under the page, in view: "Clic para explorar" with a mouse.
      await expect(label(page)).toBeVisible();
      await expect.poll(() => labelText(page)).toBe('clic para explorar');
      await expect(label(page)).toHaveCSS('opacity', '1');
      const box = (await label(page).boundingBox())!;
      const { pageRect } = await film(page);
      expect(box.y).toBeGreaterThanOrEqual(pageRect.y + pageRect.height - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      // No buttons under the page: the keyboard's button is visually hidden until focused.
      const hidden = (await exploreButton(page).boundingBox())!;
      expect(hidden.width * hidden.height).toBeLessThanOrEqual(1);
      // No story subtitles (spec §8d).
      const h2 = await page.locator(`[data-story="${SLUG}"] h2`).boundingBox();
      expect(h2!.width * h2!.height).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('nothing loads from anywhere else before the click; a click on the page opens the real site', async ({ page, baseURL }) => {
      const hits = await stubClient(page);
      const elsewhere: string[] = [];
      let tapped = false;
      const origin = new URL(baseURL!).origin;
      page.on('request', (r) => {
        if (!tapped && new URL(r.url()).origin !== origin) elsewhere.push(r.url());
      });
      await atAlive(page);
      await page.waitForLoadState('networkidle');
      // No third-party request at all before the click (not only the client's domain).
      expect(elsewhere).toEqual([]);
      expect(hits).toEqual([]);
      await expect(frame(page)).toHaveCount(0);
      tapped = true;
      await clickPage(page);
      const iframe = frame(page);
      await expect(iframe).toHaveAttribute('src', LIVE);
      await expect(iframe).toHaveAttribute('title', /Le Tigre Cakes/);
      await expect(iframe).toHaveAttribute('loading', 'lazy');
      await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
      const sandbox = (await iframe.getAttribute('sandbox'))!.split(/\s+/);
      for (const token of ['allow-scripts', 'allow-same-origin', 'allow-forms', 'allow-popups']) expect(sandbox).toContain(token);
      await expect(page.frameLocator('dialog[data-live-site] iframe').locator('h1')).toHaveText('Le Tigre');
      expect(hits.length).toBeGreaterThan(0);
      expect(new URL(page.url()).searchParams.get('live')).toBe('le-tigre-cakes');
      // The close button has the focus; the bar keeps only the site in a new tab (no case study: owner, 2026-12-01).
      await expect(close(page)).toBeFocused();
      await expect(dialog(page).getByRole('link', { name: /Leer el caso/ })).toHaveCount(0);
      const tab = dialog(page).getByRole('link', { name: /pestaña nueva/ });
      await expect(tab).toHaveAttribute('href', LIVE);
      await expect(tab).toHaveAttribute('target', '_blank');
      // Icons only (owner, 2026-12-01): no text, a 44 px target, the name for screen readers and a tooltip.
      for (const el of [close(page), tab]) {
        const b = (await el.boundingBox())!;
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect((await el.innerText()).trim()).toBe('');
        await expect(el).toHaveAttribute('title', /.+/);
        await expect(el.locator('svg')).toHaveCount(1);
      }
      await expect(tab).toHaveAccessibleName('Abrir en una pestaña nueva');
      // Cerrar sits at the top right of the panel.
      const panel = (await dialog(page).locator('.live__frame').boundingBox())!;
      const button = (await close(page).boundingBox())!;
      expect(button.x + button.width).toBeGreaterThan(panel.x + panel.width - 24);
      expect(button.y).toBeLessThan(panel.y + 64);
      // Where it opens: the whole screen on a phone; a centred near full screen panel on a desktop.
      if (name === '390') {
        await expect(dialog(page)).toHaveAttribute('data-mode', 'full');
        expect(panel.x).toBe(0);
        expect(panel.width).toBeCloseTo(390, 0);
        expect(panel.y + panel.height).toBeGreaterThan(844 - 2);
      } else {
        await expect(dialog(page)).toHaveAttribute('data-mode', 'panel');
        expect(panel.width).toBeCloseTo(Math.min(PANEL.width * 1440, PANEL.maxWidth), 0);
        expect(panel.height).toBeCloseTo(PANEL.height * 900, 0);
        expect(panel.x).toBeCloseTo((1440 - panel.width) / 2, 0);
        expect(panel.y).toBeCloseTo((900 - panel.height) / 2, 0);
      }
      // The site lays out at the panel's own size: its real responsive layout, not a scaled capture.
      const box = (await iframe.boundingBox())!;
      const inner = await page.frameLocator('dialog[data-live-site] iframe').locator('html').evaluate(() => window.innerWidth);
      expect(Math.abs(inner - box.width)).toBeLessThan(2);
      expect(Math.abs(box.width - panel.width)).toBeLessThan(2);
    });

    test('a drag or a wheel over the page scrolls the film and opens nothing; a click beside the page opens nothing', async ({ page }) => {
      await stubClient(page);
      await atAlive(page);
      const c = await pageCentre(page);
      const { pageRect } = await film(page);
      // A drag (a scroll gesture with a mouse): moved too far to be a tap.
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x, c.y - 60, { steps: 6 });
      await page.mouse.up();
      // A click beside the page.
      if (pageRect.x > 20) await page.mouse.click(pageRect.x / 2, c.y);
      // A wheel over the page moves the film on.
      const y = await scrollY(page);
      await page.mouse.move(c.x, c.y);
      await page.mouse.wheel(0, 300);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(y);
      await page.waitForTimeout(400);
      await expect(dialog(page)).toBeHidden();
      expect(new URL(page.url()).search).toBe(STORY);
    });

    for (const how of ['Cerrar', 'Escape', 'Back'] as const) {
      test(`@history ${how} closes the site and returns to the exact film position`, async ({ page }) => {
        await stubClient(page);
        await atAlive(page);
        const y = await scrollY(page);
        const before = await film(page);
        await clickPage(page);
        // The scroll is locked while it is open: the film cannot fight the iframe.
        await page.mouse.wheel(0, 900);
        await page.waitForTimeout(300);
        expect(await scrollY(page)).toBe(y);
        if (how === 'Cerrar') await close(page).click();
        if (how === 'Escape') await page.keyboard.press('Escape');
        if (how === 'Back') await page.goBack();
        await expectHome(page, y, before);
      });
    }

    test('the close exit plays out: the site is still on screen, fading, part-way through its blur-out', async ({ page }) => {
      await stubClient(page);
      await atAlive(page);
      await clickPage(page);
      // Not a timer race: find the exit animation on the mounted frame and read it half way through.
      const mid = await page.evaluate(
        (exit) =>
          new Promise<{ opacity: number; duration: number } | null>((done) => {
            document.querySelector<HTMLButtonElement>('dialog[data-live-site] button[aria-label="Cerrar"]')!.click();
            const tick = () => {
              const box = document.querySelector<HTMLElement>('.live__frame');
              if (!box) return done(null);
              const leaving = box
                .getAnimations()
                .find((a) => ((a.effect as KeyframeEffect).getKeyframes().at(-1)?.opacity ?? '1') === '0');
              if (!leaving) return requestAnimationFrame(tick);
              leaving.pause();
              leaving.currentTime = exit / 2;
              const opacity = Number(getComputedStyle(box).opacity);
              const duration = Number((leaving.effect as KeyframeEffect).getTiming().duration);
              leaving.play();
              done({ opacity, duration });
            };
            tick();
          }),
        CLOSE.site,
      );
      expect(mid, 'the frame unmounted before its exit began').not.toBeNull();
      expect(mid!.duration).toBe(CLOSE.site);
      expect(mid!.opacity).toBeLessThan(1);
      expect(mid!.opacity).toBeGreaterThan(0);
      await expect(dialog(page)).toBeHidden(READY);
      await expect(frame(page)).toHaveCount(0);
    });

    test('an Esc before the site has arrived never flashes it sharp', async ({ page }) => {
      await stubClient(page);
      await atAlive(page);
      const c = await pageCentre(page);
      await page.mouse.click(c.x, c.y);
      await page.locator('.live__frame').waitFor({ state: 'attached' });
      const peak = await page.evaluate(
        () =>
          new Promise<number>((done) => {
            const box = document.querySelector<HTMLElement>('.live__frame')!;
            let max = 0;
            const end = performance.now() + 320;
            document.querySelector('dialog[data-live-site]')!.dispatchEvent(new Event('cancel', { cancelable: true }));
            const tick = () => {
              max = Math.max(max, Number(getComputedStyle(box).opacity));
              if (performance.now() < end) requestAnimationFrame(tick);
              else done(max);
            };
            tick();
          }),
      );
      expect(peak).toBeLessThan(0.3);
    });

    test('reopening right after a close keeps the new zoom: its origin and will-change survive the old rewind', async ({ page }) => {
      await stubClient(page);
      await atAlive(page);
      await clickPage(page);
      // Close, and hold the film's rewind the moment it starts: the reopen below lands while it is still
      // running, every time. Caught in `reverse()` itself, not by polling frames: under load a frame could
      // come after a short rewind had already played out and been cancelled (the old flake).
      const held = await page.evaluate(
        () =>
          new Promise<boolean>((done) => {
            const film = document.querySelector<HTMLElement>('[data-film-canvas]')!;
            const reverse = Animation.prototype.reverse;
            const restore = () => {
              Animation.prototype.reverse = reverse;
            };
            Animation.prototype.reverse = function (this: Animation) {
              reverse.call(this);
              if ((this.effect as KeyframeEffect | null)?.target === film) {
                this.pause();
                (window as unknown as { __rewind: Animation }).__rewind = this;
                restore();
                done(true);
              }
            };
            document.querySelector<HTMLButtonElement>('dialog[data-live-site] button[aria-label="Cerrar"]')!.click();
            setTimeout(() => {
              restore();
              done(false);
            }, 3000);
          }),
      );
      expect(held, 'the close started no rewind').toBe(true);
      await expect(dialog(page)).toBeHidden(READY);
      expect(await page.evaluate(() => (window as unknown as { __rewind: Animation }).__rewind.playState)).toBe('paused');
      // Reopen while the old rewind is still pending: the new open cancels it, and its settle must not
      // clear the new zoom's origin and will-change.
      const c = await pageCentre(page);
      await page.mouse.click(c.x, c.y);
      await expect(frame(page)).toBeVisible();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __rewind: Animation }).__rewind.playState)).toBe('idle');
      const zoom = page.locator('[data-film-canvas]');
      await zoom.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))));
      const film = await zoom.evaluate((el) => ({ origin: (el as HTMLElement).style.transformOrigin, will: (el as HTMLElement).style.willChange }));
      // Still open: the old close's queued `close` event must not close the reopened site.
      await expect(dialog(page)).toBeVisible();
      expect(film.origin).not.toBe('');
      expect(film.will).toContain('transform');
    });

    // The real sites are Next.js apps: a tap inside the iframe adds a history entry under ours.
    // However many, and however it is closed, the visitor stays on the portfolio, on the same frame.
    for (const navs of [1, 3]) {
      for (const how of ['Cerrar', 'Back', 'double'] as const) {
        test(`@history ${navs} navigation(s) inside the site, then ${how}: still the portfolio, same frame`, async ({ page }) => {
          await stubClient(page);
          await atAlive(page);
          const y = await scrollY(page);
          const before = await film(page);
          await clickPage(page);
          const site = page.frameLocator('dialog[data-live-site] iframe');
          await expect(site.locator('h1')).toHaveText('Le Tigre');
          // The first one a full document (a hard link), the rest client-side (pushState).
          await site.locator('#go').click();
          await expect(site.locator('h1')).toHaveText('La carta');
          for (let i = 1; i < navs; i++) {
            await site.locator('#push').click();
            await expect(site.locator('h1')).toHaveText(`Menú ${i}`);
          }
          if (how === 'Cerrar') await close(page).click();
          if (how === 'double') {
            // Both clicks land (the close is not instant), then an Esc (the dialog's cancel) on top:
            // one close, never more.
            const clicks = await page.evaluate(() => {
              const dialogEl = document.querySelector<HTMLDialogElement>('dialog[data-live-site]')!;
              const button = dialogEl.querySelector<HTMLButtonElement>('button[aria-label="Cerrar"]')!;
              let n = 0;
              button.addEventListener('click', () => n++);
              button.click();
              button.click();
              dialogEl.dispatchEvent(new Event('cancel', { cancelable: true }));
              return n;
            });
            expect(clicks).toBe(2);
          }
          if (how === 'Back') {
            // The phone's Back steps back inside the site first (still open), then closes it.
            for (let i = 0; i < navs; i++) {
              await page.evaluate(() => history.back());
              await page.waitForTimeout(500);
              await expect(dialog(page)).toBeVisible();
            }
            await page.evaluate(() => history.back());
          }
          await expectHome(page, y, before);
        });
      }
    }
  });
}

test.describe('on a phone (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the label says "Toca para explorar", and a tap on the page opens the real site full screen', async ({ page }) => {
    await stubClient(page);
    await atAlive(page);
    await expect.poll(() => labelText(page)).toBe('toca para explorar');
    const c = await pageCentre(page);
    await page.touchscreen.tap(c.x, c.y);
    await expect(frame(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('data-mode', 'full');
    await close(page).tap();
    await expect(dialog(page)).toBeHidden();
  });
});

test('@history without the Navigation API the close still lands on the home after client-side navigations', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  });
  await stubClient(page);
  await atAlive(page);
  const y = await scrollY(page);
  const before = await film(page);
  await clickPage(page);
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await expect(site.locator('h1')).toHaveText('Le Tigre');
  for (let i = 1; i <= 3; i++) {
    await site.locator('#push').click();
    await expect(site.locator('h1')).toHaveText(`Menú ${i}`);
  }
  await close(page).click();
  await expectHome(page, y, before);
});

test('@history without the Navigation API, Cerrar hides the site at once while the history unwinds behind it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  });
  await stubClient(page);
  await atAlive(page);
  const y = await scrollY(page);
  const before = await film(page);
  await clickPage(page);
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await expect(site.locator('h1')).toHaveText('Le Tigre');
  for (let i = 1; i <= 3; i++) {
    await site.locator('#push').click();
    await expect(site.locator('h1')).toHaveText(`Menú ${i}`);
  }
  await close(page).click();
  // At once: the exit's own length (plus a margin for a busy machine), not the history's several Back steps.
  await expect(dialog(page)).toBeHidden(CLOSED_WITHIN);
  await expectHome(page, y, before);
});

test('@history without the Navigation API, Back pressed mid-close still lands on the home, never past it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'navigation', { configurable: true, value: undefined });
  });
  // Each Back through the site's own pages takes longer than the old fixed step: the loop must wait for it.
  await stubClient(page, { slowReturn: 1300 });
  await atAlive(page);
  const y = await scrollY(page);
  const before = await film(page);
  await clickPage(page);
  const site = page.frameLocator('dialog[data-live-site] iframe');
  await expect(site.locator('h1')).toHaveText('Le Tigre');
  await site.locator('#go').click();
  await expect(site.locator('h1')).toHaveText('La carta');
  for (let i = 1; i <= 2; i++) {
    await site.locator('#push').click();
    await expect(site.locator('h1')).toHaveText(`Menú ${i}`);
  }
  // The close starts its Back loop; the visitor's own Back lands in the middle of it.
  await close(page).click();
  await page.waitForTimeout(80);
  await page.evaluate(() => history.back());
  await expectHome(page, y, before);
});

test('@history a fresh load with ?live= cleans the URL and never opens the site', async ({ page }) => {
  const hits = await stubClient(page);
  await page.goto('/?live=le-tigre-cakes#plaza');
  await waitReady(page);
  await expect.poll(() => new URL(page.url()).search).toBe('');
  expect(new URL(page.url()).hash).toBe('#plaza');
  await page.waitForTimeout(800);
  await expect(dialog(page)).toBeHidden();
  await expect(frame(page)).toHaveCount(0);
  expect(hits).toEqual([]);
});

test('@history Forward onto an old live entry opens nothing and cleans the URL', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  await clickPage(page);
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  await page.goForward();
  await expect.poll(() => new URL(page.url()).search).toBe(STORY);
  await expect(dialog(page)).toBeHidden();
});

test('on a desktop, the mouse over the page brightens it and shows the pointer cursor', async ({ page }) => {
  await atAlive(page);
  const c = await pageCentre(page);
  await page.mouse.move(c.x, c.y);
  await expect.poll(() => page.evaluate(() => window.__film!.hover)).toBe(true);
  await expect(page.locator('body')).toHaveCSS('cursor', 'pointer');
  await page.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => window.__film!.hover)).toBe(false);
  await expect(page.locator('body')).not.toHaveCSS('cursor', 'pointer');
});

test('on a tablet in portrait the site opens as a near full screen panel, and Cerrar is on screen', async ({ page }) => {
  await stubClient(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await atAlive(page);
  await clickPage(page);
  await expect(dialog(page)).toHaveAttribute('data-mode', 'panel');
  const box = (await dialog(page).locator('.live__frame').boundingBox())!;
  expect(box.width).toBeCloseTo(PANEL.width * 820, 0);
  expect(box.height).toBeCloseTo(PANEL.height * 1180, 0);
  const button = (await close(page).boundingBox())!;
  expect(button.y).toBeGreaterThanOrEqual(0);
  expect(button.x + button.width).toBeLessThanOrEqual(820);
});

test('on a desktop the 3D scene rests while the real site is open', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  const frames = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          const start = window.__film!.frames;
          setTimeout(() => done(window.__film!.frames - start), 300);
        }),
    );
  expect(await frames()).toBeGreaterThan(0);
  await clickPage(page);
  // A frozen frame zooms and blurs: the scene rests from the tap on.
  await page.waitForTimeout(200);
  expect(await frames()).toBe(0);
  await close(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect.poll(frames).toBeGreaterThan(0);
});

test('the keyboard: Tab reaches the hidden explore button, which shows itself, brings the story to its hold and opens the site', async ({ page }) => {
  await stubClient(page);
  await atStory(page);
  const button = exploreButton(page);
  await button.focus();
  await expect.poll(async () => Math.abs((await film(page)).p - HOLD), READY).toBeLessThan(0.002);
  // Shown while focused (no 1 px box), and big enough to see.
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect(frame(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();
  // The case study is the next stop.
  await page.keyboard.press('Tab');
  await expect(cue(page).getByRole('link', { name: /Leer el caso/ })).toBeFocused();
});

// The fly build's page needs its shot (asked for at the hand-off, or as the story starts). On a slow network the
// story waits at the end of its dive (the landing, on the blueprint) until it is in: the site never pops in mid-build.
test('a slow shot: the story holds at the end of its dive until its page is in, then builds and holds explorable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release: () => void = () => undefined;
  const arrived = new Promise<void>((done) => (release = done));
  await page.route('**/film/shots/le-tigre-cakes.*', async (route) => {
    await arrived;
    await route.continue();
  });
  await atStory(page);
  expect(await page.evaluate(() => window.__film!.loaded.build)).toBe(false);
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, HOLD);
  // Held: the scroll asks for the hold, the story waits at the end of its dive.
  await expect.poll(() => page.evaluate(() => window.__film!.shop.held), READY).toBe(true);
  await page.waitForTimeout(800);
  const held = await film(page);
  expect(held.target).toBeGreaterThan(SHOP_STORY.dive[1]);
  expect(held.p).toBeCloseTo(SHOP_STORY.dive[1], 9);
  expect(held.explore).toBe(0);
  // The shot arrives: the page builds and the story goes on to the hold, explorable.
  release();
  await expect.poll(() => page.evaluate(() => window.__film!.loaded.build), READY).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.held), READY).toBe(false);
  await expect.poll(async () => Math.abs((await film(page)).p - HOLD), READY).toBeLessThan(0.002);
  await expect.poll(async () => (await film(page)).explore, READY).toBe(1);
});

// A shot that fails holds nothing: the story plays on without its page (and the shot is not asked for again).
test('a failed shot: the story is never held, it reaches its hold without the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let asked = 0;
  await page.route('**/film/shots/le-tigre-cakes.*', (route) => {
    asked++;
    return route.fulfill({ status: 404, body: '' });
  });
  await atStory(page);
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, HOLD);
  await expect.poll(async () => Math.abs((await film(page)).p - HOLD), READY).toBeLessThan(0.002);
  await expect.poll(async () => (await film(page)).explore, READY).toBe(1);
  const at = await page.evaluate(() => ({ held: window.__film!.shop.held, build: window.__film!.loaded.build }));
  expect(at).toEqual({ held: false, build: false });
  await page.waitForTimeout(1000);
  expect(asked).toBe(1);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the calm page keeps the way into the real site and the case link, on the stall', async ({ page }) => {
    await stubClient(page);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    const stall = page.locator(`[data-calm-stall="${SLUG}"]`);
    await expect(stall.getByRole('link', { name: /Leer el caso/ })).toBeVisible();
    const button = stall.getByRole('button', { name: 'Explorar la web de Le Tigre Cakes' });
    await expect(button).toBeVisible();
    await button.click();
    await expect(frame(page)).toHaveAttribute('src', LIVE);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(button).toBeFocused();
  });
});

/** The close button's ring and border as drawn. */
const ring = (page: Page) =>
  close(page).evaluate((el) => {
    const s = getComputedStyle(el);
    return { outline: s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth), border: parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth) };
  });

test.describe('the close icon on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('after a tap-open the focused ✕ shows no ring and no border, every time (even after an earlier keyboard close)', async ({ page }) => {
    await stubClient(page);
    await atAlive(page);
    for (let i = 0; i < 2; i++) {
      const c = await pageCentre(page);
      await page.touchscreen.tap(c.x, c.y);
      await expect(close(page)).toBeFocused();
      expect(await ring(page)).toEqual({ outline: 0, border: 0 });
      // An Esc puts the browser in keyboard mode: the next tap-open must still show no ring.
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden(READY);
      await expect.poll(async () => (await film(page)).explore).toBe(1);
    }
  });
});

test('after a keyboard open (Enter on the explore button) the focused ✕ shows its focus ring', async ({ page }) => {
  await stubClient(page);
  await atStory(page);
  await exploreButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(close(page)).toBeFocused();
  const drawn = await ring(page);
  expect(drawn.outline).toBeGreaterThan(0);
  expect(drawn.border).toBe(0);
});

test('a resize while the site is open: the panel follows the view, grows from the same tap, and the close lands on the same p', async ({ page }) => {
  await stubClient(page);
  await atAlive(page);
  const before = await film(page);
  const c = await pageCentre(page);
  const at = { x: Math.round(c.x + 30), y: Math.round(c.y - 20) };
  await page.mouse.click(at.x, at.y);
  await expect(frame(page)).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 760 });
  const want = livePanel({ width: 1100, height: 760 });
  const panel = dialog(page).locator('.live__frame');
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(want.width, 0);
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeCloseTo(want.x, 0);
  expect(box.y).toBeCloseTo(want.y, 0);
  expect(box.height).toBeCloseTo(want.height, 0);
  expect(await panel.evaluate((el) => (el as HTMLElement).style.transformOrigin)).toBe(panelOrigin(at, want));
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden(READY);
  await expect.poll(async () => Math.abs((await film(page)).target - before.target), READY).toBeLessThan(1e-4);
  await expect.poll(async () => Math.abs((await film(page)).p - before.p), READY).toBeLessThan(1e-3);
});

// Parked from the Task 3 review: a phone on its side (844 × 390) is a phone, so the site opens full screen.
test.describe('on a phone on its side (landscape, touch)', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('a tap on the page opens the real site full screen, not a panel, with Cerrar on screen', async ({ page }) => {
    await stubClient(page);
    await atAlive(page);
    const c = await pageCentre(page);
    await page.touchscreen.tap(c.x, c.y);
    await expect(frame(page)).toBeVisible();
    await expect(dialog(page)).toHaveAttribute('data-mode', 'full');
    await expect.poll(async () => (await dialog(page).locator('.live__frame').boundingBox())!.width).toBeCloseTo(844, 0);
    const box = (await dialog(page).locator('.live__frame').boundingBox())!;
    expect(box.x).toBeCloseTo(0, 0);
    expect(box.y).toBeCloseTo(0, 0);
    expect(box.height).toBeCloseTo(390, 0);
    const button = (await close(page).boundingBox())!;
    expect(button.y).toBeGreaterThanOrEqual(0);
    expect(button.y + button.height).toBeLessThanOrEqual(390);
    expect(button.x + button.width).toBeLessThanOrEqual(844);
    await close(page).tap();
    await expect(dialog(page)).toBeHidden(READY);
  });
});

// Parked from the Task 3 review: a resize from a phone's full screen to a desktop's panel while the site is open.
test('a resize from full screen (a phone) to a panel (a desktop) while the site is open: it becomes the panel, the close lands on the same p', async ({ page }) => {
  await stubClient(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await atAlive(page);
  const before = await film(page);
  await clickPage(page);
  await expect(dialog(page)).toHaveAttribute('data-mode', 'full');
  await page.setViewportSize({ width: 1280, height: 800 });
  const want = livePanel({ width: 1280, height: 800 });
  expect(want.mode).toBe('panel');
  await expect(dialog(page)).toHaveAttribute('data-mode', 'panel');
  const panel = dialog(page).locator('.live__frame');
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeCloseTo(want.width, 0);
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeCloseTo(want.x, 0);
  expect(box.y).toBeCloseTo(want.y, 0);
  expect(box.height).toBeCloseTo(want.height, 0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden(READY);
  await expect.poll(async () => Math.abs((await film(page)).target - before.target), READY).toBeLessThan(1e-3);
});
