import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { contact } from '@/content/contact';
import { projects } from '@/content/projects';
import { BEATS, JOURNEY_END, JOURNEY_VH, beatMid } from '@/content/story';
import { HUB, hubPanBounds, hubPose, pickable } from '@/features/film/hub';
import { frameAt, type FilmFrame } from '@/features/film/timeline';
import { axIgnored, expectChromeHidden, expectChromeShown } from './chrome';
import { expect, test } from './fixtures';
import { panToward } from './plaza';

// The hub (spec §8g/§8h): the journey lands on a plaza of stalls around a koi
// pond, the client businesses on one wing and the own products on the other.
// The scroll ends there and the plaza is the end of the page: every gesture
// pans it (a drag, a wheel, a trackpad), a tap chooses a stall (its story,
// shop.spec.ts; a product opens its case page), and a compact footer bar and
// the WhatsApp pill sit over it. The venue is the real-time plaza (Plaza.ts).

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const HUB_BEAT = BEATS.find((b) => b.id === 'hub')!;
const DESCENT = BEATS.find((b) => b.id === 'descent')!;
const TIGRE = HUB.find((s) => s.slug === 'le-tigre-cakes')!.index;
const TOBOGANES = HUB.find((s) => s.slug === 'los-3-toboganes')!.index;
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Hub = { enter: string; work: string; linkedin: string; github: string; top: string; hint: string };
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
      hub: structuredClone({ target: f.hub.target, pan: f.hub.pan, hover: f.hub.hover, quads: f.hub.quads, hinted: f.hub.hinted, peek: f.hub.peek, peekMax: f.hub.peekMax }),
      shop: f.shop.slug,
    };
  });
const atPlaza = async (page: Page, hash = '#plaza') => {
  await page.goto(`/${hash}`);
  await waitReady(page);
  await expect.poll(async () => (await film(page)).loaded.plaza, READY).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
  // The arrival's pan hint (a short peek) has played: the camera is still on the arrival frame.
  await expect.poll(async () => (await film(page)).hub.hinted, READY).toBe(true);
  await expect.poll(async () => (await film(page)).hub.peek, READY).toBe(0);
};
/** A slot's front centre on screen (CSS px). */
const centreOf = async (page: Page, index: number) => {
  const q = (await film(page)).hub.quads[index];
  expect(q.depth).toBeGreaterThan(0);
  return { x: (q.pts[0] + q.pts[2] + q.pts[4] + q.pts[6]) / 4, y: (q.pts[1] + q.pts[3] + q.pts[5] + q.pts[7]) / 4 };
};
const maxScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
/** p at a share of the journey (the journey runs over p 0 .. JOURNEY_END), and an instant scroll there. */
const pAtJourney = (share: number) => share * JOURNEY_END;
const scrollInstant = (page: Page, p: number) =>
  page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);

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

    test('#plaza lands on the plaza, every client and product a stall, Le Tigre whole in view; the scroll ends there', async ({ page }) => {
      await atPlaza(page);
      const at = await film(page);
      expect(at.frame.beat).toBe('hub');
      expect(at.frame.hub).toBe(1);
      expect(at.p).toBeCloseTo(beatMid(HUB_BEAT), 3);
      // (The page's camera is the manifest's hand-off camera, which the Node-side frameAt has to within ~1e-5 m.)
      expect(cameraGap(at.frame, frameAt(at.p, at.layout))).toBeLessThan(1e-4);
      // The arrival frame is the journey's hand-off camera, at pan 0.
      const pose = hubPose(at.layout, { x: 0, z: 0 });
      for (let i = 0; i < 3; i++) expect(at.frame.camera.position[i]).toBeCloseTo(pose.position[i], 4);
      // Every stall you can choose has its front in front of the camera; Le Tigre's whole front on screen (spec §8h).
      expect(at.hub.quads).toHaveLength(projects.length);
      for (const q of at.hub.quads) expect(q.depth).toBeGreaterThan(0);
      const tigre = at.hub.quads[TIGRE].pts;
      for (let c = 0; c < 4; c++) {
        expect(tigre[2 * c]).toBeGreaterThanOrEqual(0);
        expect(tigre[2 * c]).toBeLessThanOrEqual(viewport.width);
        expect(tigre[2 * c + 1]).toBeGreaterThanOrEqual(0);
        expect(tigre[2 * c + 1]).toBeLessThanOrEqual(viewport.height);
      }
      // The plaza is the end of the page: scrolled to the bottom, the film is at its very end, on the plaza.
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await expect.poll(async () => (await film(page)).p, READY).toBeGreaterThan(0.999);
      expect((await film(page)).frame.beat).toBe('hub');
      // The pond's bio, the contact block and the footer stay in the document, out of sight.
      for (const selector of ['[data-site-footer]', '#hablemos', '#estanque']) {
        const box = (await page.locator(selector).boundingBox())!;
        expect(box.width * box.height, selector).toBeLessThanOrEqual(1);
      }
      await expect(page.locator(`#hablemos a[href="${contact.instagram}"]`)).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('the WhatsApp pill and the footer bar: hidden through the film, shown on the plaza', async ({ page }) => {
      const pill = page.locator('[data-whatsapp-pill]');
      const bar = page.locator('[data-hub-bar]');
      await page.goto('/#subida');
      await waitReady(page);
      // (fix round 1, I5: faded and inert while hidden, never out of the render tree: hidden to every way in)
      await expectChromeHidden(page, pill, 'the pill');
      await expectChromeHidden(page, bar.locator('a').first(), 'the bar');
      expect(await bar.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
      await scrollTo(page, DESCENT.from + 0.5 * (DESCENT.to - DESCENT.from));
      await expectChromeHidden(page, pill, 'the pill');
      await scrollTo(page, 1);
      await expectChromeShown(page, pill, 'the pill');
      await expectChromeShown(page, bar.locator('a').first(), 'the bar');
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

    test('a mouse drag grabs the plaza (1:1), gives a little past the edge and springs back; never a tap', async ({ page }) => {
      await atPlaza(page);
      const c = { x: viewport.width / 2, y: viewport.height * 0.55 };
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x + 60, c.y + 40, { steps: 6 });
      const mid = await film(page);
      // Grab the world: right and down move the camera left and forward (toward the head).
      expect(mid.hub.target.x).toBeLessThan(0);
      expect(mid.hub.target.z).toBeLessThan(0);
      // 1:1 under the pointer (Task 6c, motion audit 3): the drawn pan is the asked one by the next frame.
      await expect.poll(async () => { const f = await film(page); return Math.abs(f.hub.pan.x - f.hub.target.x) + Math.abs(f.hub.pan.z - f.hub.target.z); }).toBeLessThan(1e-9);
      await page.mouse.move(c.x + 5000, c.y + 40, { steps: 10 });
      const bounds = hubPanBounds(HUB, { w: viewport.width, h: viewport.height });
      const range = bounds.x[1] - bounds.x[0];
      // The rubber band: past the edge, never more than ~15 % of the range.
      const over = (await film(page)).hub.target.x;
      expect(over).toBeLessThan(bounds.x[0]);
      expect(over).toBeGreaterThanOrEqual(bounds.x[0] - 0.15 * range - 1e-6);
      // the drawn pan every frame from the release: it springs back from where it was let go, never further out
      // (fix round 1, I1: a glide from there went 3.6-3.7 m past the edge)
      await page.evaluate(() => {
        const w = window as unknown as { __pans: number[] };
        w.__pans = [];
        const rec = () => {
          w.__pans.push(window.__film!.hub.pan.x);
          if (w.__pans.length < 120) requestAnimationFrame(rec);
        };
        requestAnimationFrame(rec);
      });
      const atRelease = (await film(page)).hub.pan.x;
      await page.mouse.up();
      // Released: back to the edge, the drawn pan springing back to it.
      const end = await film(page);
      // (The page pans from the manifest's camera: the bound to within ~1e-5 m of the Node-side one.)
      expect(end.hub.target.x).toBeCloseTo(bounds.x[0], 4);
      await expect.poll(async () => (await film(page)).hub.pan.x, READY).toBeCloseTo(bounds.x[0], 2);
      const pans = await page.evaluate(() => (window as unknown as { __pans: number[] }).__pans);
      expect(Math.min(...pans)).toBeGreaterThanOrEqual(Math.min(atRelease, bounds.x[0]) - 1e-6);
      expect(end.shop).toBeNull();
    });

    // Task 6c, motion audit 3: let go mid-swipe, the plaza glides on in the swipe's direction and eases to a stop
    // (no dead stop at release); let go after holding still, it stays where it was.
    test('a swipe let go glides on and eases to a stop; a held drag let go stays put', async ({ page }) => {
      await atPlaza(page);
      const c = { x: viewport.width / 2, y: viewport.height * 0.55 };
      const bounds = hubPanBounds(HUB, { w: viewport.width, h: viewport.height });
      // a short quick swipe sideways from the middle (well inside the bounds), fired from the page itself one move a
      // frame and let go with the last move (deterministic: a loaded machine's late dispatch is not a held finger,
      // fix round 1 m1); the drawn pan recorded every frame from there
      const swipe = (held: number, dir = 1) =>
        page.evaluate(
          ([x, y, held, dir]) =>
            new Promise<{ up: { x: number; t: number }; after: number[]; target: number }>((done) => {
              const fire = (type: string, px: number) => {
                const el = document.elementFromPoint(px, y) ?? document.body;
                el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 9, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: px, clientY: y }));
              };
              fire('pointerdown', x);
              let i = 0;
              const after: number[] = [];
              const step = () => {
                i++;
                fire('pointermove', x + dir * i * 8);
                if (i < 6) return requestAnimationFrame(step);
                const up = () => {
                  const f = window.__film!;
                  const atUp = { x: f.hub.target.x, t: performance.now() };
                  fire('pointerup', x + dir * i * 8);
                  const target = f.hub.target.x;
                  const rec = () => {
                    after.push(f.hub.pan.x);
                    if (after.length < 90) requestAnimationFrame(rec);
                    else done({ up: atUp, after, target });
                  };
                  requestAnimationFrame(rec);
                };
                if (held) setTimeout(up, held);
                else up();
              };
              requestAnimationFrame(step);
            }),
          [c.x, c.y, held, dir] as const,
        );
      const r = await swipe(0);
      expect(r.up.x).toBeGreaterThan(bounds.x[0]);
      // it goes on past where the finger left it, the same way (to the edge at most, never past it)
      const way = Math.sign(r.up.x);
      expect(way).not.toBe(0);
      expect(way * (r.target - r.up.x)).toBeGreaterThan(0.02);
      expect(r.target).toBeGreaterThanOrEqual(bounds.x[0] - 1e-9);
      // and is still moving a few frames later, then settles on the target, never past it
      expect(way * (r.after[6] - r.up.x)).toBeGreaterThan(0.01);
      for (const x of r.after) expect(way * (x - r.target)).toBeLessThanOrEqual(1e-6);
      await expect.poll(async () => { const f = await film(page); return Math.abs(f.hub.pan.x - f.hub.target.x); }, READY).toBeLessThan(1e-3);
      // held still 150 ms before letting go (back toward the middle): no glide
      const h = await swipe(150, -1);
      expect(h.target).toBeCloseTo(h.up.x, 6);
    });

    test('a tap on a client\'s stall plays its story; the pond does nothing yet (its dive is Task 5b)', async ({ page }) => {
      await atPlaza(page);
      // Bring Los Tres Toboganes on screen (pan toward its wing), then tap it.
      const slot = HUB.find((s) => s.index === TOBOGANES)!;
      await page.evaluate(({ x, z }) => {
        window.__film!.hub.target.x = x;
        window.__film!.hub.target.z = z;
      }, panToward(slot, viewport));
      await page.waitForTimeout(900);
      const at = await centreOf(page, TOBOGANES);
      await page.mouse.click(Math.min(Math.max(at.x, 5), viewport.width - 5), at.y);
      await expect.poll(async () => (await film(page)).shop).toBe('los-3-toboganes');
      expect(new URL(page.url()).searchParams.get('tienda')).toBe('los-3-toboganes');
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
  await expect(page.locator('[data-hub-name]')).toHaveCSS('opacity', '0');
});

// Owner ruling (after Task 4): every gesture pans the plaza, the vertical wheel and a trackpad's two fingers
// too; the way back into the film is the bar's "↑" (and the keyboard's Home).
test('every wheel pans the plaza (sideways across, up and down along) and never scrolls the page; Home and "↑" still go back', async ({ page }) => {
  await atPlaza(page);
  await page.mouse.move(720, 500);
  const y = await page.evaluate(() => window.scrollY);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Shift');
  // Shift+wheel down scrolls sideways like a page does: the view moves right.
  await expect.poll(async () => (await film(page)).hub.target.x).toBeGreaterThan(0);
  await page.mouse.wheel(-200, 0);
  await expect.poll(async () => (await film(page)).hub.target.x).toBeLessThan(0);
  // Up the wheel (or two fingers up a trackpad): the plaza comes with it, the camera toward its head.
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => (await film(page)).hub.target.z).toBeLessThan(0);
  // Down: back toward the entrance (as far as the pan goes); the page never moves either way.
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await film(page)).hub.target.z).toBeGreaterThan(0);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  expect((await film(page)).frame.hub).toBe(1);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  // Home on the plaza is the plaza's own key, as "↑": the start of the film, the focus on its first heading.
  await page.keyboard.press('Home');
  await expect.poll(async () => (await film(page)).target, READY).toBe(0);
  await expect(page.locator('#inicio h1')).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/, READY);
});

