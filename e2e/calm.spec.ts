import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { BEATS, beatValues } from '@/content/story';
import { projects } from '@/content/projects';
import { STILLS } from '@/features/home/stills';
import { expect, test } from './fixtures';

// The calm page (spec §2, §8i; Task 6): reduced motion, no WebGL, or a film that fails read the same story as a
// calm vertical page: the still of the open scroll with the name and the pitch, one still of the film per beat
// with its line, the stalls as links, the call to action, the pond's bio and contact. And every way the film can
// fail lands there, where the visitor was, with no canvas left behind.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Messages = {
  film: { beats: Record<string, { title: string; body: string }>; stills: Record<string, string>; live: { explore: string } };
  works: { readCase: string; visit: string };
};
const LOCALES = [
  { locale: 'es', prefix: '/', messages: readJson('messages/es.json') as Messages },
  { locale: 'ca', prefix: '/ca/', messages: readJson('messages/ca.json') as Messages },
  { locale: 'en', prefix: '/en/', messages: readJson('messages/en.json') as Messages },
] as const;

const html = (page: Page) => page.locator('html');
const anchorOf = (id: string) => BEATS.find((b) => b.id === id)!.anchor;

/** The film's progress → its scroll (the film's own wrapper), and waits until the film is there. */
async function scrollFilmTo(page: Page, t: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, t);
  await expect.poll(() => page.evaluate((at) => Math.abs(window.__film!.p - at), t), READY).toBeLessThan(0.0005);
}

/** The calm page landed where it should: the element's top within the first screen, no film left behind. */
async function landedOn(page: Page, selector: string) {
  await expect(page.locator('[data-film-canvas]')).toHaveCount(0);
  await expect(page.locator('canvas:not(.ink-trail)')).toHaveCount(0);
  await expect.poll(() => page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBeLessThan(120);
  await expect.poll(() => page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().bottom))).toBeGreaterThan(0);
}

/**
 * After a failure the page is the calm one for good: its links are the page's own (the footer's way back to the
 * start, a link to a beat), never the film's jump, and the WhatsApp pill stays there, visible and usable.
 */
async function navigatesCalm(page: Page) {
  const pill = page.locator('[data-whatsapp-pill]');
  const usable = async () => {
    await expect(pill).toBeVisible();
    const dock = await page.locator('[data-dock]').evaluate((el) => ({ inert: (el as HTMLElement).inert, opacity: getComputedStyle(el).opacity }));
    expect(dock).toEqual({ inert: false, opacity: '1' });
    const box = (await pill.boundingBox())!;
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-whatsapp-pill]') !== null, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    expect(hit, 'a tap on the pill reaches it').toBe(true);
  };
  const topOf = (sel: string) => page.locator(sel).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  // the footer's "back to the entrance"
  await page.locator('footer a[href="#inicio"]').click();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  await usable();
  // a link to a beat
  await page.evaluate(() => {
    const a = Object.assign(document.createElement('a'), { href: '#nubes', textContent: 'nubes' });
    document.body.append(a);
    a.click();
    a.remove();
  });
  await expect.poll(() => topOf('#nubes')).toBeLessThan(120);
  expect(await topOf('#nubes')).toBeGreaterThan(-10);
  await usable();
}

