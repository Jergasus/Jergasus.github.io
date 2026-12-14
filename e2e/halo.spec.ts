import sharp from 'sharp';
import type { Page } from '@playwright/test';
import { SHOP_STORY } from '@/features/film/shopTimeline';
import { SPIKE_CLOCK as T, spikeFrameAt } from '@/features/film/timeline';
import { expect, test } from './fixtures';

// Review 5c m8, re-review 6a-1: the build HUD's sumi leader lines and dot rings carry a thin washi halo, so they stay
// visible where they cross Le Tigre's near-black page. Checked in pixels, in Chromium and in WebKit (a CSS filter must
// actually paint there): the HUD alone on a black ground, the light pixels around each leader and each dot counted,
// with the halo and with it taken away (the check can fail).

const READY = { timeout: 60_000 };

/** A story q in the build where every HUD label is fully shown (the pure timeline, desktop). */
function hudPeak(): number {
  const [a, b] = SHOP_STORY.build;
  for (let s = T.pl; s < T.end; s += 1e-4) {
    const f = spikeFrameAt(s, 'desktop');
    if (f.hud.every((h) => h === 1) && f.decode.every((d) => d === 1)) return a + ((s - T.pl) / (T.end - T.pl)) * (b - a) + 2e-4;
  }
  throw new Error('no q shows the whole HUD');
}

/** Light pixels (luminance over 140) inside each leader's and each dot's box, padded by 3 px. */
async function haloPixels(page: Page): Promise<{ leaders: number[]; dots: number[] }> {
  const boxes = await page.evaluate(() => {
    const pad = 3;
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: Math.floor(r.x - pad), y: Math.floor(r.y - pad), w: Math.ceil(r.width + 2 * pad), h: Math.ceil(r.height + 2 * pad) };
    };
    return {
      leaders: [...document.querySelectorAll('.film-hud__label .film-hud__leader')].map(box),
      dots: [...document.querySelectorAll('.film-hud__label .film-hud__dot')].map(box),
    };
  });
  const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // the screenshot is in device pixels (WebKit's desktop device is at 2x): the boxes are in CSS px
  const k = info.width / (await page.evaluate(() => window.innerWidth));
  const count = (box: { x: number; y: number; w: number; h: number }) => {
    const b = { x: Math.floor(box.x * k), y: Math.floor(box.y * k), w: Math.ceil(box.w * k), h: Math.ceil(box.h * k) };
    let n = 0;
    for (let y = Math.max(0, b.y); y < Math.min(info.height, b.y + b.h); y++)
      for (let x = Math.max(0, b.x); x < Math.min(info.width, b.x + b.w); x++) {
        const i = (y * info.width + x) * 3;
        if (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] > 140) n++;
      }
    return n;
  };
  return { leaders: boxes.leaders.map(count), dots: boxes.dots.map(count) };
}

test('@webkit the HUD\'s leaders and dots keep a washi halo over a dark page, in pixels', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?tienda=le-tigre-cakes');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.shop.slug === 'le-tigre-cakes' && !window.__film!.shop.flying), READY).toBe(true);
  const q = hudPeak();
  await page.evaluate((t) => {
    const el = document.querySelector('[data-shop-story]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, q);
  await expect.poll(() => page.evaluate((t) => Math.abs(window.__film!.shop.q - t), q), READY).toBeLessThan(0.0005);
  await expect(page.locator('.film-hud__label').first()).toHaveCSS('opacity', '1', READY);
  // the HUD alone, on black (the darkest page it can cross), its labels' text chips hidden
  await page.addStyleTag({
    content: 'html,body{background:#000!important} body *{visibility:hidden!important} .film-hud,.film-hud__label,.film-hud__label *{visibility:visible!important} .film-hud__text{visibility:hidden!important}',
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const halo = await haloPixels(page);
  // and with the halo taken away: the same boxes, nearly no light pixel (the sumi lines and rings on black)
  await page.addStyleTag({ content: '.film-hud__leader{filter:none!important} .film-hud__dot{box-shadow:none!important}' });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const bare = await haloPixels(page);
  test.info().annotations.push({ type: 'halo pixels', description: JSON.stringify({ halo, bare }) });
  console.log(`halo pixels: ${JSON.stringify({ halo, bare })}`);
  const k = await page.evaluate(() => window.devicePixelRatio);
  expect(halo.leaders.length).toBeGreaterThan(2);
  for (let i = 0; i < halo.leaders.length; i++) {
    // a light rim along each leader (per CSS px of its box; a short leader has fewer), none without the halo
    expect(halo.leaders[i] / (k * k), `leader ${i}`).toBeGreaterThan(8);
    expect(halo.leaders[i], `leader ${i} against bare`).toBeGreaterThan(3 * bare.leaders[i] + 8);
  }
  for (let i = 0; i < halo.dots.length; i++) {
    expect(halo.dots[i], `dot ${i}`).toBeGreaterThan(bare.dots[i] + 5);
  }
});
