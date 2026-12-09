import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { BEATS, JOURNEY_END, JOURNEY_VH, tunedU } from '@/content/story';
import { CLOUD_WASH } from '@/features/film/ink/materials';
import { CUT, SEA, SWAP, TUNNEL_IN, createInkPath, toPlaza, type InkData } from '@/features/film/ink/path';
import { PAPER } from '@/features/film/ink/textures';
import type { Layout } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Task 4d (spec §8i): the film is the ink world, all real time. A hanging scroll unrolls while the world
// loads (the loader), scrolling pushes into its painting, which becomes the 3D world; a short climb up the
// stairs into the clouds, a hidden cut, and the clouds part onto the plaza, where the hub's mechanics live.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const data = toPlaza(JSON.parse(readFileSync(join(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData);
const path = createInkPath(data);
/** p for a journey progress u (the journey runs over p 0 .. JOURNEY_END). */
const pAt = (u: number) => u * JOURNEY_END;

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const film = (page: Page) =>
  page.evaluate(() => {
    const f = window.__film!;
    return {
      p: f.p,
      seq: f.frame.seq,
      plaza: f.frame.plaza,
      onScroll: f.onScroll,
      opening: { ...f.opening },
      eye: [...f.eye],
      view: structuredClone(f.view),
      layout: f.layout,
      fps: f.fps,
      drawCalls: f.drawCalls,
      maxDrawCalls: f.maxDrawCalls,
      plazaAt: f.plazaAt,
    };
  });

