import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { JOURNEY_END } from '@/content/story';
import { initialFiles } from '@/features/film/plazaFiles';
import { keyframes, readyFrames, type JourneyManifest } from '@/features/film/sequence';
import { READY_CAP_MS } from '@/features/film/JourneyPlayer';
import { OPEN_MS } from '@/features/film/ToriiLoader';
import { expect, test } from './fixtures';

// Task 4c (spec §8g, §8h): the journey opens the site. A canvas scrubs the Cycles frame sequence by
// the scroll (frame = f(p), cross-faded, loaded progressively: the poster, the keyframes, the rest),
// a white torii draws itself over the poster's first torii while the opening loads, and at the
// sequence's last frame the real-time plaza takes over with the same camera: the swap is invisible.

test.describe.configure({ timeout: 150_000 });
const READY = { timeout: 60_000 };
const SIZES = [
  { width: 390, height: 844, format: 'phone' },
  { width: 1440, height: 900, format: 'desktop' },
] as const;
const manifestFile = join(process.cwd(), 'public/film/journey/manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as JourneyManifest & { placeholder?: { source: string } };

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const journey = async (page: Page) => {
  await page.waitForFunction(() => window.__film !== undefined);
  return page.evaluate(() => {
    const f = window.__film!;
    return { p: f.p, seq: f.frame.seq, plaza: f.frame.plaza, glShown: f.glShown, ...structuredClone({ ...f.journey, manifest: null }), loader: { ...f.loader } };
  });
};

/** Scrolls the film to progress p and waits for the damped p to arrive. */
async function scrollTo(page: Page, p: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await expect.poll(async () => Math.abs((await journey(page)).p - p), READY).toBeLessThan(0.0003);
}

/* ------------------------------------------------------------ the player */

test.describe('the sequence player', () => {
  for (const { width, height, format } of SIZES) {
    test(`plays frame = f(p), cross-faded, from the poster to the hand-off frame (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await waitReady(page);
      const count = manifest[format].count;
      expect((await journey(page)).format).toBe(format);
      for (const p of [0, 0.123, 0.5, 0.81, JOURNEY_END - 1e-4]) {
        await scrollTo(page, p);
        const f = (count - 1) * Math.min((await journey(page)).p / JOURNEY_END, 1);
        await expect
          .poll(async () => {
            const j = await journey(page);
            return j.drawn.shownA === j.drawn.a && (j.drawn.w === 0 || j.drawn.shownB === j.drawn.b);
          }, READY)
          .toBe(true);
        const { drawn } = await journey(page);
        expect(drawn.a, `p ${p}`).toBe(Math.floor(f + 1e-9));
        expect(drawn.w, `p ${p}`).toBeCloseTo(f - Math.floor(f + 1e-9), 2);
      }
      // The canvas covers the view at DPR ≤ 1.5, over the poster.
      const canvas = await page.locator('[data-journey-canvas]').evaluate((el: HTMLCanvasElement) => ({ w: el.width, css: el.getBoundingClientRect().width }));
      expect(canvas.w / canvas.css).toBeLessThanOrEqual(1.5 + 1e-6);
    });
  }

  test('a phone at DPR 3 still draws at most DPR 1.5', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('[data-journey-canvas]')).toHaveAttribute('data-drawn', '', READY);
    const canvas = await page.locator('[data-journey-canvas]').evaluate((el: HTMLCanvasElement) => ({ w: el.width, h: el.height }));
    expect(canvas.w).toBeLessThanOrEqual(Math.ceil(390 * 1.5));
    expect(canvas.h).toBeLessThanOrEqual(Math.ceil(844 * 1.5));
    await context.close();
  });

  test('loads the poster first, then every keyStride-th frame, then the rest', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect.poll(async () => (await journey(page)).asked.length, READY).toBe(manifest.phone.count);
    const { asked } = await journey(page);
    const keys = keyframes(manifest.phone.count, manifest.phone.keyStride);
    expect(asked[0]).toBe(0);
    expect(asked.slice(0, keys.length)).toEqual(keys);
    expect(new Set(asked).size).toBe(asked.length);
  });

  test('a missing frame falls back to the nearest loaded one', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const missing = 13;
    await page.route(`**/film/journey/phone/${String(missing).padStart(4, '0')}.avif`, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    await waitReady(page);
    // Just past the missing frame: it is the one on screen (fading a little into the next).
    await scrollTo(page, ((missing + 0.05) / (manifest.phone.count - 1)) * JOURNEY_END);
    await expect.poll(async () => (await journey(page)).drawn.a, READY).toBe(missing);
    await expect.poll(async () => Math.abs((await journey(page)).drawn.shownA - missing), READY).toBe(1);
  });

  test('a manifest that fails leaves the poster, and the film still opens', async ({ page }) => {
    await page.route('**/film/journey/manifest.json', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    await expect.poll(async () => (await journey(page)).failed, READY).toBe(true);
    await expect(page.locator('[data-journey-poster]')).toBeVisible();
    await expect(page.locator('[data-torii-loader]')).toBeHidden(READY);
  });
});

/* ------------------------------------------------------------ the torii loader */

test.describe('the torii loader', () => {
  for (const { width, height } of SIZES) {
    test(`its drawing registers with the poster's first torii within a few px (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      // Hold the opening's frames back a little, so the drawing is there to measure.
      await page.route('**/film/journey/*/0008.avif', async (route) => {
        await new Promise((done) => setTimeout(done, 1500));
        await route.continue();
      });
      await page.goto('/');
      const loader = page.locator('[data-torii-loader]');
      await expect(loader).toHaveAttribute('data-drawing', '');
      // Points along every stroke that lies on vermilion, on screen (CSS px).
      const points = await loader.evaluate((el) => {
        const svg = Array.from(el.querySelectorAll('svg')).find((s) => s.getBoundingClientRect().width > 0)!;
        const out: { x: number; y: number }[] = [];
        for (const path of Array.from(svg.querySelectorAll<SVGPathElement>('path[data-red]'))) {
          const m = path.getScreenCTM()!;
          const len = path.getTotalLength();
          for (let i = 1; i < 12; i++) {
            const p = path.getPointAtLength((len * i) / 12);
            out.push({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
          }
        }
        return out;
      });
      expect(points.length).toBeGreaterThan(30);
      // The poster alone (the loader and the canvases out of the way).
      await page.addStyleTag({ content: '[data-torii-loader],[data-journey-canvas],[data-film-canvas],header,.film-name{visibility:hidden!important}' });
      const shot = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const W = shot.info.width;
      const red = (x: number, y: number) => {
        const i = (Math.round(y) * W + Math.round(x)) * 3;
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        return r > 90 && r > 1.3 * g && r > 1.4 * b;
      };
      const R = 3;
      let hits = 0;
      for (const p of points) {
        let hit = false;
        for (let dy = -R; dy <= R && !hit; dy++) for (let dx = -R; dx <= R && !hit; dx++) hit = p.x + dx >= 0 && p.x + dx < width && p.y + dy >= 0 && p.y + dy < height && red(p.x + dx, p.y + dy);
        if (hit) hits++;
      }
      test.info().annotations.push({ type: `registration ${width}`, description: `${hits}/${points.length} samples on vermilion within ${R} px` });
      expect(hits / points.length).toBeGreaterThanOrEqual(0.85);
    });
  }

  test('it lasts only as long as the real load: open as soon as the opening\'s frames are in, never visible after', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // A slow keyframe: the real load (the poster and the first keyframes) ends well after the stroke.
    const slow = readyFrames(manifest.phone.count, manifest.phone.keyStride).at(-1)!;
    await page.route(`**/film/journey/phone/${String(slow).padStart(4, '0')}.avif`, async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    });
    await page.goto('/');
    const loader = page.locator('[data-torii-loader]');
    await expect(loader).toHaveAttribute('data-drawing', '');
    // Drawn, still waiting for the load: the loader stays (no fake end).
    await expect.poll(async () => (await journey(page)).loader.drawnAt, READY).toBeGreaterThan(0);
    expect((await journey(page)).readyAt).toBe(-1);
    await expect(loader).toBeVisible();
    await expect(loader).not.toHaveAttribute('data-open', /.*/);
    // The load ends: it opens at once and is gone after its short opening.
    await expect.poll(async () => (await journey(page)).readyAt, READY).toBeGreaterThan(0);
    await expect(loader).toHaveAttribute('data-done', '', { timeout: OPEN_MS + 2000 });
    await expect(loader).toBeHidden();
    const j = await journey(page);
    expect(j.loader.openedAt - j.readyAt).toBeLessThan(100);
  });

  test('a stalled manifest never keeps the dark ground up: the opening opens on the poster after the cap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // The manifest's request never answers.
    await page.route('**/film/journey/manifest.json', () => undefined);
    await page.goto('/');
    const loader = page.locator('[data-torii-loader]');
    await expect(loader).toHaveAttribute('data-drawing', '');
    await expect(loader).toHaveAttribute('data-done', '', { timeout: READY_CAP_MS + OPEN_MS + 3000 });
    await expect(loader).toBeHidden();
    const j = await journey(page);
    expect(j.readyAt).toBeGreaterThan(READY_CAP_MS - 500);
    await expect(page.locator('[data-journey-poster]')).toBeVisible();
  });

  test('a fast load finishes the stroke at once: no minimum beyond the drawing', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const loader = page.locator('[data-torii-loader]');
    await expect(loader).toHaveAttribute('data-done', '', READY);
    const j = await journey(page);
    // Opened within the stroke's quick finish (250 ms) after the load, or right as the drawing ended.
    expect(j.loader.openedAt).toBeLessThanOrEqual(Math.max(j.readyAt + 400, j.loader.drawnAt + 50));
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('there is no drawing at all', async ({ page }) => {
      await page.goto('/');
      const loader = page.locator('[data-torii-loader]');
      await expect(loader).toBeHidden();
      await page.waitForTimeout(500);
      await expect(loader).not.toHaveAttribute('data-drawing', /.*/);
      expect((await journey(page)).loader.skipped).toBe(true);
    });
  });
});