for (const [prefix, locale] of [['', 'es'], ['/ca', 'ca'], ['/en', 'en']] as const) {
  test(`${locale}: the bar's "↑" is labelled "${COPY[locale].top}"`, async ({ page }) => {
    await atPlaza(page, prefix ? `${prefix.slice(1)}/#plaza` : '#plaza');
    await expect(page.locator('[data-hub-bar] [data-hub-top]')).toHaveAttribute('aria-label', COPY[locale].top);
  });
}

test('the keyboard reaches "↑" from the list of stalls; Enter takes the film to its start and the focus to its first heading', async ({ page }) => {
  await atPlaza(page);
  // The list's last link ("all my work"), then the next Tab: the bar, its "↑" first.
  await page.locator('[data-hub-list]').getByRole('link', { name: COPY.es.work }).focus();
  await page.keyboard.press('Tab');
  const top = page.locator('[data-hub-bar] [data-hub-top]');
  await expect(top).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await film(page)).target, READY).toBe(0);
  await expect(page.locator('#inicio h1')).toBeFocused();
});

test('with reduced motion "↑" jumps at once (no smooth scroll)', async ({ page }) => {
  await atPlaza(page);
  // Turned on after the film started (the calm page is chosen on load).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const at = await page.evaluate(() => {
    const top = document.querySelector<HTMLElement>('[data-film]')!.getBoundingClientRect().top + window.scrollY;
    document.querySelector<HTMLElement>('[data-hub-bar] [data-hub-top]')!.click();
    // Read in the same task: a smooth scroll would still be on its way.
    return { y: window.scrollY, top };
  });
  expect(at.y).toBe(at.top);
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

  // Re-review 6a-2, R-A2: while the camera still sinks onto the plaza, a finger's vertical move is the page's scroll,
  // never a plaza pan: the arrival's peek is not spent on it. (Task 8, point 5: the plaza is no longer live there at
  // all, so the page simply scrolls the sink on.)
  test('during the sink a finger\'s move scrolls the page, never pans the plaza', async ({ page }) => {
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 0.86);
    const at = await film(page);
    expect(at.frame.hub).toBe(0);
    expect(at.frame.plaza).toBe(false);
    await swipe(page, { x: 200, y: 600 }, { x: 205, y: 380 }, 16);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ panned: window.__film!.hub.panned, target: { ...window.__film!.hub.target } }));
    expect(after.panned).toBe(false);
    expect(after.target).toEqual(at.hub.target);
    expect((await film(page)).target).toBeGreaterThan(at.target);
  });

  test('the plaza takes one-finger drags (pinch still zooms)', async ({ page }) => {
    await atPlaza(page);
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).touchAction)).toBe('pinch-zoom');
    expect(await page.locator('[data-film-canvas]').evaluate((el) => getComputedStyle(el).touchAction)).toBe('pinch-zoom');
  });

  // Owner, round 2: a finger on the plaza is always a free 2D pan that grabs the world; it never scrolls.
  test('a finger grabs the plaza on both axes and never scrolls the page, even past the edges', async ({ page }) => {
    await atPlaza(page);
    const y = await page.evaluate(() => window.scrollY);
    // Left: the view moves right. Down: the plaza comes down, the camera goes toward the head.
    await swipe(page, { x: 300, y: 500 }, { x: 120, y: 505 });
    await expect.poll(async () => (await film(page)).hub.target.x).toBeGreaterThan(0);
    await swipe(page, { x: 200, y: 300 }, { x: 200, y: 600 }, 16);
    await expect.poll(async () => (await film(page)).hub.target.z).toBeLessThan(0);
    expect((await film(page)).shop).toBeNull();
    // Far past every edge, both ways: the page never moves, and the plaza springs back inside its bounds.
    const bounds = hubPanBounds(HUB, { w: 390, h: 844 });
    for (const [a, b] of [
      [{ x: 200, y: 150 }, { x: 200, y: 800 }],
      [{ x: 200, y: 150 }, { x: 200, y: 800 }],
      [{ x: 200, y: 720 }, { x: 200, y: 100 }],
      [{ x: 200, y: 720 }, { x: 200, y: 100 }],
      [{ x: 200, y: 720 }, { x: 200, y: 100 }],
    ] as const) {
      await swipe(page, a, b, 16);
      expect(await page.evaluate(() => window.scrollY)).toBe(y);
    }
    const end = (await film(page)).hub.target;
    expect(end.z).toBeCloseTo(bounds.z[1], 6);
    expect((await film(page)).frame.hub).toBe(1);
    await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  });

  // Task 6c, motion audit 12: "↑" no longer rewinds the whole film at warp speed (the descent, the cut and the climb
  // replayed backwards in about a second): a veil, the jump under it, the veil lifted on the hanging scroll.
  test('"↑" veils, jumps to the start under the veil and lifts it: the film is never replayed backwards', async ({ page }) => {
    await atPlaza(page);
    await page.evaluate(() => {
      const w = window as unknown as { __ps: number[] };
      w.__ps = [];
      const tick = () => {
        w.__ps.push(window.__film!.p);
        if (w.__ps.length < 90) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.locator('[data-hub-top]').filter({ visible: true }).first().click();
    await expect(page.locator('[data-film-rewind]')).toHaveCount(1);
    await expect.poll(async () => (await film(page)).p, READY).toBe(0);
    await expect(page.locator('[data-film-rewind]')).toHaveCount(0, READY);
    await expect(page.locator('[data-film] h1')).toBeFocused();
    const ps = await page.evaluate(() => (window as unknown as { __ps: number[] }).__ps);
    // from the plaza straight to the start: no frame drawn on the way
    expect(ps.filter((p) => p > 0.02 && p < 0.98)).toEqual([]);
  });

  test('the bar\'s "↑" takes a finger back to the start of the film', async ({ page }) => {
    await atPlaza(page);
    const top = page.locator('[data-hub-bar] [data-hub-top]');
    await expect(top).toHaveAttribute('aria-label', COPY.es.top);
    await top.tap();
    await expect.poll(async () => (await film(page)).target, READY).toBe(0);
    await expect.poll(async () => (await film(page)).p, READY).toBe(0);
    expect(new URL(page.url()).hash).toBe('#plaza');
    // Out of the plaza the page scrolls natively again.
    await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
    expect(await page.locator('body').evaluate((el) => getComputedStyle(el).touchAction)).toBe('auto');
  });

});

test('the keyboard: the list of stalls brings the film to the plaza and calls the same hooks', async ({ page }) => {
  await page.goto('/#subida');
  await waitReady(page);
  const enter = page.getByRole('button', { name: `Entrar en ${projects[0].name}` });
  await enter.focus();
  await expect.poll(async () => (await film(page)).frame.hub, READY).toBe(1);
  expect((await enter.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await film(page)).shop).toBe(projects[0].slug);
  const names = await page.locator('[data-hub-list] [data-hub-slot]').allTextContents();
  expect(names).toEqual(pickable(HUB).map((s) => `Entrar en ${projects.find((p) => p.slug === s.slug)!.name}`));
  // Back out of its story (Esc): the focus comes back to the list, on the stall it chose.
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await film(page)).shop, READY).toBeNull();
  await expect(enter).toBeFocused();
  // The last stall, then the pond (Task 5b: the plaza's centre, after its stalls), then the full work list.
  await page.locator('[data-hub-list] [data-hub-slot]').last().focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-hub-list] [data-pond-key]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-hub-list]').getByRole('link', { name: COPY.es.work })).toBeFocused();
});

