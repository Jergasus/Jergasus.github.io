import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { contact } from '@/content/contact';
import { projects } from '@/content/projects';
import { BEATS, beatMid } from '@/content/story';
import { HUB, darkSlot, hubPanBounds, hubPose, pickable } from '@/features/film/hub';
import { frameAt, type FilmFrame } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Act 2, the hub (spec §8f/§8g): out through Le Tigre's glass and up over a
// plaza where every client is a stall, the dark one (yours) at its head. The
// scroll ends there and the plaza is the end of the page: a 2D drag or a
// trackpad pans it, a tap chooses a stall (stub hooks for Tasks 5/5b), the
// dark stall wears its cue and flickers when idle, a compact footer bar and
// the WhatsApp pill sit over it. The venue (the 3D) is a placeholder.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const EXIT = BEATS.find((b) => b.id === 'exit')!;
const HUB_BEAT = BEATS.find((b) => b.id === 'hub')!;
const BUILD = BEATS.find((b) => b.id === 'build')!;
const DARK = darkSlot(HUB).index;
const TOBOGANES = HUB.find((s) => s.slug === 'los-3-toboganes')!.index;
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Hub = { tap: string; click: string; enter: string; lightUp: string; yours: string; allWork: string; work: string };
const COPY: Record<'es' | 'ca' | 'en', Hub> = {
  es: readJson('messages/es.json').film.hub,
  ca: readJson('messages/ca.json').film.hub,
  en: readJson('messages/en.json').film.hub,
};

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      target: f.target,
      layout: f.layout,
      lite: f.lite,
      frame: structuredClone(f.frame) as FilmFrame,
      drawCalls: f.drawCalls,
      maxDrawCalls: f.maxDrawCalls,
      loaded: { ...f.loaded },
      hub: structuredClone({ target: f.hub.target, pan: f.hub.pan, hover: f.hub.hover, quads: f.hub.quads, flickers: f.hub.flickers, flicker: f.hub.flicker, entered: f.hub.entered }),
      finale: f.finale,
    };
  });