/** Scrolls the film to progress p and waits for the damped p to arrive. */
async function scrollTo(page: Page, p: number) {
  await page.evaluate((t) => {
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await expect.poll(async () => Math.abs((await film(page)).p - p), READY).toBeLessThan(0.0003);
}

/* ------------------------------------------------------------ the opening */

test.describe('the opening: the hanging scroll is the loader', () => {
  // Task 6d, item 14 (final review 1.5): while the world loads, the page holds at the top (a scroll moved nothing,
  // then cut hard at ready to wherever it had got to) and no hub chrome shows over the loader; at ready the journey
  // starts from its start.
  test('while the world loads the page holds at the top, with no hub chrome; the journey starts from its start', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let release: () => void = () => undefined;
    const arrived = new Promise<void>((done) => (release = done));
    await page.route('**/film/ink/world.pk.glb', async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'pending', READY);
    await page.mouse.move(720, 450);
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 400);
    await page.keyboard.press('End');
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-hub', /.*/);
    await expect(page.locator('[data-hub-bar]')).not.toHaveAttribute('data-shown', /.*/);
    release();
    await waitReady(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect((await film(page)).p).toBe(0);
  });

  // Task 6d fix round 1, M4: the loader holds the page, but never for ever: a world that never arrives falls to the
  // calm page after the loader's limit (LOADER_MAX_S, 25 s; 2 s here), which scrolls and has its contact.
  test('a world that never arrives: after the loader\'s limit, the calm page, and it scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => (window.__filmLoaderMax = 2));
    await page.route('**/film/ink/world.pk.glb', () => undefined); // never answered
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'pending', READY);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'failed', { timeout: 10_000 });
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.locator('#hablemos').scrollIntoViewIfNeeded();
    await expect(page.locator('#hablemos')).toBeInViewport();
  });

  test('the film opens on the scroll, which never runs ahead of the load and opens as soon as the world is in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Hold the world back: the scroll waits, partly unrolled, on the dark wall.
    let release: () => void = () => undefined;
    const arrived = new Promise<void>((done) => (release = done));
    await page.route('**/film/ink/world.pk.glb', async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto('/');
    await expect.poll(async () => (await page.evaluate(() => window.__film?.canvas)) ?? false, READY).toBe(true);
    await expect(page.locator('[data-film-canvas]')).toHaveCSS('visibility', 'visible');
    await page.waitForTimeout(1500);
    const waiting = await film(page);
    expect(waiting.onScroll).toBe(true);
    expect(waiting.opening.paintedAt).toBe(-1);
    expect(waiting.opening.open).toBeGreaterThan(0);
    expect(waiting.opening.open).toBeLessThanOrEqual(0.1 + 0.82 * waiting.opening.load + 1e-6);
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'pending');
    // The world arrives: the film is ready at once, and the scroll hangs fully open within a second.
    release();
    await waitReady(page);
    const t = await page.evaluate(() => performance.now() - window.__film!.opening.paintedAt);
    expect(t).toBeLessThan(1000);
    await expect.poll(async () => (await film(page)).opening.open, { timeout: 2000 }).toBe(1);
  });

  test('scrolling pushes into the painting, then the world is drawn from the painting\'s view', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitReady(page);
    expect((await film(page)).onScroll).toBe(true);
    await scrollTo(page, pAt(SWAP * 0.5));
    expect((await film(page)).onScroll).toBe(true);
    await scrollTo(page, pAt(SWAP + tunedU(0.02)));
    await expect.poll(async () => (await film(page)).onScroll).toBe(false);
    // and back up into the scroll
    await scrollTo(page, 0);
    await expect.poll(async () => (await film(page)).onScroll).toBe(true);
  });

  // The black painting (Task 5d): the 4x multisampled target's storage failing to allocate (a busy GPU) left the
  // painting black for the whole visit while the loader said ready. Each way of painting is now checked (its
  // framebuffer, then a few pixels read back without a stall), and the whole trail is on the film's canvas root (data-paint).
  const paintingMiddle = async (page: Page) => {
    const px = await rgb(await page.screenshot({ clip: { x: 690, y: 500, width: 60, height: 60 } }), 60, 60);
    let mean = 0;
    for (const v of px) mean += v / px.length;
    return mean;
  };
  const paintedWith = async (page: Page, init?: () => void) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    if (init) await page.addInitScript(init);
    await page.goto('/');
    await waitReady(page);
    // the trail is known when the loader says ready (it waits for the verdict)
    const trail = await page.evaluate(() => window.__film!.opening.way);
    await expect.poll(async () => (await film(page)).opening.open, READY).toBe(1);
    await page.waitForTimeout(800);
    const mean = await paintingMiddle(page);
    test.info().annotations.push({ type: 'painting', description: `${trail}: middle ${mean.toFixed(0)}` });
    expect(await page.locator('[data-film-canvas]').getAttribute('data-paint')).toBe(trail);
    return { trail, mean };
  };

  test('the painting is checked and its trail shown: on a sound GPU, the first way', async ({ page }) => {
    const { trail, mean } = await paintedWith(page);
    expect(trail).toBe('4x1 ok');
    expect(mean).toBeGreaterThan(90);
  });

  test('the painting is never black: a multisampled target that cannot be allocated is painted again without it', async ({ page }) => {
    const { trail, mean } = await paintedWith(page, () => {
      WebGL2RenderingContext.prototype.renderbufferStorageMultisample = function () {};
    });
    // the first way's framebuffer incomplete (not drawn at all), the plain way read back paper-bright
    expect(trail).toMatch(/^4x1 fb:0x[0-9a-f]+ gl:\S+ > 0x1 ok$/);
    expect(mean).toBeGreaterThan(90);
  });

  test('the painting is never black: a complete target that comes out black is painted again', async ({ page }) => {
    // the multisampled draw never resolved into its texture: complete, drawn, black
    const { trail, mean } = await paintedWith(page, () => {
      WebGL2RenderingContext.prototype.blitFramebuffer = function () {};
    });
    expect(trail).toMatch(/^4x1 black gl:\S+ > 0x1 ok$/);
    expect(mean).toBeGreaterThan(90);
  });

  test('if every way comes out black, the scroll shows its plain washi, never black', async ({ page }) => {
    // every read back says black
    const { trail, mean } = await paintedWith(page, () => {
      const read = WebGL2RenderingContext.prototype.getBufferSubData;
      WebGL2RenderingContext.prototype.getBufferSubData = function (this: WebGL2RenderingContext, ...a: Parameters<typeof read>) {
        read.apply(this, a);
        (a[2] as Uint8Array).fill(0);
      } as typeof read;
    });
    expect(trail).toMatch(/^4x1 black gl:\S+ > 0x1 black gl:\S+ > 0x0\.5 black gl:\S+ > washi$/);
    // the washi: paper, bright and plain
    expect(mean).toBeGreaterThan(150);
  });

  test.describe('with reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('there is no opening at all: the calm page, no 3D, nothing of the ink world fetched', async ({ page }) => {
      const asked: string[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/film/ink/')) asked.push(r.url());
      });
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
      await page.waitForTimeout(1000);
      await expect(page.locator('[data-film-canvas] canvas')).toHaveCount(0);
      expect(asked).toEqual([]);
    });
  });
});