// The plaza is by day (spec §8g): the hover and the bar must read on a bright scene as on a dark one.
test('the overlay reads on a light backdrop as on a dark one: opaque chips, doubled strokes', async ({ page }) => {
  await atPlaza(page);
  const at = await centreOf(page, TOBOGANES);
  await page.mouse.move(at.x, at.y);
  await expect(page.locator('[data-hub-name]')).toBeVisible();
  const ratios = await page.evaluate(() => {
    // rgb()/rgba(), or color(srgb …) in 0..1
    const rgb = (s: string) => {
      const n = (s.match(/[\d.]+/g) ?? []).map(Number);
      return s.startsWith('color(srgb') ? [n[0] * 255, n[1] * 255, n[2] * 255, ...n.slice(3)] : n;
    };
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
    for (const [name, selector] of [['name', '[data-hub-name]'], ['bar', '[data-hub-bar] .hub-bar__ink']] as const) {
      const s = getComputedStyle(document.querySelector(selector)!);
      for (const [backdrop, colour] of [['light', [255, 255, 255]], ['dark', [0, 0, 0]]] as const) {
        const chip = over(rgb(s.backgroundColor), [...colour]);
        out[`${name} on ${backdrop}`] = contrast(over(rgb(s.color), chip), chip);
      }
    }
    // The strokes: the dark one under shows on white, the light one over shows on black.
    const under = rgb(getComputedStyle(document.querySelector('.hub-edge--under')!).stroke);
    const hover = rgb(getComputedStyle(document.querySelector('.hub-edge--hover')!).stroke);
    out['under-stroke on light'] = contrast(over(under, [255, 255, 255]), [255, 255, 255]);
    out['hover-stroke on dark'] = contrast(hover, [0, 0, 0]);
    return out;
  });
  for (const [what, ratio] of Object.entries(ratios)) {
    if (what.includes('stroke')) expect(ratio, what).toBeGreaterThanOrEqual(3);
    else expect(ratio, what).toBeGreaterThanOrEqual(4.5);
  }
});

// Spec §8i: the plaza is part of the ink world (nothing of the retired photoreal plaza loads). Lite drops the
// far tunnel's brush silhouettes: fewer draw calls.
test('the plaza is the ink world\'s; lite draws less', async ({ browser }) => {
  const calls: Record<string, number> = {};
  for (const tier of ['full', 'lite'] as const) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript((lite) => {
      (window as unknown as { __filmHoldTier: boolean }).__filmHoldTier = true;
      if (lite) Object.defineProperty(Navigator.prototype, 'deviceMemory', { configurable: true, get: () => 2 });
    }, tier === 'lite');
    const page = await context.newPage();
    const retired: string[] = [];
    page.on('request', (r) => {
      if (/\/film\/(plaza|journey)\//.test(r.url())) retired.push(r.url());
    });
    await page.goto('/');
    await waitReady(page);
    // On the stairs, where the tunnel's gates are drawn (the climb's beat: 0.22-0.64 of the scroll since Task 6a).
    await scrollTo(page, 0.3);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const at = await film(page);
    expect(at.lite).toBe(tier === 'lite');
    calls[tier] = at.drawCalls;
    await scrollTo(page, 1);
    await expect.poll(async () => (await film(page)).frame.hub, READY).toBe(1);
    expect(retired).toEqual([]);
    await context.close();
  }
  expect(calls.lite).toBeLessThan(calls.full);
  expect(calls.full).toBeLessThan(60);
});

// Task 6d, item 3 (final review 1.3): a resize or a rotation keeps the film's progress, not its pixel: on the plaza
// (portrait → landscape → portrait it fell back to p ≈ 0.46, mid-climb), under the pond (which then surfaced into the
// climb), and mid-climb, both ways.
test('a turned phone keeps the film where it was: on the plaza, under the pond, mid-climb', async ({ page }) => {
  const portrait = { width: 390, height: 844 }, landscape = { width: 844, height: 390 };
  const target = () => page.evaluate(() => window.__film!.target);
  const turn = async (to: { width: number; height: number }) => {
    await page.setViewportSize(to);
    await page.waitForTimeout(400);
  };
  await page.setViewportSize(portrait);
  await atPlaza(page);
  for (const to of [landscape, portrait, landscape, portrait]) {
    await turn(to);
    expect(await target(), `${to.width}x${to.height}`).toBeGreaterThan(0.999);
    await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  }
  // under the pond
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-pond-key]')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  for (const to of [landscape, portrait]) {
    await turn(to);
    await page.waitForTimeout(700);
    await expect(page.locator('html')).toHaveAttribute('data-pond', 'open');
    expect(await target()).toBeGreaterThan(0.999);
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveAttribute('data-pond', /.*/, READY);
  // mid-climb, both ways
  await scrollTo(page, 0.4);
  for (const to of [landscape, portrait]) {
    await turn(to);
    expect(Math.abs((await target()) - 0.4), `${to.width}x${to.height}`).toBeLessThan(0.002);
  }
});