/* ------------------------------------------------------------ the hand-off */

/** Decoded RGB, downscaled by `k` (a box average): the picture, without per-pixel render noise. */
async function rgb(input: Buffer | string, w: number, h: number, k = 1) {
  const img = sharp(input).resize(w, h, { fit: 'cover' }).removeAlpha();
  const out = k > 1 ? img.resize(Math.round(w / k), Math.round(h / k), { kernel: 'cubic' }) : img;
  return (await out.raw().toBuffer({ resolveWithObject: true })).data;
}
const meanDiff = (a: Buffer, b: Buffer) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length / 255;
};
/** The mean difference of a against b moved by (ox, oy) px, over where they overlap (RGB, w × h). */
function diffAt(a: Buffer, b: Buffer, w: number, h: number, ox: number, oy: number): number {
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, -oy); y < Math.min(h, h - oy); y++) {
    for (let x = Math.max(0, -ox); x < Math.min(w, w - ox); x++) {
      const i = (y * w + x) * 3;
      const j = ((y + oy) * w + (x + ox)) * 3;
      for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] - b[j + c]);
      n += 3;
    }
  }
  return sum / n / 255;
}

/** Whether (x, y) is inside a screen quad (4 corners as x0, y0 … x3, y3). */
function inQuad(x: number, y: number, p: readonly number[]): boolean {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const [xi, yi, xj, yj] = [p[2 * i], p[2 * i + 1], p[2 * j], p[2 * j + 1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The mean difference over the pixels inside the stalls' fronts (RGB, w × h), and how many there were. */
function maskedDiff(a: Buffer, b: Buffer, w: number, h: number, quads: readonly number[][]): { diff: number; pixels: number } {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!quads.some((q) => inQuad(x + 0.5, y + 0.5, q))) continue;
      const i = (y * w + x) * 3;
      for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] - b[i + c]);
      n++;
    }
  }
  return { diff: n ? sum / (3 * n) / 255 : 1, pixels: n };
}

