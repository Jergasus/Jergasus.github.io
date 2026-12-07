import { existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium, expect, test } from '@playwright/test';

// Task 6a, B: a frozen frame of ~380 ms a little after the push into the painting hands over to the 3D world, on a
// first visit. The GPU (ANGLE on Metal) builds each object's pipeline at its first draw, and on a cold shader cache
// that first draw fell mid-scroll. The film now draws every object once while the hanging scroll still hangs
// (FilmScene.tsx warmUp), and the ink cursor's layers once as it is ready (inkCursor.ts warm).
//
// Only a headed browser on the GPU shows it: headless Chromium does not wait on the GPU per frame. So this test
// launches its own headed Chromium, on macOS only (the cold cache is the OS's Metal cache, cleared first, and checked
// to be gone), against the build the suite serves. It is tagged @perf: its own step,
// `PERF=1 npx playwright test --project=perf` (macOS, a display for the headed browser, nothing else heavy running).

const READY = { timeout: 90_000 };

test('@perf a cold first visit scrolls from the top past the swap with no frame over ~50 ms', async ({ baseURL }) => {
  test.skip(process.platform !== 'darwin', 'the cold Metal shader cache is macOS-specific');
  test.setTimeout(180_000);
  const cache = execFileSync('getconf', ['DARWIN_USER_CACHE_DIR'], { encoding: 'utf8' }).trim();
  // The cold cache must really be cleared (re-review 6a-2, R-B2): a renamed bundle would leave a warm cache and a false
  // green. None is left before the run, and the run itself writes one there (so these are the browser's own caches).
  const dirs = ['com.google.chrome.for.testing', 'com.google.chrome.for.testing.helper'].map((app) => `${cache}/${app}/com.apple.metal`);
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  for (const d of dirs) expect(existsSync(d), `${d} still there`).toBe(false);
  const browser = await chromium.launch({ headless: false, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.goto(baseURL!);
    await page.waitForFunction(() => document.documentElement.dataset.stage === 'ready', null, READY);
    // every frame's length, with the scroll it was drawn at (a share of the film's run)
    await page.evaluate(() => {
      const w = window as unknown as { __frames: [number, number][] };
      w.__frames = [];
      let last = -1;
      const tick = (t: number) => {
        const r = document.querySelector('[data-film]')!.getBoundingClientRect();
        if (last >= 0) w.__frames.push([t - last, -r.top / (r.height - window.innerHeight)]);
        last = t;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.mouse.move(720, 450);
    const run = await page.evaluate(() => document.querySelector('[data-film]')!.getBoundingClientRect().height - window.innerHeight);
    // steadily, from the top to well past the swap (it is at 0.22 of the scroll), into the forecourt
    for (let y = 0; y < 0.4 * run; y += 60) {
      await page.mouse.wheel(0, 60);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(500);
    const frames = await page.evaluate(() => (window as unknown as { __frames: [number, number][] }).__frames);
    const worst = frames.reduce((a, b) => (b[0] > a[0] ? b : a), [0, 0]);
    test.info().annotations.push({ type: 'cold scroll past the swap', description: `${frames.length} frames, worst ${worst[0].toFixed(1)} ms at ${worst[1].toFixed(3)}` });
    console.log(`cold scroll past the swap: ${frames.length} frames, worst ${worst[0].toFixed(1)} ms at scroll ${worst[1].toFixed(3)}`);
    expect(frames.filter(([, s]) => s > 0.25).length, 'it scrolled past the swap').toBeGreaterThan(10);
    // at most three vsyncs (the first pointer move over the page may take that much on a cold cache, as on any page)
    expect(worst[0]).toBeLessThan(55);
  } finally {
    await browser.close();
  }
  expect(dirs.some((d) => existsSync(d)), `the run wrote no Metal shader cache under ${cache}: the bundle ids may have changed, so the cache may not have been cold`).toBe(true);
});