/* ------------------------------------------------------------ the hand-over */

/** Decoded RGB of a screenshot, downscaled by `k` (a box average): the picture, without per-pixel render noise. */
async function rgb(input: Buffer, w: number, h: number, k = 1) {
  const img = sharp(input).resize(w, h, { fit: 'cover' }).removeAlpha();
  const out = k > 1 ? img.resize(Math.round(w / k), Math.round(h / k), { kernel: 'cubic' }) : img;
  return (await out.raw().toBuffer({ resolveWithObject: true })).data;
}
/** The mean difference of a against b moved by (ox, oy) px, over where they overlap (RGB, w × h). */
function diffAt(a: Buffer, b: Buffer, w: number, h: number, ox = 0, oy = 0): number {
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

/** Waits until the scene has drawn n more frames (its own count, not the page's: Task 6d, item 21). */
async function sceneFrames(page: Page, n: number) {
  const from = await page.evaluate(() => window.__film!.frames);
  await expect.poll(() => page.evaluate(() => window.__film!.frames), READY).toBeGreaterThanOrEqual(from + n);
}

/**
 * Scrolls to p and waits until the damped p has landed on the scroll's target exactly, the cut's held veil (if any)
 * has eased out, and two more scene frames are drawn (Task 6d, item 21: a shot right after landing across the cut could
 * catch the veil easing out).
 */
async function settleAt(page: Page, p: number) {
  await scrollTo(page, p);
  await expect.poll(() => page.evaluate(() => Math.abs(window.__film!.p - window.__film!.target)), READY).toBeLessThan(1e-9);
  await expect.poll(() => page.evaluate(() => window.__film!.cutVeil), READY).toBe(0);
  await sceneFrames(page, 2);
}

// Review 4d, M2: the painting IS the live view at the foot, so the swap from the scroll to the world at SWAP
// shows nothing: the last frame of the push and the first of the world are the same picture.
test.describe('the hand-over from the painting to the world', () => {
  // Review 4d, M4: a phone turned (or a window resized) after the painting was made paints it again for the new view.
  for (const { width, height, from } of [
    { width: 390, height: 844, from: null },
    { width: 1440, height: 900, from: null },
    { width: 844, height: 390, from: { width: 390, height: 844 } },
  ]) {
    test(`the world's first frame is the painting's last: pixel diff below the threshold (${width} × ${height}${from ? `, turned from ${from.width} × ${from.height}` : ''})`, async ({ page }) => {
      await page.setViewportSize(from ?? { width, height });
      await page.goto('/');
      await waitReady(page);
      if (from) {
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await page.setViewportSize({ width, height });
        // The film keeps its progress across a resize by scrolling back to it. Wait until it has taken the turn
        // (the new width seen, two frames, two scene frames) before scrolling, or that restore can land after the
        // test's own scroll and undo it (seen once under parallel load).
        await page.waitForFunction((w) => window.innerWidth === w, width);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await sceneFrames(page, 2);
      }
      // Only the canvas: the page's text and chrome scroll over both pictures differently.
      await page.addStyleTag({ content: '*{visibility:hidden!important} [data-film-canvas],[data-film-canvas] *{visibility:visible!important}' });
      await settleAt(page, pAt(SWAP * 0.999));
      expect((await film(page)).onScroll).toBe(true);
      const painting = await page.screenshot();
      await settleAt(page, pAt(SWAP + 0.0005));
      expect((await film(page)).onScroll).toBe(false);
      const world = await page.screenshot();
      const fine = diffAt(await rgb(painting, width, height), await rgb(world, width, height), width, height);
      // At 1/4 scale the painting's texels (it is upscaled on a wide view) and the AA average out: what is
      // left is the picture and its framing.
      const K = 4;
      const [w4, h4] = [Math.round(width / K), Math.round(height / K)];
      const a = await rgb(painting, width, height, K);
      const b = await rgb(world, width, height, K);
      const coarse = diffAt(a, b, w4, h4);
      // The framing is the world's: moving it 2 % of the view any way only makes it worse.
      const step = Math.max(1, Math.round(0.02 * w4));
      const moved = [diffAt(a, b, w4, h4, step, 0), diffAt(a, b, w4, h4, -step, 0), diffAt(a, b, w4, h4, 0, step), diffAt(a, b, w4, h4, 0, -step)];
      const note = `mean ${fine.toFixed(4)}, at 1/${K} ${coarse.toFixed(4)}; moved 2 %: ${moved.map((d) => d.toFixed(4)).join(' ')}`;
      test.info().annotations.push({ type: `hand-over diff ${width} × ${height}`, description: note });
      console.log(`hand-over ${width} × ${height}: ${note}`);
      expect(fine).toBeLessThan(0.05);
      expect(coarse).toBeLessThan(0.04);
      for (const d of moved) expect(coarse).toBeLessThan(d);
    });
  }
});

/* ------------------------------------------------------------ the climb's clouds */

/** Raw RGB of a screenshot (w × h × 3). */
const raw = async (png: Buffer) => (await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
/** Which pixels differ between two pictures by more than `t` (0..255) in any channel. */
function changed(a: Buffer, b: Buffer, t = 10): Uint8Array {
  const out = new Uint8Array(a.length / 3);
  for (let i = 0; i < out.length; i++) {
    const j = 3 * i;
    out[i] = Math.max(Math.abs(a[j] - b[j]), Math.abs(a[j + 1] - b[j + 1]), Math.abs(a[j + 2] - b[j + 2])) > t ? 1 : 0;
  }
  return out;
}
/** A mask grown by r px (a gate's edge, antialiased, counts as the gate). */
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h) out[Y * w + X] = 1;
        }
    }
  return out;
}