test.describe('the calm page', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const { locale, prefix, messages } of LOCALES) {
    test(`${locale}: the open scroll with the name and the pitch, a still and a line per beat, the stalls, then the pond's bio and contact`, async ({ page }) => {
      await page.goto(prefix);
      await expect(html(page)).toHaveAttribute('data-stage', 'static');
      // the opening: its still, the name and the pitch (the h1), in view
      const h1 = page.locator('#inicio h1');
      await expect(h1).toBeVisible();
      await expect(h1).toContainText('Jesús García');
      await expect(h1.locator('.beat__pitch')).toBeVisible();
      await expect(h1.locator('.beat__pitch')).toHaveText(messages.film.beats.foot.title);
      // one still per beat, its alt the still's own description; then its heading and its line, visible
      for (const still of STILLS) {
        const img = page.locator(`#${anchorOf(still.id)} [data-calm-still="${still.id}"] img`);
        await expect(img, still.id).toHaveAttribute('alt', messages.film.stills[still.id]);
        if (still.id === 'foot') continue;
        const section = page.locator(`#${anchorOf(still.id)}`);
        await expect(section.locator('h2'), still.id).toHaveText(messages.film.beats[still.id].title);
        const values = beatValues(still.id, locale);
        await expect(section.locator('.beat__body'), still.id).toHaveText(messages.film.beats[still.id].body.replace(/\{(\w+)\}/g, (_, k: string) => values[k]));
        await section.locator('h2').scrollIntoViewIfNeeded();
        await expect(section.locator('h2'), still.id).toBeVisible();
        await expect(section.locator('.beat__body'), still.id).toBeVisible();
      }
      // every stall reachable: its case page, and its real site (over the page for a stall with a story, else a new tab)
      const stalls = page.locator('[data-calm-stalls]');
      await expect(stalls).toBeVisible();
      for (const project of projects) {
        const card = stalls.locator(`[data-calm-stall="${project.slug}"]`);
        await expect(card.getByRole('heading', { level: 3 })).toHaveText(project.name);
        if (project.hasCaseStudy) await expect(card.getByRole('link', { name: new RegExp(messages.works.readCase) })).toHaveAttribute('href', `${prefix}work/${project.slug}/`.replace(/^\/\//, '/'));
        if (project.liveUrl && project.film)
          await expect(card.getByRole('button', { name: messages.film.live.explore.replace('{name}', project.name) })).toBeVisible();
        else if (project.liveUrl) await expect(card.locator(`a[href="${project.liveUrl}"]`)).toHaveAttribute('target', '_blank');
      }
      await expect(page.locator('[data-hub-list]')).toBeHidden();
      // "Let's talk" leads straight into the pond's bio and contact (one call to action, in place, no dialog)
      await expect(page.locator('#contacto h2')).toHaveText(messages.film.beats.finale.title);
      expect(await page.locator('#contacto h2').evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
      await expect(page.locator('.calm-cta, #contacto a')).toHaveCount(0);
      await expect(page.locator('#estanque h2')).toHaveText('Jesús García');
      await page.locator('#estanque').scrollIntoViewIfNeeded();
      await expect(page.locator('#estanque .pond-about__bio')).toBeVisible();
      await expect(page.locator('#hablemos form')).toBeVisible();
      await expect(page.locator('[data-pond-panel]')).not.toHaveAttribute('role', 'dialog');
    });

    test(`${locale}: no axe violations; headings in order, one h1; landmarks`, async ({ page }) => {
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto(prefix);
        await expect(html(page)).toHaveAttribute('data-stage', 'static');
        await page.evaluate(() => document.fonts.ready);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`)), `${viewport.width}`).toEqual([]);
      }
      const levels = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].filter((h) => h.checkVisibility()).map((h) => Number(h.tagName[1])),
      );
      expect(levels[0]).toBe(1);
      expect(levels.filter((l) => l === 1)).toHaveLength(1);
      for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `heading ${i}: ${levels.join(',')}`).toBeLessThanOrEqual(1);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.locator('[data-calm-stalls]')).toHaveRole('navigation');
    });
  }

  for (const viewport of [
    { width: 390, height: 844, opening: /foot\.screen-\d+\./, beat: /climb\.tall-\d+\./ },
    { width: 1440, height: 900, opening: /foot\.wide-\d+\./, beat: /climb\.wide-\d+\./ },
  ]) {
    test(`at ${viewport.width}: the crop for the view, the LCP is the HTML text, nothing shifts, no sideways scroll`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'largest-contentful-paint and layout-shift are Chromium\'s');
      await page.setViewportSize(viewport);
      await page.addInitScript(() => {
        const w = window as Window & { __shifts?: number; __lcp?: { tag: string; text: boolean }[] };
        w.__shifts = 0;
        w.__lcp = [];
        // Shifts once the calm page is laid out (the switch from the film's wrapper happens before it).
        new PerformanceObserver((list) => {
          if (document.documentElement.dataset.stage !== 'static') return;
          for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__shifts! += e.value;
        }).observe({ type: 'layout-shift', buffered: false });
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & { element?: Element })[])
            w.__lcp!.push({ tag: e.element?.tagName ?? '', text: !!e.element && !(e.element instanceof HTMLImageElement) && !!e.element.textContent?.trim() });
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      });
      await page.goto('/');
      await expect(html(page)).toHaveAttribute('data-stage', 'static');
      const opening = page.locator('[data-calm-still="foot"] img');
      await expect.poll(() => opening.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), READY).toBe(true);
      expect(await opening.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(viewport.opening);
      await expect(opening).toHaveAttribute('loading', 'eager');
      // the beats' stills wait for their beat
      for (const still of STILLS.filter((s) => s.id !== 'foot')) await expect(page.locator(`[data-calm-still="${still.id}"] img`)).toHaveAttribute('loading', 'lazy');
      const beat = page.locator('[data-calm-still="climb"] img');
      await beat.scrollIntoViewIfNeeded();
      await expect.poll(() => beat.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), READY).toBe(true);
      expect(await beat.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(viewport.beat);
      // every still in, scrolled through to the end
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 400) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 30));
        }
      });
      for (const still of STILLS) await expect.poll(() => page.locator(`[data-calm-still="${still.id}"] img`).evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), READY).toBe(true);
      const at = await page.evaluate(() => {
        const w = window as Window & { __shifts?: number; __lcp?: { tag: string; text: boolean }[] };
        return { shifts: w.__shifts!, lcp: w.__lcp!, wide: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(at.shifts).toBeLessThan(0.001);
      expect(at.lcp.length).toBeGreaterThan(0);
      expect(at.lcp.every((e) => e.text), JSON.stringify(at.lcp)).toBe(true);
      expect(at.wide).toBeLessThanOrEqual(0);
    });
  }

  // Re-review 6a-1: the calm page is calm from its first paint (FirstPaint.tsx): with its scripts held back, so before
  // any hydration, it is already static and its headings already ask for the display face (no swap after hydration).
  test('before hydration it is already the calm page, its headings in the display face', async ({ page }) => {
    await page.route('**/_next/static/chunks/*.js', (route) => route.abort());
    await page.goto('/');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await expect(html(page)).toHaveAttribute('data-js', '');
    const faces = await page.evaluate(() => [...document.querySelectorAll('.beat h2, #estanque h2')].map((h) => getComputedStyle(h).fontFamily));
    expect(faces.length).toBeGreaterThan(3);
    for (const f of faces) expect(f).toMatch(/displayFont/i);
  });

  test('a deep link to a beat lands on its section; a link to a stall\'s story, on its stall', async ({ page }) => {
    await page.goto('/#nubes');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await landedOn(page, '#nubes');
    await expect(page.locator('#nubes h2')).toBeFocused();
    await page.goto('/en/?tienda=los-3-toboganes');
    await expect(html(page)).toHaveAttribute('data-stage', 'static');
    await landedOn(page, '[data-calm-stall="los-3-toboganes"]');
    expect(new URL(page.url()).search).toBe('');
  });
});

// The film never pays for the stills (its LCP, its load): not one request for them, to the end of the scroll.
test('the film downloads no still', async ({ page }) => {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/film/stills/')) seen.push(request.url());
  });
  await page.goto('/');
  await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-calm-still] picture, picture[data-calm-still]')).toHaveCount(0);
  expect(seen).toEqual([]);
});

// Without JavaScript the film cannot play: the text it would keep out of sight is the page, in its own faces.
test('without JavaScript the beats\' headings and the pond\'s name are set in the display face', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).not.toHaveAttribute('data-js', /.*/);
  const faces = await page.evaluate(() => [...document.querySelectorAll('.beat h2, #estanque h2, .film-after__statement')].map((h) => getComputedStyle(h).fontFamily));
  expect(faces.length).toBeGreaterThan(3);
  for (const f of faces) expect(f).toMatch(/displayFont/i);
  await context.close();
});

// Task 6d, item 2 (N1): with JavaScript on and the film to come (no reduced motion), before its script runs, the
// WhatsApp pill is not shown and the hub bar's links are not in the tab order: hidden from the first paint. Under
// reduced motion (the calm page) and without JavaScript, the pill is there.
test('before the film\'s script runs, the pill is hidden and Tab never reaches the hub bar', async ({ page }) => {
  await page.route('**/_next/static/chunks/*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-js', '');
  await expect(page.locator('html')).not.toHaveAttribute('data-stage', /.*/);
  await expect(page.locator('[data-whatsapp-pill]')).toBeHidden();
  const reached: string[] = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const inBar = await page.evaluate(() => !!document.activeElement?.closest('[data-hub-bar], [data-dock]'));
    if (inBar) reached.push(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) ?? ''));
  }
  expect(reached).toEqual([]);
});
for (const how of ['reduced motion', 'no JavaScript'] as const) {
  test(`the pill shows from the first paint with ${how}`, async ({ browser }) => {
    const context = await browser.newContext(how === 'no JavaScript' ? { javaScriptEnabled: false } : { reducedMotion: 'reduce' });
    const page = await context.newPage();
    if (how === 'reduced motion') await page.route('**/_next/static/chunks/*.js', (route) => route.abort());
    await page.goto('/');
    await expect(page.locator('[data-whatsapp-pill]')).toBeVisible();
    // and it takes a tap (Task 6d, item 17: without JavaScript it was shown but pointer-free)
    const b = (await page.locator('[data-whatsapp-pill]').boundingBox())!;
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-whatsapp-pill]') !== null, { x: b.x + b.width / 2, y: b.y + b.height / 2 })).toBe(true);
    await context.close();
  });
}

// Task 6d, item 17 (final review 6a m11): without JavaScript the calm page is the calm page, styled from the server's
// HTML: the stall cards on their washi, with padding and the ruled edge, as with reduced motion.
test('without JavaScript the stall cards are styled as on the calm page', async ({ browser }) => {
  const styles = async (options: Parameters<typeof browser.newContext>[0]) => {
    const context = await browser.newContext({ ...options, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto('/');
    const card = await page.locator('[data-calm-stall="le-tigre-cakes"]').evaluate((el) => {
      const c = getComputedStyle(el);
      const boxes = [...document.querySelectorAll('.beat:not([data-beat="foot"]) .calm-still')].filter((s) => s.getBoundingClientRect().height > 0 && !s.querySelector('img')).length;
      return { bg: c.backgroundColor, pad: c.paddingTop, shadow: c.boxShadow, page: getComputedStyle(document.documentElement).backgroundColor, emptyStills: boxes };
    });
    await context.close();
    return card;
  };
  const calm = await styles({ reducedMotion: 'reduce' });
  const noJs = await styles({ javaScriptEnabled: false });
  expect(calm.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(noJs).toEqual(calm);
});

// Task 6d, item 9: the footer's languages are sized to their three items (it stretched into a ~1150 px pill), each a
// 44 px target, on their own ground.
test('the footer\'s language switch is three 44 px targets, no wider than they need', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto('/');
  const list = page.locator('[data-site-footer] nav ul');
  const box = (await list.boundingBox())!;
  expect(box.width).toBeLessThan(220);
  for (const a of await list.locator('a').all()) {
    const b = (await a.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  expect(await list.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await context.close();
});

/* ------------------------------------------------------------ the film's ways out */

test('no WebGL: the calm page, its stills, no canvas', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/.test(type)) return null;
      return (get as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof get;
  });
  await page.goto('/#subida');
  await expect(html(page)).toHaveAttribute('data-stage', 'static');
  await landedOn(page, '#subida');
  await expect(page.locator('[data-calm-still="climb"] img')).toBeVisible();
  await navigatesCalm(page);
});

test('the ink world fails to load (its GLB blocked): the calm page, on the beat the link asked for', async ({ page }) => {
  await page.route('**/film/ink/world.pk.glb', (route) => route.abort());
  await page.goto('/#descenso');
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await landedOn(page, '#descenso');
  await expect(page.locator('[data-calm-still="descent"] img')).toBeVisible();
  await navigatesCalm(page);
});

test('a WebGL context lost for good mid-journey: the calm page, on the beat the visitor was watching', async ({ page }) => {
  await page.goto('/');
  await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
  // inside the cloud bank's beat ("Entre las nubes": 0.64-0.75 of the scroll since Task 6a)
  await scrollFilmTo(page, 0.69);
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-film-canvas] canvas')!;
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext;
    gl.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await landedOn(page, '#nubes');
  await expect(page.locator('[data-calm-still="clouds"] img')).toBeVisible();
  await navigatesCalm(page);
});

test('a frame that throws on the plaza: the calm page, on the plaza\'s stalls', async ({ page }) => {
  await page.goto('/#plaza');
  await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
  await page.evaluate(() => ((window as Window & { __filmThrow?: boolean }).__filmThrow = true));
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  // (the plaza is its stalls on the calm page: right after the opening, Task 6d item 13)
  await landedOn(page, '[data-calm-stalls]');
  await expect(page.locator('[data-calm-stalls]')).toBeVisible();
  await navigatesCalm(page);
});

test('a frame that throws inside a stall\'s story: the calm page, on that stall', async ({ page }) => {
  await page.goto('/?tienda=le-tigre-cakes');
  await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug), READY).toBe('le-tigre-cakes');
  await page.evaluate(() => ((window as Window & { __filmThrow?: boolean }).__filmThrow = true));
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await landedOn(page, '[data-calm-stall="le-tigre-cakes"]');
  await expect(page.locator('[data-shop-story]')).toBeHidden();
  await navigatesCalm(page);
});

// Review 6a, minor 2: a failure under the pond surfaces at once, with no Back to wait for (a history traversal
// could restore the film's scroll over the landing): the calm page on the pond's bio and contact, and it stays.
test('a frame that throws under the pond: the calm page, on the pond\'s bio and contact, and it stays there', async ({ page }) => {
  await page.goto('/#plaza');
  await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
  await expect(html(page)).toHaveAttribute('data-hub', '', READY);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-pond-key]')!.click());
  await expect(html(page)).toHaveAttribute('data-pond', 'open', READY);
  await page.evaluate(() => ((window as Window & { __filmThrow?: boolean }).__filmThrow = true));
  await expect(html(page)).toHaveAttribute('data-stage', 'failed', READY);
  await landedOn(page, '#estanque');
  await page.waitForTimeout(1500);
  await landedOn(page, '#estanque');
  await expect(html(page)).not.toHaveAttribute('data-pond', /.*/);
  await expect(page.locator('[data-pond-panel]')).not.toHaveAttribute('role', 'dialog');
  expect(await page.locator('[inert]').count()).toBe(0);
  expect(new URL(page.url()).search).toBe('');
  await navigatesCalm(page);
});

// The runtime monitor (spec §8b): ~2 s under 40 fps drops the film to lite; lite still under 20 fps for ~4 s is its
// last resort, the calm page. Every frame made slow on purpose (a busy main thread in each animation frame).
for (const busy of [{ ms: 25, ends: 'lite' }, { ms: 80, ends: 'calm' }] as const) {
  test(`frames of ${busy.ms} ms: the monitor ${busy.ends === 'lite' ? 'drops to lite and the film plays on' : 'drops to lite, then gives way to the calm page'}`, async ({ page }) => {
    await page.addInitScript((ms) => {
      (window as Window & { __filmNoRescue?: boolean }).__filmNoRescue = false;
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          if (document.documentElement.dataset.stage === 'ready') {
            const end = performance.now() + ms;
            while (performance.now() < end) {
              /* a slow frame */
            }
          }
          cb(t);
        });
    }, busy.ms);
    await page.goto('/#subida');
    await expect(html(page)).toHaveAttribute('data-stage', 'ready', READY);
    await expect.poll(() => page.evaluate(() => window.__film!.lite), { timeout: 15_000 }).toBe(true);
    if (busy.ends === 'lite') {
      await page.waitForTimeout(8000);
      await expect(html(page)).toHaveAttribute('data-stage', 'ready');
      expect(await page.evaluate(() => window.__film!.fps)).toBeGreaterThan(20);
    } else {
      await expect(html(page)).toHaveAttribute('data-stage', 'failed', { timeout: 20_000 });
      await landedOn(page, '#subida');
      await navigatesCalm(page);
    }
  });
}