// Task 6d fix round 1, I1: a phone's URL bar sliding in or out changes innerHeight only (the same width, the film's
// lvh height unchanged): it is not a resize. No scroll jump (an instant scrollTo mid-fling cancels an iPhone's
// momentum) and no change of progress, on the plaza, under the pond and mid-climb.
test('the URL bar sliding (innerHeight only) moves nothing: no scroll jump, the same progress', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as Window & { __scrollTos?: number };
    w.__scrollTos = 0;
    const real = window.scrollTo.bind(window);
    window.scrollTo = ((...a: Parameters<typeof window.scrollTo>) => {
      w.__scrollTos! += 1;
      (real as (...b: unknown[]) => void)(...a);
    }) as typeof window.scrollTo;
  });
  const toolbar = async (dh: number) => {
    const before = await page.evaluate(() => ({ target: window.__film!.target, y: window.scrollY, tos: (window as Window & { __scrollTos?: number }).__scrollTos! }));
    await page.evaluate((d) => {
      const h = 844 + d;
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => h });
      window.dispatchEvent(new Event('resize'));
    }, dh);
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ target: window.__film!.target, y: window.scrollY, tos: (window as Window & { __scrollTos?: number }).__scrollTos! }));
    expect(after.tos, `scrollTo calls (bar ${dh})`).toBe(before.tos);
    expect(after.y).toBe(before.y);
    expect(after.target).toBe(before.target);
  };
  await atPlaza(page);
  await toolbar(-56);
  await toolbar(0);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  // under the pond
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-pond-key]')!.click());
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  await toolbar(-56);
  await toolbar(0);
  await page.waitForTimeout(700);
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open');
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveAttribute('data-pond', /.*/, READY);
  // mid-climb
  await scrollTo(page, 0.4);
  await toolbar(-56);
  await toolbar(0);
});

// Re-review 6a-2, m-1: with the pond's LinkedIn focused the bar steps aside, but stays in the tab order: Shift+Tab
// goes back to the bar's last link (and the bar shows again), in Chromium and WebKit.
test('@webkit Shift+Tab from the pond\'s LinkedIn goes back to the plaza\'s bar', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  // (WebKit tabs to links with Alt held, as Safari does by default)
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const last = page.locator('[data-hub-bar] a').last();
  await last.focus();
  await page.keyboard.press(tab);
  await expect(page.locator('#estanque a[href*="linkedin.com"]')).toBeFocused();
  await page.keyboard.press(`Shift+${tab}`);
  await expect(last).toBeFocused();
  await expect(page.locator('[data-hub-bar]')).toHaveAttribute('data-shown', '');
  await expect(last).toBeInViewport();
});

// Re-review 6a-2, R-A3: a stall woken under a still cursor lets go once the page scrolls it away (the next move
// picks again). Task 8, point 5: nothing wakes during the sink any more (the plaza is live at rest only), so the case
// is now the camera leaving its rest under a still cursor: the page scrolled back up off the plaza.
test('a stall hovered at rest lets go once the page scrolls the plaza from under the cursor', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const q = await page.evaluate(() => {
    const all = window.__film!.hub.quads.filter((x) => x.depth > 0).map((x) => ({ i: x.index, x: (x.pts[0] + x.pts[2] + x.pts[4] + x.pts[6]) / 4, y: (x.pts[1] + x.pts[3] + x.pts[5] + x.pts[7]) / 4 }));
    return all.find((p) => p.x > 40 && p.x < innerWidth - 40 && p.y > 60 && p.y < innerHeight - 120) ?? null;
  });
  expect(q).not.toBeNull();
  await page.mouse.move(q!.x - 2, q!.y);
  await page.mouse.move(q!.x, q!.y);
  await expect.poll(async () => (await film(page)).hub.hover).toBe(q!.i);
  // the page scrolled back up into the sink (a key, the scrollbar): the camera leaves its rest, the stall lets go
  await scrollInstant(page, pAtJourney(0.9));
  await expect.poll(async () => (await film(page)).hub.hover).toBe(-1);
  await expect(page.locator('html')).not.toHaveAttribute('data-hub-hover', /.*/);
});

// Re-review 6a-1, I1: while the film plays, the Tab after the plaza's bar reaches the pond's links (LinkedIn first).
// They show on their own ground over the canvas, the plaza's chrome steps aside, and the focused link is what a tap at
// its centre hits (WCAG 2.4.7, 2.4.11).
test('the Tab after the plaza\'s bar reaches the pond\'s LinkedIn, shown over the canvas and never covered', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await page.locator('[data-hub-bar] a').last().focus();
  await page.keyboard.press('Tab');
  const linkedin = page.locator('#estanque a[href*="linkedin.com"]');
  await expect(linkedin).toBeFocused();
  await expect(linkedin).toBeInViewport();
  await expect.poll(() => linkedin.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('a') === el;
  })).toBe(true);
  // the plaza's bar and the pill step aside
  await expect(page.locator('[data-hub-bar]')).not.toHaveAttribute('data-shown', /.*/);
  // its ground is its own (opaque), over the film's canvas
  expect(await page.locator('#estanque').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(14, 10, 21)');
});

// Task 8, point 5 (owner: "la línea del bottom con toda la info aparece antes de haber completado el scroll en la plaza y
// poderte mover"): the plaza and its chrome go live only once the arrival is complete, the camera at rest on the
// hand-off view (Task 6a had them live from 85 % on, while the camera still sank). Before that nothing looks or is
// usable: the bar, the pill, a stall's wake. A stop just short of the end is carried there by the film itself.

test('at 85 % of the journey the plaza is not live yet: no bar, no pill, no stall wakes; the wheel still sinks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  const p = pAtJourney(0.85);
  await scrollInstant(page, p);
  await expect.poll(async () => Math.abs((await film(page)).p - p), READY).toBeLessThan(0.0005);
  const at = await film(page);
  expect(at.frame.plaza, 'still sinking onto the plaza').toBe(false);
  expect(at.frame.hub).toBe(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
  // hidden to every way in (e2e/chrome.ts): unseen, not focusable, not clickable, not in the accessibility tree
  await expectChromeHidden(page, page.locator('[data-hub-bar] a').first(), 'the bar');
  await expectChromeHidden(page, page.locator('[data-whatsapp-pill]'), 'the pill');
  // the cursor swept over the plaza's stalls (the sinking view): none wakes
  for (const [x, y] of [[300, 300], [520, 360], [720, 450], [920, 360], [1140, 300], [720, 250]]) await page.mouse.move(x, y, { steps: 4 });
  await page.waitForTimeout(300);
  expect((await film(page)).hub.hover).toBe(-1);
  expect(await page.evaluate(() => window.__film!.hub.glow)).toBe(0);
  // the wheel still drives the sink
  const before = (await film(page)).target;
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await film(page)).target).toBeGreaterThan(before + 0.01);
});

test('a stop at ~90 % is carried to the end by the film, which then shows the plaza\'s chrome; a scroll up hides it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  const bar = page.locator('[data-hub-bar] a').first();
  const pill = page.locator('[data-whatsapp-pill]');
  // into the final stretch by the visitor's own wheel, then a stop at ~90 %
  await scrollInstant(page, pAtJourney(0.86));
  await expect.poll(async () => Math.abs((await film(page)).p - pAtJourney(0.86)), READY).toBeLessThan(0.0005);
  // mid-descent, before any settle: hidden to every way in. Checked here, on the page's own scroll (which never
  // starts a settle), not after the wheel: the settle begins 220 ms after the visitor's stop, and under parallel load
  // the check's own steps could outlast it and find the bar already being shown.
  await expectChromeHidden(page, bar, 'the bar');
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 150);
  await expect.poll(async () => (await film(page)).target, READY).toBeGreaterThan(pAtJourney(0.88));
  // the film settles to the end of the scroll by itself, in well under a second after the pause
  await expect.poll(async () => (await film(page)).target, { timeout: 3000 }).toBeGreaterThan(0.999);
  await expect.poll(async () => (await film(page)).frame.plaza, READY).toBe(true);
  await expectChromeShown(page, bar, 'the bar');
  await expectChromeShown(page, pill, 'the pill');
  await expect(page.locator('html')).toHaveAttribute('data-hub', '');
  // the camera at rest on the hand-off view
  const end = await film(page);
  const pose = hubPose(end.layout, { x: 0, z: 0 });
  for (let i = 0; i < 3; i++) expect(end.frame.camera.position[i]).toBeCloseTo(pose.position[i], 3);
  // scrolling back up off the rest hides the chrome again (the page's own scroll: at rest the wheel pans the plaza)
  await scrollInstant(page, pAtJourney(0.93));
  await expect.poll(async () => (await film(page)).frame.plaza, READY).toBe(false);
  await expect.poll(() => bar.evaluate((el) => el.closest('[data-hub-bar]')!.hasAttribute('data-shown'))).toBe(false);
  await page.waitForTimeout(250);
  await expectChromeHidden(page, bar, 'the bar');
  await expectChromeHidden(page, pill, 'the pill');
});