// Owner feedback (Task 4d): the climb's clouds are felt from INSIDE the climb, never pasted onto the torii and
// never seen from outside the tunnel. Each picture is drawn with the shader clock held, so two frames differ
// only by what was hidden: the clouds (what they cover on screen) or the torii (their silhouettes).
test.describe('the climb\'s clouds', () => {
  // (Task 6d, the full run: under load a frame-time-driven fade (the hand-over just past the swap) can still be under
  // way a couple of frames after landing, so two shots differed by more than what was hidden. A shot is taken once
  // the picture holds still: two shots ten scene frames apart the same.)
  const shot = async (page: Page, what: { clouds: boolean; gates: boolean }) => {
    await page.evaluate((w) => Object.assign(window.__film!.inkCheck, w, { time: 12 }), what);
    await sceneFrames(page, 2);
    let prev = await raw(await page.screenshot());
    for (let i = 0; i < 12; i++) {
      await sceneFrames(page, 10);
      const next = await raw(await page.screenshot());
      if (changed(prev, next).reduce((n, v) => n + v, 0) === 0) return next;
      prev = next;
    }
    throw new Error(`the picture never held still (${JSON.stringify(what)})`);
  };
  test('none at the foot or on the way to the tunnel; at mid-climb they show, beside the gates, not on them', async ({ page }) => {
    const [width, height] = [1440, 900];
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await waitReady(page);
    await page.addStyleTag({ content: '*{visibility:hidden!important} [data-film-canvas],[data-film-canvas] *{visibility:visible!important}' });
    for (const u of [SWAP + tunedU(0.002), (SWAP + TUNNEL_IN) / 2, TUNNEL_IN - tunedU(0.005)]) {
      await settleAt(page, pAt(u));
      const a = await shot(page, { clouds: true, gates: true });
      const b = await shot(page, { clouds: false, gates: true });
      const cloud = changed(a, b).reduce((n, v) => n + v, 0) / (width * height);
      test.info().annotations.push({ type: `clouds at u ${u}`, description: `${(cloud * 100).toFixed(3)} % of the view` });
      expect(cloud, `u ${u}`).toBeLessThan(0.0005);
    }
    await settleAt(page, pAt(SEA + tunedU(0.008)));
    const withClouds = await shot(page, { clouds: true, gates: true });
    const noClouds = await shot(page, { clouds: false, gates: true });
    const noGates = await shot(page, { clouds: false, gates: false });
    const cloud = changed(withClouds, noClouds);
    const silhouette = changed(noClouds, noGates);
    const gate = grow(silhouette, width, height, 2);
    let n = 0;
    let outside = 0;
    let onGates = 0;
    let gatePx = 0;
    for (let i = 0; i < cloud.length; i++) {
      if (silhouette[i]) {
        gatePx++;
        if (cloud[i]) onGates++;
      }
      if (!cloud[i]) continue;
      n++;
      if (!gate[i]) outside++;
    }
    const note = `mid-climb: clouds cover ${((100 * n) / cloud.length).toFixed(2)} % of the view, ${((100 * outside) / Math.max(n, 1)).toFixed(1)} % of them outside the gates' silhouettes (grown 2 px); they change ${((100 * onGates) / gatePx).toFixed(3)} % of the gates' own pixels`;
    test.info().annotations.push({ type: 'clouds at mid-climb', description: note });
    console.log(note);
    expect(n / cloud.length).toBeGreaterThan(0.005);
    // never on a gate: a cloud drawn over the torii would change its pixels (Task 5d: the bands are seen through the
    // gaps between the posts, slivers right beside them, so the silhouettes' 2 px margin takes a little more of them)
    expect(onGates / gatePx).toBeLessThan(0.001);
    expect(outside / n).toBeGreaterThan(0.85);
  });

  // Review 8, I2 and its round 2 (owner: the clouds over the plaza showed as dark smudges; and, the first complaint,
  // "aparecen como manchas blancas"): mist is the paper. The same frame with and without the clouds: no pixel a cloud
  // touched is brighter than the paper, none darker than a faint wash, and the dark things under them (the pond, the
  // roofs, the trees) lifted toward paper.
  for (const [width, height] of [[1440, 900], [390, 844]] as const)
    test(`the plaza's clouds veil what they cover toward paper: never white, never a dark smudge (${width} × ${height})`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await waitReady(page);
      await page.addStyleTag({ content: '*{visibility:hidden!important} [data-film-canvas],[data-film-canvas] *{visibility:visible!important}' });
      const notes: string[] = [];
      // the paper's brightest (textures.ts PAPER, its lighter fibres and mottle a few levels over it), per channel
      const paperRef = PAPER.map((v) => Math.round(v * 255) + 10);
      // the most a cloud's wash may darken (materials.ts CLOUD_WASH of paper), in levels, with a level of rounding
      const washMax = Math.ceil(CLOUD_WASH * 255) + 2;
      // (down the journey as a visitor goes, across the cut, then into the descent as its veil has gone)
      // (the steps the flat-frame walk takes: a single long jump can leave the damped p short of its target)
      for (const u of [SWAP + tunedU(0.01), TUNNEL_IN, SEA, CUT - tunedU(0.004), CUT - tunedU(0.001), CUT + 0.0065 / JOURNEY_VH, CUT + 0.026 / JOURNEY_VH, CUT + 0.08 / JOURNEY_VH])
        await settleAt(page, pAt(u));
      for (const d of [0.16, 0.2]) {
        await settleAt(page, pAt(CUT + d / JOURNEY_VH));
        const a = await shot(page, { clouds: true, gates: true });
        const b = await shot(page, { clouds: false, gates: true });
        let white = 0, smudge = 0, lighter = 0, shown = 0, darkUnder = 0, darkLifted = 0, most = 0, least = 0;
        for (let i = 0; i < a.length; i += 3) {
          const dRgb = [a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]];
          most = Math.max(most, ...dRgb);
          least = Math.min(least, ...dRgb);
          // lifted past the paper: a white blot
          if (Math.max(...dRgb) > 2 && [0, 1, 2].some((c) => a[i + c] > paperRef[c])) white++;
          // darker than a faint wash: a smudge
          if (Math.min(...dRgb) < -washMax) smudge++;
          if (Math.max(...dRgb) > 4) lighter++;
          // (over bare paper a cloud shows only as its faint wash: any change counts)
          if (Math.max(...dRgb.map(Math.abs)) > 2) shown++;
          // a dark thing behind (the pond, a roof, a trunk): under a cloud it comes out lighter
          if (b[i] + b[i + 1] + b[i + 2] < 3 * 110 && Math.max(...dRgb) > 4) {
            darkUnder++;
            if (Math.min(...dRgb) >= 0) darkLifted++;
          }
        }
        const n = a.length / 3;
        notes.push(`d ${d}: over paper ${white} px, darker than the wash ${smudge} px, lighter ${((100 * lighter) / n).toFixed(2)} %, shown ${((100 * shown) / n).toFixed(2)} %, change ${least}..+${most} levels, dark things under cloud ${darkUnder} px, ${darkLifted} lifted`);
        expect(white, `d ${d}: pixels a cloud lifted past paper`).toBe(0);
        expect(smudge, `d ${d}: pixels a cloud darkened past its wash`).toBe(0);
        expect(shown / n, `d ${d}: the clouds show`).toBeGreaterThan(0.002);
        expect(darkLifted, `d ${d}`).toBe(darkUnder);
      }
      test.info().annotations.push({ type: `plaza clouds ${width} × ${height}`, description: notes.join('; ') });
      console.log(`plaza clouds ${width} × ${height}: ${notes.join('; ')}`);
    });
});