const atPlaza = async (page: Page, hash = '#plaza') => {
  await page.goto(`/${hash}`);
  await waitReady(page);
  await expect.poll(async () => (await film(page)).loaded.street, READY).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
};
/** A slot's front centre on screen (CSS px). */
const centreOf = async (page: Page, index: number) => {
  const q = (await film(page)).hub.quads[index];
  expect(q.depth).toBeGreaterThan(0);
  return { x: (q.pts[0] + q.pts[2] + q.pts[4] + q.pts[6]) / 4, y: (q.pts[1] + q.pts[3] + q.pts[5] + q.pts[7]) / 4 };
};
const maxScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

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

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test.describe(`at ${viewport.width}`, () => {
    test.use({ viewport });

    test('#plaza lands on the plaza, every client a stall, the dark one at its head; the scroll ends there', async ({ page }) => {
      await atPlaza(page);
      const at = await film(page);
      expect(at.frame.beat).toBe('hub');
      expect(at.frame.hub).toBe(1);
      expect(at.p).toBeCloseTo(beatMid(HUB_BEAT), 3);
      expect(cameraGap(at.frame, frameAt(at.p, at.layout))).toBeLessThan(1e-9);
      // The arrival frame is the hub pose at pan 0.
      const pose = hubPose(HUB, at.layout, { x: 0, z: 0 });
      for (let i = 0; i < 3; i++) expect(at.frame.camera.position[i]).toBeCloseTo(pose.position[i], 6);
      // Every stall you can choose has its front in front of the camera; the dark one on screen.
      expect(at.hub.quads).toHaveLength(projects.length + 1);
      for (const q of at.hub.quads) expect(q.depth).toBeGreaterThan(0);
      const dark = await centreOf(page, DARK);
      expect(dark.x).toBeGreaterThan(0);
      expect(dark.x).toBeLessThan(viewport.width);
      expect(dark.y).toBeGreaterThan(0);
      expect(dark.y).toBeLessThan(viewport.height);
      // The plaza is the end of the page: scrolled to the bottom, the film is at its very end, on the plaza.
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await expect.poll(async () => (await film(page)).p, READY).toBeGreaterThan(0.999);
      expect((await film(page)).frame.beat).toBe('hub');
      // The full footer and the contact block stay in the document, out of sight.
      for (const selector of ['[data-site-footer]', '#hablemos']) {
        const box = (await page.locator(selector).boundingBox())!;
        expect(box.width * box.height, selector).toBeLessThanOrEqual(1);
      }
      await expect(page.locator(`[data-site-footer] a[href="${contact.instagram}"]`)).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('the WhatsApp pill and the footer bar: hidden through the film, shown on the plaza', async ({ page }) => {
      const pill = page.locator('[data-whatsapp-pill]');
      const bar = page.locator('[data-hub-bar]');
      await page.goto('/#vida');
      await waitReady(page);
      await expect(pill).toBeHidden();
      await expect(bar).toBeHidden();
      expect(await bar.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
      await scrollTo(page, EXIT.from + 0.5 * (EXIT.to - EXIT.from));
      await expect(pill).toBeHidden();
      await scrollTo(page, 1);
      await expect(pill).toBeVisible();
      await expect(bar).toBeVisible();
      expect(await bar.evaluate((el) => (el as HTMLElement).inert)).toBe(false);
      await expect(bar.locator(`a[href="${contact.instagram}"]`)).toHaveCount(1);
      await expect(bar.locator(`a[href="mailto:${contact.email}"]`)).toHaveCount(1);
      await expect(bar.locator('a[href="/trabajos/"]')).toHaveText(COPY.es.work);
      await expect(bar.locator('a[hreflang]')).toHaveCount(3);
      // The pill stands clear of the bar.
      const pillBox = (await pill.boundingBox())!;
      const barBox = (await bar.boundingBox())!;
      expect(pillBox.y + pillBox.height).toBeLessThanOrEqual(barBox.y + 1);
    });

    test('a mouse drag pans the plaza (damped, clamped) and never chooses a stall', async ({ page }) => {
      await atPlaza(page);
      const c = { x: viewport.width / 2, y: viewport.height * 0.55 };
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x + 60, c.y, { steps: 6 });
      const mid = await film(page);
      expect(mid.hub.target.x).toBeLessThan(0);
      // Damped: the drawn pan follows the asked one, a step behind.
      expect(Math.abs(mid.hub.pan.x)).toBeLessThan(Math.abs(mid.hub.target.x) + 1e-9);
      await page.mouse.move(c.x + 5000, c.y, { steps: 10 });
      await page.mouse.up();
      const bounds = hubPanBounds(HUB, { w: viewport.width, h: viewport.height });
      const end = await film(page);
      expect(end.hub.target.x).toBeCloseTo(bounds.x[0], 6);
      await expect.poll(async () => (await film(page)).hub.pan.x, READY).toBeCloseTo(bounds.x[0], 2);
      expect(end.hub.entered).toBeNull();
      expect(end.finale).toBeNull();
    });

    test('a tap on the dark stall asks for the finale; on a lit stall, its story (stub hooks)', async ({ page }) => {
      const logs: string[] = [];
      page.on('console', (m) => logs.push(m.text()));
      await atPlaza(page);
      const dark = await centreOf(page, DARK);
      await page.mouse.click(dark.x, dark.y);
      await expect.poll(async () => (await film(page)).finale).toBe('requested');
      expect(logs.some((l) => l.includes('light up requested'))).toBe(true);
      // Bring Los Tres Toboganes on screen (pan to its wing), then tap it.
      const slot = HUB.find((s) => s.index === TOBOGANES)!;
      await page.evaluate(({ x, z }) => {
        window.__film!.hub.target.x = x;
        window.__film!.hub.target.z = z;
      }, { x: Math.max(slot.x - darkSlot(HUB).x, hubPanBounds(HUB, { w: viewport.width, h: viewport.height }).x[0]), z: 0 });
      await page.waitForTimeout(900);
      const at = await centreOf(page, TOBOGANES);
      await page.mouse.click(Math.min(Math.max(at.x, 5), viewport.width - 5), at.y);
      await expect.poll(async () => (await film(page)).hub.entered).toBe('los-3-toboganes');
    });

    test('nothing third-party loads on the plaza, and it stays under 60 draw calls', async ({ page, baseURL }) => {
      const urls: string[] = [];
      page.on('request', (r) => urls.push(r.url()));
      await atPlaza(page);
      await page.waitForLoadState('networkidle');
      expect(urls.filter((u) => new URL(u).origin !== new URL(baseURL!).origin)).toEqual([]);
      const { maxDrawCalls, drawCalls } = await film(page);
      test.info().annotations.push({ type: 'draw calls on the plaza', description: `${viewport.width}: ${drawCalls} (max ${maxDrawCalls})` });
      expect(drawCalls).toBeGreaterThan(10);
      expect(maxDrawCalls).toBeLessThan(60);
    });
  });
}

test('on a desktop, a mouse over a stall lights it and shows its name; the cursor says so', async ({ page }) => {
  await atPlaza(page);
  const at = await centreOf(page, TOBOGANES);
  await page.mouse.move(at.x, at.y);
  await expect.poll(async () => (await film(page)).hub.hover).toBe(TOBOGANES);
  await expect(page.locator('html')).toHaveAttribute('data-hub-hover', '');
  await expect(page.locator('[data-hub-name]')).toHaveText('Los Tres Toboganes');
  await expect(page.locator('[data-hub-name]')).toBeVisible();
  await expect(page.locator('body')).toHaveCSS('cursor', 'pointer');
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await film(page)).hub.hover).toBe(-1);
  await expect(page.locator('[data-hub-name]')).toBeHidden();
});