test('new input during the settle stops it at once: the visitor leads', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  await scrollInstant(page, pAtJourney(0.86));
  await expect.poll(async () => Math.abs((await film(page)).p - pAtJourney(0.86)), READY).toBeLessThan(0.0005);
  await page.mouse.move(720, 450);
  // (fix round 2) the visitor's wheel up fired from the page on the very frame the settle is caught under way (past
  // 0.9): the wheel event the settle listens to and the scroll it makes, together. From here, the settle moved on
  // before a wheel sent from the test arrived, under load
  await page.evaluate((at) => {
    const w = window as Window & { __caught?: number };
    w.__caught = -1;
    const tick = () => {
      const t = window.__film!.target;
      if (t > at) {
        w.__caught = t;
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true }));
        window.scrollBy({ top: -200, behavior: 'instant' });
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, pAtJourney(0.9));
  await page.mouse.wheel(0, 120);
  // the settle starts after the pause: caught under way, then scrolled up
  await expect.poll(() => page.evaluate(() => (window as Window & { __caught?: number }).__caught!), READY).toBeGreaterThan(0);
  const caught = await page.evaluate(() => (window as Window & { __caught?: number }).__caught!);
  expect(caught).toBeLessThan(0.999);
  // (on the scene's frames, not the wall clock: a good second of them)
  const frames = await page.evaluate(() => window.__film!.frames);
  await expect.poll(() => page.evaluate(() => window.__film!.frames), READY).toBeGreaterThan(frames + 60);
  const after = (await film(page)).target;
  // it never went on to the end: the visitor's scroll up stands, and no settle fights it
  expect(after).toBeLessThan(caught);
  expect((await film(page)).frame.plaza).toBe(false);
  await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
});

// Review 8, 3b: an input that does not scroll (Esc, Tab, a click) during the settle cancels it for good: it never
// resumes on its own (it did, 220 ms later), until the visitor scrolls again.
test('a key that does not scroll, pressed during the settle, cancels it for good', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  await scrollInstant(page, pAtJourney(0.86));
  await expect.poll(async () => Math.abs((await film(page)).p - pAtJourney(0.86)), READY).toBeLessThan(0.0005);
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await film(page)).target, { timeout: 3000, intervals: [16] }).toBeGreaterThan(pAtJourney(0.9));
  await page.keyboard.press('Escape');
  const caught = (await film(page)).target;
  expect(caught).toBeLessThan(0.999);
  await page.waitForTimeout(1200);
  // where the key stopped it (a frame's step at most), never carried on to the end
  const after = (await film(page)).target;
  expect(after).toBeLessThan(caught + 0.01);
  expect(after).toBeLessThan(0.999);
  expect((await film(page)).frame.plaza).toBe(false);
});

// Review 8, 3a: a resize or a rotation restores the scroll by itself; that scroll is the page's, never a stop of the
// visitor's, so it never starts a settle, even in the final stretch after an earlier stop of theirs going up.
test('a rotation inside the final stretch never starts a settle', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitReady(page);
  await scrollInstant(page, pAtJourney(0.93));
  await expect.poll(async () => Math.abs((await film(page)).p - pAtJourney(0.93)), READY).toBeLessThan(0.0005);
  // the visitor's own stop going up, inside the stretch: no settle (it never goes against a scroll up)
  await page.mouse.move(720, 450);
  await page.mouse.wheel(0, -60);
  await page.waitForTimeout(700);
  const stop = (await film(page)).target;
  expect(stop).toBeLessThan(pAtJourney(0.93));
  // turned: the page restores the journey's progress at the new size (a scroll of its own, down the page here)
  await page.setViewportSize({ width: 900, height: 1440 });
  await expect.poll(async () => Math.abs((await film(page)).target - stop), READY).toBeLessThan(0.002);
  await page.waitForTimeout(1200);
  const after = (await film(page)).target;
  expect(Math.abs(after - stop), 'still where the visitor left it').toBeLessThan(0.002);
  expect((await film(page)).frame.plaza).toBe(false);
});

test('pacing: the journey runs its length (4.26 viewport heights since Task 6a), the plaza last', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const run = await page.evaluate(() => {
    const r = document.querySelector('[data-film]')!.getBoundingClientRect();
    return r.height - window.innerHeight;
  });
  const journey = BEATS.filter((x) => x.to > x.from).reduce((sum, b) => sum + (b.to - b.from), 0) * run;
  // Task 6a's length: the 5d journey (6.45 vh) with its descent cut from ~3.2 to ~1 vh (review 5e, M4: the constant
  // itself is pinned, not only the page's use of it)
  expect(JOURNEY_VH).toBe(4.26);
  expect(journey / 844).toBeCloseTo(JOURNEY_VH + 0.08, 1);
  expect(BEATS.filter((b) => b.to > b.from).at(-1)!.id).toBe('hub');
  expect(await maxScroll(page)).toBeGreaterThan(0);
});

// Review fix 1: keyboard focus in the contact form (shown when focused) takes the page off the plaza.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`tabbing into the contact form: nothing of the plaza covers the focused field (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await atPlaza(page);
    await page.locator('[data-hub-list]').getByRole('link', { name: COPY.es.work }).focus();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.closest('#hablemos') !== null)) break;
    }
    const field = page.locator('#hablemos :focus');
    await expect(field).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
    await expect(page.locator('[data-hub-overlay]')).not.toHaveAttribute('data-shown', /.*/);
    // The bar steps aside: unseen and out of the pointer's way, still in the tab order (re-review 6a-2, m-1).
    await expect(page.locator('[data-hub-bar]')).toHaveAttribute('data-aside', '');
    await expect(page.locator('[data-hub-bar]')).toHaveCSS('opacity', '0.002');
    await expect(page.locator('[data-hub-bar]')).toHaveCSS('pointer-events', 'none');
    // The floating pill steps aside too (the contact block has its own WhatsApp link).
    await expect(page.locator('[data-dock]')).toHaveCSS('opacity', '0.002');
    expect(await page.locator('[data-dock]').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    const box = (await field.boundingBox())!;
    expect(box.width * box.height).toBeGreaterThan(100);
    // Nothing of the plaza's chrome drawn over it.
    const covering = await page.evaluate((b) => {
      const hits: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-hub-overlay] *, [data-hub-bar], [data-dock], [data-whatsapp-pill]')) {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        let shown = s.visibility !== 'hidden' && s.display !== 'none' && r.width * r.height > 0;
        for (let p: HTMLElement | null = el; p && shown; p = p.parentElement) if (getComputedStyle(p).visibility === 'hidden' || Number(getComputedStyle(p).opacity) < 0.01) shown = false; // (unseen: chrome.ts CHROME_UNSEEN)
        if (shown && r.x < b.x + b.width && r.x + r.width > b.x && r.y < b.y + b.height && r.y + r.height > b.y) hits.push(el.className.toString());
      }
      return hits;
    }, box);
    expect(covering).toEqual([]);
    // Back to the plaza's list: it comes back.
    await page.locator('[data-hub-list]').getByRole('link', { name: COPY.es.work }).focus();
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
  });
}

// Review fix 2: a trackpad swipe at the plaza's edge never becomes the browser's back or forward.
test('a sideways wheel at the edge of the pan is still the plaza\'s: cancelled, and no horizontal overscroll', async ({ page }) => {
  await atPlaza(page);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorX)).toBe('none');
  const bounds = hubPanBounds(HUB, { w: 1280, h: 720 });
  const prevented = await page.evaluate((x) => {
    window.__film!.hub.target.x = x;
    const towardOut = new WheelEvent('wheel', { deltaX: -400, deltaY: 2, cancelable: true, bubbles: true });
    document.body.dispatchEvent(towardOut);
    const outward = new WheelEvent('wheel', { deltaX: 400, deltaY: 0, cancelable: true, bubbles: true });
    window.__film!.hub.target.x = -x;
    document.body.dispatchEvent(outward);
    return [towardOut.defaultPrevented, outward.defaultPrevented, window.__film!.hub.target.x];
  }, bounds.x[0]);
  expect(prevented[0]).toBe(true);
  expect(prevented[1]).toBe(true);
  // Still at the edge: the gesture was swallowed, not turned into a pan past it.
  expect(prevented[2]).toBeCloseTo(-bounds.x[0], 6);
});