/* ------------------------------------------------------------ never a flat frame */

/**
 * How much of a picture is flat (0..1): its share of a 10 × 10 grid of tiles whose luminance barely varies (at 1/4
 * scale, so the paper's grain alone never counts as texture).
 */
async function flatShare(png: Buffer, w: number, h: number, t = 0.008) {
  const [W, H] = [Math.round(w / 4), Math.round(h / 4)];
  const px = await rgb(png, w, h, 4);
  let flat = 0;
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      let s = 0;
      let s2 = 0;
      let n = 0;
      for (let y = Math.floor((i * H) / 10); y < Math.floor(((i + 1) * H) / 10); y++)
        for (let x = Math.floor((j * W) / 10); x < Math.floor(((j + 1) * W) / 10); x++) {
          const k = 3 * (y * W + x);
          const l = (0.3 * px[k] + 0.59 * px[k + 1] + 0.11 * px[k + 2]) / 255;
          s += l;
          s2 += l * l;
          n++;
        }
      if (Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) < t) flat++;
    }
  return flat / 100;
}

// Owner feedback (Task 5d): "a veces aparecen como manchas blancas". From the push to the plaza no frame is a flat
// white or grey: inside the cloud bank, mist streams past with its own texture, the hidden cut included (it was
// all paper there: the world sunk into the cloud's white within a few metres).
test.describe('never a flat frame', () => {
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    test(`every frame of the journey keeps visible texture, through the clouds and across the cut (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await waitReady(page);
      await page.addStyleTag({ content: '*{visibility:hidden!important} [data-film-canvas],[data-film-canvas] *{visibility:visible!important}' });
      // up to the cut in the journey's u as tuned at 6.45 vh (tunedU: the same scroll); after it, in vh of scroll
      // (Task 6a: the descent is ~1 vh)
      const vh = (v: number) => v / JOURNEY_VH;
      const us = [SWAP + tunedU(0.01), TUNNEL_IN, SEA, (SEA + CUT) / 2, CUT - tunedU(0.004), CUT - tunedU(0.001), CUT + vh(0.0065), CUT + vh(0.026), CUT + vh(0.08), CUT + vh(0.16), CUT + vh(0.3), CUT + vh(0.5), CUT + vh(0.75), 1 - vh(0.05)];
      const out: string[] = [];
      // the plaza's floor comes into view as the clouds part, from as the veil has thinned away (frames at both sizes,
      // review 5e fix 1). Task 8 lifts the veil by 0.11 vh (path.ts VEIL_OUT_VH, it was 0.16): the floor is in view
      // from its half, ~0.07 vh after the cut. (Fix round 2: the clouds now veil toward the paper, so the floor's open
      // ground under them is the paper it is by design, as from 0.16 vh on; before, their grey, then white, modelling
      // textured it.)
      const PLAZA_IN_VIEW = CUT + vh(0.07);
      // Each frame against the bound of its class (Task 9 fix round 1, m3), each its measured worst (three runs at
      // each width, after the paper lost its fibres) plus a margin of ~5 tiles, so a blob of that size in any class
      // fails and none flakes:
      //  - the climb and the tunnel: measured <= 0.09 -> 0.12
      //  - the cloud bank, up to the cut: <= 0.13 -> 0.18
      //  - the cut's first frames, the floor not yet in view (390: 0.14-0.19, 1440: <= 0.04): -> 0.26
      //  - the plaza's floor in view (its open ground clean paper by design, Task 5e): <= 0.36 -> 0.42
      // A blank frame reads ~1.0.
      const BOUND = { climb: 0.12, bank: 0.18, cut: 0.26, plaza: 0.42 } as const;
      const classOf = (u: number): keyof typeof BOUND => (u <= SEA + 1e-6 ? 'climb' : u < CUT ? 'bank' : u < PLAZA_IN_VIEW - 1e-6 ? 'cut' : 'plaza');
      const over: string[] = [];
      for (const u of us) {
        await settleAt(page, pAt(u));
        const f = await flatShare(await page.screenshot(), width, height);
        out.push(`${u.toFixed(3)}: ${f.toFixed(2)}`);
        if (f > BOUND[classOf(u)]) over.push(`${u.toFixed(3)} (${classOf(u)}): ${f.toFixed(2)} > ${BOUND[classOf(u)]}`);
      }
      test.info().annotations.push({ type: `flat share ${width}`, description: out.join(', ') });
      console.log(`flat share ${width}: ${out.join(', ')}`);
      expect(over).toEqual([]);
    });
  }
});

/* ------------------------------------------------------------ the journey's camera */

for (const { width, height, layout } of [
  { width: 390, height: 844, layout: 'mobile' as Layout },
  { width: 1440, height: 900, layout: 'desktop' as Layout },
]) {
  test(`the camera follows the ink path, never rolls, and lands on the hub's camera (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await waitReady(page);
    for (const u of [SWAP + tunedU(0.05), tunedU(0.3), tunedU(0.5), CUT - tunedU(0.02), CUT + 0.1 / JOURNEY_VH, CUT + 0.5 / JOURNEY_VH, 1 - 0.1 / JOURNEY_VH]) {
      await scrollTo(page, pAt(u));
      const f = await film(page);
      const want = path.pose(f.seq, layout);
      f.eye.forEach((v, i) => expect(v, `u ${u} [${i}]`).toBeCloseTo(want.position[i], 3));
      // No roll: the camera's right is level.
      const [x, y, z, w] = f.view.quaternion;
      const rightY = 2 * (x * y + w * z);
      expect(Math.abs(rightY), `u ${u} roll`).toBeLessThan(1e-4);
    }
    await scrollTo(page, 1);
    await expect.poll(async () => (await film(page)).plaza).toBe(true);
    // (once the arrival's pan hint has played: the camera back on the arrival view)
    await expect.poll(() => page.evaluate(() => window.__film!.hub.hinted && window.__film!.hub.peek === 0), READY).toBe(true);
    const end = path.pose(1, layout);
    (await film(page)).eye.forEach((v, i) => expect(v).toBeCloseTo(end.position[i], 3));
  });
}