test('a trackpad (or shift+wheel) pans across; a scroll up at the arrival frame returns into the film', async ({ page }) => {
  await atPlaza(page);
  await page.mouse.move(720, 500);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Shift');
  // Shift+wheel down scrolls sideways like a page does: the view moves right.
  await expect.poll(async () => (await film(page)).hub.target.x).toBeGreaterThan(0);
  await page.mouse.wheel(-200, 0);
  await expect.poll(async () => (await film(page)).hub.target.x).toBeLessThan(0);
  // Two fingers down the pad (a scroll down) go toward the head; the page does not move.
  const y = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await film(page)).hub.target.z).toBeLessThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  // Back up: first to the arrival frame, then the page scrolls back into the film.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await film(page)).target, READY).toBeLessThan(HUB_BEAT.from);
  await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/, READY);
});

test.describe('on a phone (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** A one-finger swipe through Chromium's touch input (pointer events, touch-action honoured). */
  async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
    const cdp = await page.context().newCDPSession(page);
    const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.x, from.y) });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }

  test('the cue reads "Toca para encender"; the plaza takes one-finger drags (pinch still zooms)', async ({ page }) => {
    await atPlaza(page);
    const cue = page.locator('[data-hub-cue-label]');
    await expect(cue).toBeVisible();
    await expect.poll(() => cue.evaluate((el) => (el as HTMLElement).innerText.trim().toLowerCase())).toBe(COPY.es.tap.toLowerCase());
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).touchAction)).toBe('pinch-zoom');
    expect(await page.locator('[data-film-canvas]').evaluate((el) => getComputedStyle(el).touchAction)).toBe('pinch-zoom');
  });

  test('a sideways swipe pans the plaza; a swipe down at the arrival frame scrolls back into the film', async ({ page }) => {
    await atPlaza(page);
    await swipe(page, { x: 300, y: 500 }, { x: 120, y: 505 });
    await expect.poll(async () => (await film(page)).hub.target.x).toBeGreaterThan(0);
    expect((await film(page)).hub.entered).toBeNull();
    const y = await page.evaluate(() => window.scrollY);
    await swipe(page, { x: 200, y: 300 }, { x: 200, y: 700 }, 16);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(y - 100);
    // A swipe down from the first screen of the plaza always gets out: keep going and the film plays back.
    for (let i = 0; i < 4; i++) await swipe(page, { x: 200, y: 250 }, { x: 200, y: 750 }, 16);
    await expect.poll(async () => (await film(page)).target, READY).toBeLessThan(HUB_BEAT.from);
    // Out of the plaza the page scrolls natively again.
    await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).touchAction)).toBe('auto');
  });

  test('a tap on the dark stall asks for the finale', async ({ page }) => {
    await atPlaza(page);
    const dark = await centreOf(page, DARK);
    await page.touchscreen.tap(dark.x, dark.y);
    await expect.poll(async () => (await film(page)).finale).toBe('requested');
  });
});