// Review fix 5: a deep link always lands on the arrival frame; a resize keeps the pan inside the new bounds.
test('a hash jump resets the pan to the arrival frame; a resize re-clamps it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const phone = hubPanBounds(HUB, { w: 390, h: 844 });
  // The phone pans further toward the product wing than a desktop does (its camera aims left of the axis).
  expect(phone.x[1]).toBeGreaterThan(hubPanBounds(HUB, { w: 1440, h: 900 }).x[1]);
  await page.evaluate((x) => {
    window.__film!.hub.target.x = x;
    window.__film!.hub.target.z = -2;
  }, phone.x[1]);
  await page.setViewportSize({ width: 1440, height: 900 });
  const desk = hubPanBounds(HUB, { w: 1440, h: 900 });
  await expect.poll(async () => (await film(page)).hub.target.x).toBeCloseTo(desk.x[1], 6);
  await page.evaluate(() => (location.hash = '#subida'));
  await page.evaluate(() => (location.hash = '#plaza'));
  await expect.poll(async () => (await film(page)).hub.target).toEqual({ x: 0, z: 0 });
  expect((await film(page)).hub.pan).toEqual({ x: 0, z: 0 });
});

// Review fix 8: a wordless hint that the plaza pans: once per visit, a peek toward the nearest wing and back.
test('on arrival the camera peeks toward a wing and back, once per visit; a pan cancels it', async ({ page }) => {
  // (Task 6d, item 21: on the scene's fixed-step clock, its peak recorded by the scene's own frames: a sampler in the
  // page, or wall time under load, could miss it)
  await page.addInitScript(() => (window.__filmStep = 1 / 60));
  await page.goto('/#plaza');
  await waitReady(page);
  // (not behind the loader: on a deep link the plaza is there before ready, and the peek waited for nothing)
  expect(await page.evaluate(() => window.__film!.hub.peekMax)).toBeLessThan(0.05);
  await expect.poll(async () => (await film(page)).hub.peekMax, READY).toBeGreaterThan(0.5);
  await expect.poll(async () => (await film(page)).hub.peek, READY).toBe(0);
  expect((await film(page)).hub.hinted).toBe(true);
  // Away into the film and back: it does not play again.
  await scrollTo(page, 0.5);
  await scrollTo(page, 1);
  await page.waitForTimeout(2500);
  expect((await film(page)).hub.peek).toBe(0);
});