/** The plaza at rest on the hand-off camera (pan 0), the page's chrome out of the way (it sits over both pictures alike). */
async function atHandoff(page: Page) {
  await page.goto('/#plaza');
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => window.__film!.hub.hinted && window.__film!.hub.peek === 0 && window.__film!.glShown), READY).toBe(true);
  await page.addStyleTag({ content: '[data-hub-bar],[data-dock],[data-hub-overlay],header,.film-name,nextjs-portal{visibility:hidden!important}' });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

test.describe('the hand-off', () => {
  // The two native sizes, and two views of another aspect: the real-time camera covers the view as the frame does.
  for (const { width, height, format } of [...SIZES, { width: 375, height: 667, format: 'phone' }, { width: 1920, height: 1080, format: 'desktop' }] as const) {
    test(`the real-time plaza is the journey's last frame: pixel diff below the threshold (${width} × ${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await atHandoff(page);
      const quads = await page.evaluate(() => window.__film!.hub.quads.filter((q) => q.depth > 0).map((q) => q.pts));
      const shot = await page.screenshot();
      const last = join(process.cwd(), 'public/film/journey', format, `${String(manifest[format].count - 1).padStart(4, '0')}.avif`);
      const full = [await rgb(shot, width, height), await rgb(last, width, height)] as const;
      const fine = meanDiff(...full);
      // At 1/4 scale the render's detail (texel noise, AA) averages out: what is left is the picture and its framing.
      const K = 4;
      const [w4, h4] = [Math.round(width / K), Math.round(height / K)];
      const a = await rgb(shot, width, height, K);
      const b = await rgb(last, width, height, K);
      const coarse = diffAt(a, b, w4, h4, 0, 0);
      // The camera is the frame's: moving the frame 2 % of the view any way only makes it worse.
      const step = Math.max(1, Math.round(0.02 * w4));
      const moved = [diffAt(a, b, w4, h4, step, 0), diffAt(a, b, w4, h4, -step, 0), diffAt(a, b, w4, h4, 0, step), diffAt(a, b, w4, h4, 0, -step)];
      // The real-time layer itself: the plate covers most of the view at rest, so the stalls' fronts get their own diff.
      const stalls = maskedDiff(...full, width, height, quads);
      const note = `mean ${fine.toFixed(4)}, at 1/${K} ${coarse.toFixed(4)}; stalls ${stalls.diff.toFixed(4)} (${stalls.pixels} px); moved 2 %: ${moved.map((d) => d.toFixed(4)).join(' ')}`;
      test.info().annotations.push({ type: `hand-off diff ${width} × ${height}`, description: note });
      console.log(`hand-off ${width} × ${height}: ${note}`);
      expect(fine).toBeLessThan(0.05);
      expect(coarse).toBeLessThan(0.035);
      expect(stalls.pixels).toBeGreaterThan(0.01 * width * height);
      expect(stalls.diff).toBeLessThan(0.06);
      for (const d of moved) expect(coarse).toBeLessThan(d);
    });
  }

  // The manifest is the hand-off's truth: the camera the plaza draws with at the hand-off is its last frame's.
  for (const { width, height, format } of SIZES) {
    test(`the real-time camera at the hand-off is the manifest's (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await atHandoff(page);
      const at = await page.evaluate(() => ({ eye: [...window.__film!.eye], view: structuredClone(window.__film!.view), mismatch: window.__film!.journey.handoffMismatch }));
      const h = manifest.handoff[format];
      expect(at.mismatch).toBe(false);
      at.eye.forEach((v, i) => expect(v, `position ${i}`).toBeCloseTo(h.position[i], 3));
      const dot = at.view.quaternion.reduce((sum, v, i) => sum + v * h.quaternion[i], 0) / Math.hypot(...h.quaternion);
      expect(Math.abs(dot)).toBeGreaterThan(1 - 1e-6);
      // At the frames' own aspect, the fov is the manifest's.
      expect(at.view.fov).toBeCloseTo(h.fov, 2);
    });
  }

  test('the swap: the real-time canvas appears exactly at the sequence\'s end, and goes again on the way back', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitReady(page);
    const host = page.locator('[data-film-canvas]');
    await scrollTo(page, JOURNEY_END - 0.002);
    await expect(host).toHaveCSS('visibility', 'hidden');
    expect((await journey(page)).glShown).toBe(false);
    await scrollTo(page, 1);
    await expect(host).toHaveCSS('visibility', 'visible');
    expect((await journey(page)).seq).toBe(1);
    await scrollTo(page, 0.5);
    await expect(host).toHaveCSS('visibility', 'hidden');
  });
});