/* ------------------------------------------------------------ budgets */

test.describe('budgets', () => {
  // (at 1440 too: the plaza's unseen bar shows more of its words there: Task 6d fix round 1, M3)
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`the LCP is the HTML text, at first paint (${viewport.width})`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'largest-contentful-paint is Chromium\'s');
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const lcp = await page.evaluate(
      () =>
        new Promise<{ name: boolean; at: number }>((done) => {
          new PerformanceObserver((list) => {
            const e = list.getEntries().at(-1) as PerformanceEntry & { element?: Element };
            done({ name: e.element?.hasAttribute('data-film-name') ?? false, at: e.startTime });
          }).observe({ type: 'largest-contentful-paint', buffered: true });
        }),
    );
    expect(lcp.name).toBe(true);
    expect(lcp.at).toBeLessThan(2500);
  });
  }

  // The ink world beyond three.js (spec §8i): ≤ ~1 MB gzipped. Everything the phone fetches on its way to the
  // plaza except the page itself (its HTML, JS, CSS and fonts: the 3D chunk has its own budget).
  test('a phone\'s whole way to the plaza fetches within 1 MB, and nothing of the retired frames or photoreal plaza', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'resource sizes are read through Chromium\'s resource timing');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await waitReady(page);
    await scrollTo(page, 1);
    await expect.poll(async () => (await film(page)).plazaAt, READY).toBeGreaterThan(0);
    const sizes = await page.evaluate(() => {
      const at = window.__film!.plazaAt;
      const out: Record<string, number> = {};
      for (const e of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        const path = new URL(e.name).pathname;
        if (e.startTime > at || path.startsWith('/_next/') || /\.(woff2?|ico|svg)$/.test(path)) continue;
        out[path] = Math.max(out[path] ?? 0, e.encodedBodySize);
      }
      return out;
    });
    for (const f of ['data.json', 'world.pk.glb', 'torii.pk.glb', 'noren.webp']) expect(Object.keys(sizes), f).toContain(`/film/ink/${f}`);
    expect(Object.keys(sizes).filter((p) => /^\/film\/(plaza|journey|shots)\//.test(p))).toEqual([]);
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    test.info().annotations.push({ type: 'phone way to the plaza', description: `${total} B on the wire: ${JSON.stringify(sizes)}` });
    console.log(`phone way to the plaza: ${total} B on the wire ${JSON.stringify(sizes)}`);
    expect(total).toBeLessThanOrEqual(1_000_000);
  });

  // Everything the 3D loads (its chunk and every chunk it pulls in with it) within 250,000 B gzip.
  test('the lazy 3D load stays within 250,000 B gzip', async ({ page }) => {
    const dir = join(process.cwd(), 'out/_next/static/chunks');
    test.skip(!existsSync(dir), 'no production build in out/');
    const files = readdirSync(dir, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.js'));
    const gz = (f: string) => gzipSync(readFileSync(join(dir, f))).length;
    const scene = files.filter((f) => readFileSync(join(dir, f), 'utf8').includes('uRevealC'));
    expect(scene.length).toBe(1);
    await page.goto('/');
    await waitReady(page);
    // What the page fetched from the scene's chunk on: the 3D's whole load (the tree atlas's worker apart: it
    // is fetched by the worker, and counted here from its own chunk).
    const loaded = await page.evaluate((name) => {
      const js = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter((e) => e.name.endsWith('.js'));
      const at = js.find((e) => e.name.endsWith(name))!.startTime;
      return js.filter((e) => e.startTime >= at).map((e) => new URL(e.name).pathname.split('/').pop()!);
    }, scene[0].split('/').pop()!);
    // the tree atlas's worker (trees.worker.ts marks itself `inkTreesWorker`) and Turbopack's worker bootstrap
    const worker = files.filter((f) => /turbopack-worker/.test(f) || readFileSync(join(dir, f), 'utf8').includes('inkTreesWorker'));
    const parts = [...new Set([...loaded, ...worker.map((f) => f.split('/').pop()!)])].map((f) => [f, gz(files.find((x) => x.endsWith(f))!)] as const);
    const total = parts.reduce((sum, [, b]) => sum + b, 0);
    const note = `3D load ${total} B gzip (${parts.map(([f, b]) => `${f} ${b}`).join(', ')})`;
    test.info().annotations.push({ type: '3D load', description: note });
    console.log(note);
    expect(total).toBeLessThanOrEqual(250_000);
  });

  // Sampled on a desktop, on the GPU (playwright.config.ts): the runtime monitor's frame rate over its window. A
  // timing budget (Task 6d, item 21: rendering speed depends on the machine's load), so it runs in the serial @perf
  // step, alone; the draw-call bound (not load-dependent) stays in the parallel suite, below.
  test('@perf the frame rate holds on a desktop, along the journey and on the plaza', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitReady(page);
    const fps: Record<string, number> = {};
    for (const b of BEATS.filter((x) => x.to > x.from)) {
      const p = (b.from + b.to) / 2;
      await scrollTo(page, p);
      await page.waitForTimeout(2200);
      fps[b.id] = (await film(page)).fps;
    }
    test.info().annotations.push({ type: 'fps (1440)', description: JSON.stringify(fps) });
    console.log(`fps at 1440: ${JSON.stringify(fps)}`);
    for (const [id, v] of Object.entries(fps)) expect(v, id).toBeGreaterThanOrEqual(30);
  });

  test('draw calls stay under 60 along the journey and on the plaza', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitReady(page);
    for (const b of BEATS.filter((x) => x.to > x.from)) {
      await settleAt(page, (b.from + b.to) / 2);
      await sceneFrames(page, 3);
    }
    const f = await film(page);
    test.info().annotations.push({ type: 'max draw calls', description: String(f.maxDrawCalls) });
    expect(f.maxDrawCalls).toBeGreaterThan(0);
    expect(f.maxDrawCalls).toBeLessThan(60);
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