// Review fix 3: the plaza's bar carries every channel the hidden footer had as links.
test('the bar links LinkedIn and GitHub (labelled in the visitor\'s language) and fits a 375 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const [prefix, copy] of [['', COPY.es], ['/ca', COPY.ca], ['/en', COPY.en]] as const) {
    await page.goto(`${prefix}/#plaza`);
    await waitReady(page);
    const bar = page.locator('[data-hub-bar]');
    await expect(bar).toBeVisible(READY);
    await expect(bar.locator(`a[href="${contact.linkedin}"]`)).toHaveAttribute('aria-label', copy.linkedin);
    await expect(bar.locator(`a[href="${contact.github}"]`)).toHaveAttribute('aria-label', copy.github);
    // (its content, the band: the brush's head runs past the right edge as it lifts off, clipped: Task 9)
    expect(await bar.locator('.hub-bar__ink').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

// Review fix 9: the plaza's list works with no JavaScript (links), and acts as buttons while the film plays.
test.describe('the calm page', () => {
  test.use({ reducedMotion: 'reduce' });
  test('the list of stalls is links: each stall\'s case page; no dead buttons', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
  const slots = page.locator('[data-hub-list] [data-hub-slot]');
  await expect(slots).toHaveCount(projects.length);
  for (const a of await slots.all()) await expect(a).not.toHaveAttribute('role', /.*/);
  await expect(page.locator('[data-hub-list] a', { hasText: `Entrar en ${projects[0].name}` })).toHaveAttribute('href', `/work/${projects[0].slug}/`);
  });
});

test('while the film plays the stalls with a story act as buttons (Enter and Space) calling the hooks', async ({ page }) => {
  const slots = page.locator('[data-hub-list] [data-hub-slot]');
  await page.goto('/#subida');
  await waitReady(page);
  for (const a of await slots.all()) {
    const slot = pickable(HUB)[Number(await a.getAttribute('data-hub-slot'))];
    const acts = projects.find((p) => p.slug === slot.slug)?.film != null;
    if (acts) await expect(a).toHaveAttribute('role', 'button');
    else await expect(a).not.toHaveAttribute('role', /.*/);
  }
  const tigre = page.getByRole('button', { name: 'Entrar en Le Tigre Cakes' });
  await tigre.focus();
  await page.keyboard.press(' ');
  await expect.poll(async () => (await film(page)).shop).toBe('le-tigre-cakes');
  expect(new URL(page.url()).hostname).toBe('localhost');
});

// Review fix (WCAG 4.1.2): a product has no story yet; its stall stays a link to its case page, announced as one.
test('a product\'s stall stays a link while the film plays: no button role, Space does not follow it, Enter does', async ({ page }) => {
  await atPlaza(page);
  const product = page.locator('[data-hub-list] a', { hasText: 'Entrar en QuestDay' });
  await expect(product).not.toHaveAttribute('role', /.*/);
  await expect(page.getByRole('link', { name: 'Entrar en QuestDay' })).toHaveCount(1);
  await product.focus();
  await page.keyboard.press(' ');
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/');
  expect((await film(page)).shop).toBeNull();
  await product.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/work/questday/');
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`no axe violations on the plaza (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await atPlaza(page);
    await page.evaluate(() => document.fonts.ready);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
  });
}

// Spec §8g, the plaza will be daytime: the pill must read on a light backdrop too.
test('the WhatsApp pill reads on a light backdrop: a dark ring round it, its icon on its own green', async ({ page }) => {
  await atPlaza(page);
  const r = await page.locator('[data-whatsapp-pill]').evaluate((el) => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (a: number[], b: number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const s = getComputedStyle(el);
    const ring = rgb(s.boxShadow.match(/rgba?\([^)]*\)/)![0]);
    return { ring: contrast(ring, [255, 255, 255]), icon: contrast(rgb(s.color), rgb(s.backgroundColor)) };
  });
  expect(r.ring).toBeGreaterThanOrEqual(3);
  expect(r.icon).toBeGreaterThanOrEqual(3);
});

// Review round 2, fix 1: a pan during the peek never snaps it away: it eases out under the finger.
test('a pan during the arrival peek eases it out (no frame jumps), the pan on top', async ({ page }) => {
  // Well into the peek, grab the plaza: the drag is fired from the page itself, on the very frame the peek is large.
  // (Task 6d, the full run: armed from the page's start, not after ready: under load the test's own round trips
  // could reach the page after the whole peek had played, and it then waited for one that never came.)
  await page.addInitScript(() => {
    const w = window as unknown as { __peeks: { peek: number; panned: boolean; t: number }[]; __grabbed?: boolean; __film?: { hub: { peek: number; panned: boolean } } };
    w.__peeks = [];
    const fire = (type: string, x: number, y: number) => {
      const target = document.elementFromPoint(x, y) ?? document.body;
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 7, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
    };
    const tick = (t: number) => {
      if (w.__film) {
        w.__peeks.push({ peek: w.__film.hub.peek, panned: w.__film.hub.panned, t });
        const live = document.documentElement.dataset.stage === 'ready' && document.documentElement.dataset.hub !== undefined;
        if (!w.__grabbed && live && Math.abs(w.__film.hub.peek) > 0.6) {
          w.__grabbed = true;
          fire('pointerdown', 640, 420);
          fire('pointermove', 670, 425);
          fire('pointermove', 700, 430);
          fire('pointerup', 700, 430);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto('/#plaza');
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __grabbed?: boolean }).__grabbed === true), READY).toBe(true);
  await expect.poll(async () => (await film(page)).hub.peek, READY).toBe(0);
  const samples = await page.evaluate(() => (window as unknown as { __peeks: { peek: number; panned: boolean; t: number }[] }).__peeks);
  const from = samples.findIndex((s) => s.panned);
  test.info().annotations.push({ type: 'peek samples', description: `${samples.length} samples, panned from ${from}: ${JSON.stringify(samples.slice(Math.max(from - 3, 0), from + 6))}` });
  expect(from).toBeGreaterThan(0);
  // From the frame the pan arrived on (that frame still drew the peek's own curve), on.
  const after = samples.slice(from).map((s) => ({ ...s, peek: Math.abs(s.peek) }));
  const start = after[0].peek;
  expect(start).toBeGreaterThan(0.3);
  // It only ever comes down, and never faster than a ~300 ms ease (whatever the frame rate: a snap would drop
  // it all in one frame), so it takes more than ~150 ms. A sample is read before the scene's frame runs: it holds
  // the value of the frame before, eased over that frame's own interval (the one ending at the previous sample).
  for (let i = 1; i < after.length; i++) {
    expect(after[i].peek, `frame ${i}`).toBeLessThanOrEqual(after[i - 1].peek + 1e-9);
    const dt = Math.min(after[i - 1].t - samples[from + i - 2].t, 100) / 1000;
    if (after[i - 1].peek > 0.02) expect(after[i].peek, `frame ${i}`).toBeGreaterThanOrEqual(after[i - 1].peek * Math.exp(-14 * dt) - 1e-3);
  }
  const zeroAt = after.find((s) => s.peek === 0)!;
  expect(zeroAt.t - after[0].t).toBeGreaterThan(150);
  expect((await film(page)).hub.hinted).toBe(true);
});

// Review round 2, fix 3: a modified click on a stall's link keeps the browser's own (a new tab).
test('ctrl, cmd, shift or alt on a stall\'s link keep the browser default; a plain click calls the hook', async ({ page }) => {
  await page.goto('/#subida');
  await waitReady(page);
  const results = await page.evaluate(() => {
    const link = document.querySelector<HTMLElement>('[data-hub-list] [data-hub-slot]')!;
    const fire = (init: MouseEventInit) => {
      const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
      link.dispatchEvent(e);
      return { prevented: e.defaultPrevented, entered: window.__film!.shop.slug };
    };
    const out = [fire({ ctrlKey: true }), fire({ metaKey: true }), fire({ shiftKey: true }), fire({ altKey: true }), fire({ button: 1 })];
    return [...out, fire({})];
  });
  for (const r of results.slice(0, 5)) expect(r).toEqual({ prevented: false, entered: null });
  expect(results[5]).toEqual({ prevented: true, entered: projects[0].slug });
});

/* ------------------------------------------------------------ the cursor in ink (Task 4e, spec §8h) */

const lit = (page: Page) => page.evaluate(() => ({ lit: window.__film!.hub.lit, glow: window.__film!.hub.glow }));

test('a hover lights the stall under the cursor: its lantern glows (and its noren sways)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  expect((await lit(page)).lit).toBe(-1);
  const c = await centreOf(page, TIGRE);
  await page.mouse.move(c.x, c.y);
  await expect.poll(async () => (await lit(page)).lit, READY).toBe(TIGRE);
  await expect.poll(async () => (await lit(page)).glow, READY).toBeGreaterThan(0.9);
  // away from every stall, it fades out
  await page.mouse.move(5, 450);
  await expect.poll(async () => (await lit(page)).lit, READY).toBe(-1);
});

test('a finger does the same: the stall under a resting finger lights, and lifting it lets it go', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const c = await centreOf(page, TIGRE);
  const fire = (type: string) =>
    page.evaluate(
      ({ type, x, y }) => {
        const target = document.elementFromPoint(x, y) ?? document.body;
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 9, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: y }));
      },
      { type, x: c.x, y: c.y },
    );
  await fire('pointerdown');
  await expect.poll(async () => (await lit(page)).lit, READY).toBe(TIGRE);
  await expect.poll(async () => (await lit(page)).glow, READY).toBeGreaterThan(0.9);
  await fire('pointercancel');
  await expect.poll(async () => (await lit(page)).lit, READY).toBe(-1);
});

test('the cursor in ink reveals nothing: a hover adds no content, every stall is in the keyboard list without one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const names = await page.locator('[data-hub-slot]').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
  expect(names.filter(Boolean)).toHaveLength(projects.length);
  const before = await page.locator('body').ariaSnapshot();
  // Over a stall (it lights) and over a word: the accessible page is the same.
  const c = await centreOf(page, TIGRE);
  await page.mouse.move(c.x, c.y);
  await expect.poll(async () => (await lit(page)).glow, READY).toBeGreaterThan(0.9);
  expect(await page.locator('body').ariaSnapshot()).toBe(before);
  const word = page.locator('h1, h2, h3, strong, .film-name, .hub-name').filter({ visible: true }).first();
  const b = (await word.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  expect(await page.locator('body').ariaSnapshot()).toBe(before);
});

/* ------------------------------------------------------------ the stall wakes (Task 5e) */

const wake = (page: Page) =>
  page.evaluate(() => {
    const h = window.__film!.hub;
    return { lit: h.lit, glow: h.glow, draw: h.draw, focus: h.focus, pond: h.pond, ring: document.querySelector('[data-hub-hover]')?.getAttribute('points') ?? '' };
  });

// Owner (Task 5e): "que al poner el cursor en un proyecto se note". The stall itself wakes (lanterns, lift, swing,
// a brush mark drawn in) and its name shows as a paper tag; a pointer's hover draws no outline box.
test('a hover wakes the stall: lit, its brush mark drawn in, its tag shown, and no outline box', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const c = await centreOf(page, TIGRE);
  await page.mouse.move(c.x, c.y);
  await expect.poll(async () => (await wake(page)).draw, READY).toBe(1);
  const w = await wake(page);
  expect([w.lit, w.glow]).toEqual([TIGRE, 1]);
  expect(w.ring).toBe('');
  await expect(page.locator('[data-hub-name]')).toHaveText('Le Tigre Cakes');
  // the tag never leaves the view
  const b = (await page.locator('[data-hub-name]').boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(1440);
});

// Task 6c, motion audit 10: the tag eases in (opacity and a small scale from the stall) and out quicker, keeping its
// name while it fades; moving from one stall to the next it changes with the light, never ahead of it.
test('the stall\'s tag eases in and out, and changes stalls with the light', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const tag = page.locator('[data-hub-name]');
  const c = await centreOf(page, TIGRE);
  await page.mouse.move(c.x, c.y);
  await expect(tag).toHaveText('Le Tigre Cakes');
  const style = () => tag.evaluate((el) => ({ opacity: getComputedStyle(el).opacity, scale: getComputedStyle(el).scale, transition: getComputedStyle(el).transitionDuration }));
  await expect.poll(style).toMatchObject({ opacity: '1', scale: '1' });
  expect((await style()).transition).toContain('0.16s');
  // to the next stall: the tag keeps Le Tigre's name while Le Tigre is still the lit one
  const d = await centreOf(page, TOBOGANES);
  const seen = await page.evaluate(
    ([x, y]) =>
      new Promise<{ name: string; lit: number }[]>((done) => {
        const out: { name: string; lit: number }[] = [];
        (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, pointerType: 'mouse', isPrimary: true }));
        const tick = () => {
          out.push({ name: document.querySelector('[data-hub-name]')!.textContent ?? '', lit: window.__film!.hub.lit });
          if (out.length < 30) requestAnimationFrame(tick);
          else done(out);
        };
        requestAnimationFrame(tick);
      }),
    [d.x, d.y],
  );
  await page.mouse.move(d.x, d.y);
  await expect(tag).toHaveText('Los Tres Toboganes');
  for (const f of seen) if (f.lit === TIGRE) expect(f.name).toBe('Le Tigre Cakes');
  // leaving: hidden after its 100 ms fade, its name kept while it fades
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await style()).opacity).toBe('0');
  await expect(tag).toHaveText('Los Tres Toboganes');
  await expect(tag).toHaveCSS('opacity', '0');
});

test('the keyboard\'s focus on a stall\'s key wakes that stall and rings it, visibly', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const key = page.locator(`[data-hub-list] [data-hub-slot="${TOBOGANES}"]`);
  await key.focus();
  await expect.poll(async () => (await wake(page)).lit, READY).toBe(TOBOGANES);
  const w = await wake(page);
  expect(w.focus).toBe(TOBOGANES);
  expect(w.ring.split(' ')).toHaveLength(4);
  await expect(page.locator('[data-hub-name]')).toHaveText('Los Tres Toboganes');
  // the ring: a dark stroke under a light one, each at least 2 px (WCAG 2.2 focus appearance)
  const widths = await page.locator('[data-hub-hover]').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).strokeWidth)));
  // (review 5e, M3: every stroke, the thinnest included)
  expect(widths.length).toBeGreaterThan(0);
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(2);
  await key.blur();
  await expect.poll(async () => (await wake(page)).focus, READY).toBe(-1);
  await expect.poll(async () => (await wake(page)).lit, READY).toBe(-1);
});

test('a tap on a phone wakes the stall at once, and keeps it woken while the camera flies to it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const c = await centreOf(page, TIGRE);
  // a real tap: the finger down, up 70 ms later (review 5e, M2: lifting it cut the wake short, peaking at 0.33-0.53).
  // (Task 6d fix round 1: on the scene's fixed-step clock and counted in scene frames: on the page's wall clock, under
  // load, a few long frames left the wake short of its bounds) The wake within 6 frames (100 ms at 60 Hz) of the
  // finger landing; full within 27 (450 ms).
  await page.evaluate(() => (window.__filmStep = 1 / 60));
  const r = await page.evaluate(({ x, y, slot }) => {
    const target = document.elementFromPoint(x, y) ?? document.body;
    const ev = (type: string) =>
      new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 5, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: y });
    const f0 = window.__film!.frames;
    target.dispatchEvent(ev('pointerdown'));
    window.setTimeout(() => target.dispatchEvent(ev('pointerup')), 70);
    return new Promise<{ woke: number; peak: number; flew: boolean }>((done) => {
      let woke = Infinity;
      let peak = 0;
      let seen = f0;
      const tick = () => {
        const f = window.__film!;
        if (f.frames !== seen) {
          seen = f.frames;
          const n = f.frames - f0;
          if (f.hub.lit === slot) {
            peak = Math.max(peak, f.hub.glow);
            if (f.hub.glow > 0.5 && woke === Infinity) woke = n;
          }
          if (n >= 27) return done({ woke, peak, flew: f.shop.slug === 'le-tigre-cakes' });
        }
        requestAnimationFrame(tick);
      };
      tick();
    });
  }, { ...c, slot: TIGRE });
  test.info().annotations.push({ type: 'tap wake', description: `woke at scene frame ${r.woke}, peak ${r.peak.toFixed(2)}` });
  expect(r.flew).toBe(true);
  expect(r.woke).toBeLessThanOrEqual(6);
  // the whole wake, not a flicker: it goes on rising to full after the finger lifts
  expect(r.peak).toBeGreaterThan(0.95);
});

test('the pond wakes too: hovered, it ripples and shows its tag', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const p = await page.evaluate(() => {
    const pts = window.__film!.pond.pts;
    let x = 0;
    let y = 0;
    for (let i = 0; i < pts.length; i += 2) {
      x += pts[i];
      y += pts[i + 1];
    }
    return { x: x / (pts.length / 2), y: y / (pts.length / 2) };
  });
  await page.mouse.move(p.x, p.y);
  await expect.poll(async () => (await wake(page)).pond, READY).toBe(true);
  await expect(page.locator('[data-hub-name]')).toHaveText('El estanque');
});

// Task 6d, item 7 (the owner's call): on a touch device, once a session, the plaza says how it works in a paper tag
// as it comes live; it is announced politely, takes no tap, leaves with the first gesture (or after a few seconds),
// and never shows again in the session; never on a pointer device.
test.describe('the plaza\'s touch hint', () => {
  test.describe('on a phone', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    test('shows once as the plaza comes live, takes no tap, leaves with the first gesture', async ({ page }) => {
      const hint = page.locator('[data-plaza-hint]');
      await page.goto('/#plaza');
      // the live region is in the accessibility tree before its words arrive (else they may never be announced)
      await expect(hint).toHaveText('');
      expect(await axIgnored(page, hint)).toBe(false);
      await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
      await expect(hint).toHaveAttribute('data-shown', '', READY);
      await expect(hint).toHaveText(COPY.es.hint);
      await expect(hint).toHaveAttribute('role', 'status');
      await expect(hint).toHaveAttribute('aria-live', 'polite');
      const b = (await hint.boundingBox())!;
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-plaza-hint]') === null, { x: b.x + b.width / 2, y: b.y + b.height / 2 })).toBe(true);
      await page.touchscreen.tap(195, 300);
      await expect(hint).not.toHaveAttribute('data-shown', /.*/);
      await expect(hint).toHaveText('');
      // never again this session
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
      await page.waitForTimeout(1500);
      await expect(hint).not.toHaveAttribute('data-shown', /.*/);
    });
  });
  test('never on a pointer device', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await atPlaza(page);
    await page.waitForTimeout(800);
    await expect(page.locator('[data-plaza-hint]')).not.toHaveAttribute('data-shown', /.*/);
  });
});

// Task 6d, items 9 and 10: the plaza's bar in groups, every target 44 px at least, nothing cut off, at 375 and 1440;
// the footer's languages sized to their three items, each 44 px.
for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }]) {
  test(`the plaza's bar: every target at least 44 px, all of it in view (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await atPlaza(page);
    const bar = page.locator('[data-hub-bar]');
    const sizes = await bar.locator('a').evaluateAll((els) =>
      els.filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right, label: e.getAttribute('aria-label') ?? e.textContent }; }),
    );
    expect(sizes.length).toBeGreaterThanOrEqual(6);
    for (const s of sizes) {
      expect(s.w, `${s.label}`).toBeGreaterThanOrEqual(44);
      expect(s.h, `${s.label}`).toBeGreaterThanOrEqual(44);
      expect(s.right, `${s.label}`).toBeLessThanOrEqual(viewport.width);
    }
    // (its content, the band: the brush's head runs past the right edge as it lifts off, clipped: Task 9)
    expect(await bar.locator('.hub-bar__ink').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // its height is the one the page stands the pill and the hint on (--hub-bar-h, Task 6d fix round 1, M2)
    const m = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.height = 'var(--hub-bar-h)';
      document.body.append(probe);
      const v = probe.getBoundingClientRect().height;
      probe.remove();
      return { bar: document.querySelector('[data-hub-bar]')!.getBoundingClientRect().height, v, pill: document.querySelector('[data-whatsapp-pill]')!.getBoundingClientRect().bottom, top: document.querySelector('[data-hub-bar]')!.getBoundingClientRect().top };
    });
    expect(m.bar).toBe(m.v);
    expect(m.pill).toBeLessThanOrEqual(m.top);
  });
}