/* ------------------------------------------------------------ budgets */

test.describe('budgets', () => {
  // Chrome never counts an image that covers the whole viewport as the LCP (it is taken for a background), so a
  // full-screen poster cannot be the LCP element: the LCP is the HTML text (his name), at first paint, and the
  // poster is the first image fetched, at high priority, straight from the HTML.
  test('the LCP comes at first paint (the HTML text) and the poster is the first image, fetched at high priority', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'largest-contentful-paint is Chromium\'s');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const lcp = await page.evaluate(
      () =>
        new Promise<{ tag: string; name: boolean; at: number }>((done) => {
          new PerformanceObserver((list) => {
            const e = list.getEntries().at(-1) as PerformanceEntry & { element?: Element };
            done({ tag: e.element?.tagName ?? '', name: e.element?.hasAttribute('data-film-name') ?? false, at: e.startTime });
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        }),
    );
    expect(lcp.name).toBe(true);
    expect(lcp.at).toBeLessThan(2500);
    const poster = page.locator('[data-journey-poster]');
    await expect(poster).toHaveAttribute('fetchpriority', 'high');
    expect(await poster.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/\/film\/journey\/phone\/0000\.avif$/);
    const first = await page.evaluate(() => (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((e) => /\.(avif|webp|png|jpe?g)$/.test(new URL(e.name).pathname)).sort((a, b) => a.startTime - b.startTime)[0]?.name);
    expect(first).toMatch(/\/film\/journey\/phone\/0000\.avif$/);
  });

  test('the poster stays within 60 KB per format', () => {
    for (const format of ['phone', 'desktop'] as const) {
      expect(statSync(join(process.cwd(), 'public/film/journey', manifest[format].poster)).size, format).toBeLessThanOrEqual(60 * 1024);
    }
  });

  // Everything the phone fetches on its way to the hand-off except the journey's own frames and the page itself
  // (its HTML, JS, CSS and fonts: the 3D chunk has its own budget): the plaza's first load must be within 1.5 MB.
  // On the wire: GitHub Pages gzips .glb, .wasm, .json and .bin, as the local server does (the report has the evidence).
  test('a phone\'s whole path to the hand-off fetches within 1.5 MB of plaza, the Basis transcoder included', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'resource sizes are read through Chromium\'s resource timing');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 1);
    // The moment the real-time plaza first came on screen (stamped by the scene).
    await expect.poll(() => page.evaluate(() => window.__film!.glShownAt), READY).toBeGreaterThan(0);
    const sizes = await page.evaluate(() => {
      const at = window.__film!.glShownAt;
      const out: Record<string, number> = {};
      for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        const path = new URL(e.name).pathname;
        if (e.startTime > at || path.startsWith('/_next/') || path.startsWith('/film/journey/') || /\.(woff2?|ico|svg)$/.test(path)) continue;
        out[path] = Math.max(out[path] ?? 0, e.encodedBodySize);
      }
      return out;
    });
    for (const f of [...initialFiles('mobile').map((x) => `/film/plaza/${x}`), '/film/plaza/basis/basis_transcoder.wasm']) expect(Object.keys(sizes), f).toContain(f);
    // Nothing the hand-off does not need: no environment, no story's shot.
    expect(Object.keys(sizes).filter((p) => p.endsWith('/env.json') || p.includes('/film/shots/'))).toEqual([]);
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    test.info().annotations.push({ type: 'phone path to the hand-off', description: `${total} B on the wire: ${JSON.stringify(sizes)}` });
    console.log(`phone path to the hand-off: ${total} B on the wire ${JSON.stringify(sizes)}`);
    expect(total).toBeLessThanOrEqual(1_500_000);
  });

  test('the lazy 3D chunk stays within 250 KB gzip', () => {
    const dir = join(process.cwd(), 'out/_next/static/chunks');
    test.skip(!existsSync(dir), 'no production build in out/');
    const chunks = readdirSync(dir, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.js'))
      .map((f) => join(dir, f));
    // The scene's chunk: the one that brings the plaza and its KTX2 loader (which names the transcoder).
    const scene = chunks.filter((f) => readFileSync(f, 'utf8').includes('basis_transcoder.js'));
    expect(scene.length).toBeGreaterThan(0);
    for (const f of scene) {
      const gz = gzipSync(readFileSync(f)).length;
      test.info().annotations.push({ type: 'lazy 3D chunk', description: `${f.split('/').pop()}: ${gz} B gzip` });
      expect(gz).toBeLessThanOrEqual(250 * 1024);
    }
  });

  test('the journey makes no third-party request', async ({ page, baseURL }) => {
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 1);
    await page.waitForLoadState('networkidle');
    expect(urls.filter((u) => new URL(u).origin !== new URL(baseURL!).origin)).toEqual([]);
  });
});

// Run alone (`PERF=1 npx playwright test --project=perf`): parallel tests would skew the timing.
test('@perf throttled like a mid-range phone, the torii loader opens into the poster in under 2.5 s (median of 3 loads)', async ({ browser, browserName, baseURL }, testInfo) => {
  test.skip(browserName !== 'chromium', 'CPU throttling needs the Chrome DevTools Protocol');
  const runs: number[] = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 });
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => window.__film?.loader.openedAt ?? -1), { timeout: 60_000 }).toBeGreaterThan(0);
    runs.push(await page.evaluate(() => window.__film!.loader.openedAt));
    await context.close();
  }
  runs.sort((x, y) => x - y);
  testInfo.annotations.push({ type: 'torii loader opened at (ms)', description: `${runs.map(Math.round).join(', ')} · median ${Math.round(runs[1])}` });
  expect(runs[1]).toBeLessThan(2500);
});