for (const locale of ['es', 'ca', 'en'] as const) {
  test(`${locale}: the dark stall's cue says ${COPY[locale].click} with a mouse`, async ({ page }) => {
    await atPlaza(page, locale === 'es' ? '#plaza' : `${locale}/#plaza`);
    const cue = page.locator('[data-hub-cue-label]');
    await expect(cue).toBeVisible();
    await expect.poll(() => cue.evaluate((el) => (el as HTMLElement).innerText.trim().toLowerCase())).toBe(COPY[locale].click.toLowerCase());
  });
}

test('after ~4 s idle on the plaza the dark sign tries to start, never before; any input resets the wait', async ({ page }) => {
  await atPlaza(page);
  // Any input starts the wait again.
  await page.mouse.move(20, 20);
  const t0 = Date.now();
  await expect.poll(async () => (await film(page)).hub.flicker).toBe(0);
  const before = (await film(page)).hub.flickers;
  await page.waitForTimeout(2500);
  expect((await film(page)).hub.flickers).toBe(before);
  await expect.poll(async () => (await film(page)).hub.flickers, { timeout: 8000 }).toBeGreaterThan(before);
  expect(Date.now() - t0).toBeGreaterThan(3500);
  // A move resets it: no new attempt starts for another ~4 s.
  await page.mouse.move(10, 10);
  await expect.poll(async () => (await film(page)).hub.flicker).toBe(0);
  const after = (await film(page)).hub.flickers;
  await page.waitForTimeout(1500);
  expect((await film(page)).hub.flickers).toBe(after);
});

test('the keyboard: the list of stalls brings the film to the plaza and calls the same hooks', async ({ page }) => {
  await page.goto('/#construccion');
  await waitReady(page);
  const enter = page.getByRole('button', { name: `Entrar en ${projects[0].name}` });
  await enter.focus();
  await expect.poll(async () => (await film(page)).frame.hub, READY).toBe(1);
  expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await film(page)).hub.entered).toBe(projects[0].slug);
  const names = await page.locator('[data-hub-list] [data-hub-slot]').allTextContents();
  expect(names).toEqual([...pickable(HUB).filter((s) => s.slug).map((s) => `Entrar en ${projects.find((p) => p.slug === s.slug)!.name}`), COPY.es.lightUp]);
  const light = page.getByRole('button', { name: COPY.es.lightUp });
  await light.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await film(page)).finale).toBe('requested');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: COPY.es.allWork })).toBeFocused();
});

// The plaza will be daytime (spec §8g): the cue, the hover and the bar must read on a bright scene too.
test('the overlay reads on a light backdrop as on a dark one: opaque chips, doubled strokes', async ({ page }) => {
  await atPlaza(page);
  const at = await centreOf(page, TOBOGANES);
  await page.mouse.move(at.x, at.y);
  await expect(page.locator('[data-hub-name]')).toBeVisible();
  const ratios = await page.evaluate(() => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (fg: number[], bg: number[]) => {
      const a = fg[3] ?? 1;
      return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
    };
    const contrast = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const out: Record<string, number> = {};
    for (const [name, selector] of [['cue', '[data-hub-cue-label]'], ['name', '[data-hub-name]'], ['bar', '[data-hub-bar]']] as const) {
      const s = getComputedStyle(document.querySelector(selector)!);
      for (const [backdrop, colour] of [['light', [255, 255, 255]], ['dark', [0, 0, 0]]] as const) {
        const chip = over(rgb(s.backgroundColor), [...colour]);
        out[`${name} on ${backdrop}`] = contrast(over(rgb(s.color), chip), chip);
      }
    }
    // The strokes: the dark one under shows on white, the light one over shows on black.
    const under = rgb(getComputedStyle(document.querySelector('.hub-edge--under')!).stroke);
    const cue = rgb(getComputedStyle(document.querySelector('.hub-edge--cue')!).stroke);
    out['under-stroke on light'] = contrast(over(under, [255, 255, 255]), [255, 255, 255]);
    out['cue-stroke on dark'] = contrast(cue, [0, 0, 0]);
    return out;
  });
  for (const [what, ratio] of Object.entries(ratios)) {
    if (what.includes('stroke')) expect(ratio, what).toBeGreaterThanOrEqual(3);
    else expect(ratio, what).toBeGreaterThanOrEqual(4.5);
  }
});