// Task 9, point 4: the bar is laid by a brush stroke as the arrival completes, and the WhatsApp pill fades in only
// once the stroke is down. Sampled on every drawn frame of a real arrival at a desktop and a phone width: the pill's
// opacity (its own and its ancestors') never decreases, and it shows nothing until well after the stroke has started.
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`the pill fades in after the bar's stroke and never flickers on the way (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await waitReady(page);
    const to = (p: number) =>
      page.evaluate((t) => {
        window.__film!.hub.hinted = true;
        const el = document.querySelector('[data-film]')!;
        const r = el.getBoundingClientRect();
        window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
      }, p);
    await to(0.93);
    await expect.poll(() => page.evaluate(() => window.__film!.p), READY).toBeGreaterThan(0.92);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const w = window as unknown as { __pill: [number, number, number][] };
      w.__pill = [];
      const dock = document.querySelector('[data-dock]')!;
      const bar = document.querySelector('[data-hub-bar]')!;
      const t0 = performance.now();
      let last = -1;
      const opacity = (e: Element) => {
        let o = 1;
        for (let n: Element | null = e; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
        return o;
      };
      const tick = () => {
        const f = window.__film!.frames;
        if (f !== last) {
          last = f;
          w.__pill.push([performance.now() - t0, opacity(dock), bar.hasAttribute('data-shown') ? 1 : 0]);
        }
        if (performance.now() - t0 < 3500) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await to(1);
    await expect(page.locator('[data-hub-bar]')).toHaveAttribute('data-shown', '', READY);
    await page.waitForTimeout(3600);
    const s = await page.evaluate(() => (window as unknown as { __pill: [number, number, number][] }).__pill);
    let peak = 0;
    for (const [t, o] of s) {
      expect(o, `at ${t.toFixed(0)} ms: ${o} after ${peak}`).toBeGreaterThanOrEqual(peak - 0.005);
      peak = Math.max(peak, o);
    }
    expect(peak).toBeGreaterThan(0.99);
    // nothing of the pill until the stroke is well on its way (it waits --chrome-after-bar, 500 ms)
    const shown = s.find((x) => x[2] === 1)![0];
    const visible = s.find((x) => x[1] > 0.05)![0];
    expect(visible - shown).toBeGreaterThan(350);
  });
}