test('the venue loads lazily (not during the build) and lite drops the far stalls: fewer draw calls', async ({ browser }) => {
  const calls: Record<string, number> = {};
  for (const tier of ['full', 'lite'] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript((lite) => {
      (window as unknown as { __filmHoldTier: boolean }).__filmHoldTier = true;
      if (lite) Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
    }, tier === 'lite');
    const page = await context.newPage();
    const asked: string[] = [];
    page.on('request', (r) => {
      if (/\/street\//.test(r.url())) asked.push(r.url());
    });
    await page.goto('/#construccion');
    await waitReady(page);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    await scrollTo(page, ALIVE.to - 0.01);
    await expect.poll(async () => (await film(page)).loaded.street, READY).toBe(true);
    await scrollTo(page, 1);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const at = await film(page);
    expect(at.lite).toBe(tier === 'lite');
    calls[tier] = at.drawCalls;
    await context.close();
  }
  expect(calls.lite).toBeLessThan(calls.full);
  expect(calls.full).toBeLessThan(60);
});

test('a venue that fails to load is asked for once; the plaza still works (taps, the cue)', async ({ page }) => {
  let asked = 0;
  await page.route('**/street/street.glb', (route) => {
    asked++;
    return route.abort();
  });
  await page.goto('/#plaza');
  await waitReady(page);
  await page.waitForTimeout(2000);
  expect(asked).toBeLessThanOrEqual(2);
  expect((await film(page)).loaded.street).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  const dark = await centreOf(page, DARK);
  await page.mouse.click(dark.x, dark.y);
  await expect.poll(async () => (await film(page)).finale).toBe('requested');
});

test('pacing: the exit takes about one build of scroll at 390 (±25 %), beats 1-4 keep their px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const run = await page.evaluate(() => {
    const r = document.querySelector('[data-film]')!.getBoundingClientRect();
    return r.height - window.innerHeight;
  });
  const px = (b: { from: number; to: number }) => (b.to - b.from) * run;
  expect(px(BUILD)).toBeCloseTo(2281, -1);
  expect(Math.abs(px(EXIT) - px(BUILD)) / px(BUILD)).toBeLessThanOrEqual(0.25);
  // And the scroll's last stretch is the plaza (nothing after it but the page's end).
  expect(BEATS.filter((b) => b.to > b.from).at(-1)!.id).toBe('hub');
  expect(await maxScroll(page)).toBeGreaterThan(0);
});

test('the exit: a continuous camera from Le Tigre\'s hold out through the glass and up to the plaza', async ({ page }) => {
  await page.goto('/#vida');
  await waitReady(page);
  let prev = (await film(page)).frame;
  for (let p = EXIT.from; p <= HUB_BEAT.from + 1e-9; p += (EXIT.to - EXIT.from) / 8) {
    await scrollTo(page, Math.min(p, 1));
    const f = (await film(page)).frame;
    expect(cameraGap(f, frameAt(f.p, (await film(page)).layout))).toBeLessThan(1e-9);
    expect(cameraGap(prev, f)).toBeLessThan(25);
    prev = f;
  }
  expect(prev.hub).toBeGreaterThanOrEqual(0);
  expect(prev.street).toBe(1);
});
