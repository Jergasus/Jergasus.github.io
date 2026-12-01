/**
 * Records a stretch of the film for the owner's review (a production build,
 * served by `npx serve out -l tcp://0.0.0.0:4180`): a steady scroll from one
 * progress to another, a pause, then a tap on the explorable page that opens
 * the real site, and its close.
 *
 *   node scripts/record-film.mjs --width 390 --height 844 --from 0.335 --to 0.671 \
 *     --out .playwright-mcp/film-t3/film-t3-390.webm
 *
 * Options: --url (http://localhost:4180/), --ms (the scroll's length, 14000),
 * --hold (ms on the last frame before the tap, 1800), --open (ms with the site
 * open, 3500), --touch (default for widths under 768: a phone with a finger).
 * The tap lands on the middle of the view, where the film settles each page.
 *
 * --hub true: the scroll ends on the plaza (spec §8f/§8g) instead of a tap on a
 * page. There it pans across and along (a drag, or a finger: it grabs the
 * world, a free 2D pan), lights the stalls under a moving mouse, taps the dark
 * stall (a stub until Task 5b), waits idle for its sign to flicker, then goes
 * back into the film (the bar's "↑" on a phone, the wheel on a desktop) and
 * down again.
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((pair) => pair.trim().split(/\s+/)),
);
const width = Number(args.width ?? 390);
const height = Number(args.height ?? 844);
const from = Number(args.from ?? 0.335);
const to = Number(args.to ?? 0.671);
const ms = Number(args.ms ?? 14000);
const hold = Number(args.hold ?? 1800);
const openFor = Number(args.open ?? 3500);
const url = args.url ?? 'http://localhost:4180/';
const touch = args.touch ? args.touch !== 'false' : width < 768;
const out = resolve(args.out ?? `.playwright-mcp/film-${width}.webm`);

const sleep = (t) => new Promise((done) => setTimeout(done, t));
const tmp = join(tmpdir(), `record-film-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
mkdirSync(dirname(out), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: 1,
  hasTouch: touch,
  isMobile: touch,
  recordVideo: { dir: tmp, size: { width, height } },
});
const page = await context.newPage();
await page.goto(url);
await page.waitForFunction(() => document.documentElement.dataset.stage === 'ready', null, { timeout: 60_000 });

const film = await page.evaluate(() => {
  const r = document.querySelector('[data-film]').getBoundingClientRect();
  return { top: r.top + window.scrollY, run: r.height - window.innerHeight };
});
const scrollTo = (p) => page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), film.top + p * film.run);

// Start on the first frame, let the scene settle there, then scroll at a steady pace.
await scrollTo(from);
await sleep(2500);
const steps = Math.max(1, Math.round(ms / 16));
for (let i = 1; i <= steps; i++) {
  await scrollTo(from + ((to - from) * i) / steps);
  await sleep(16);
}
await sleep(hold);

if (args.hub && args.hub !== 'false') {
  await plaza();
  await finish();
} else {
  await tapPage();
  await finish();
}

/** A one-finger swipe through Chromium's touch input. */
async function swipe(a, b, steps = 24) {
  const cdp = await context.newCDPSession(page);
  const pt = (x, y) => [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: pt(a.x, a.y),
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t),
    });
    await sleep(16);
  }
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp.detach();
}

/** A drag with the mouse (or a finger on a phone). */
async function drag(a, b) {
  if (touch) return swipe(a, b);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 40 });
  await page.mouse.up();
}

async function plaza() {
  const c = { x: Math.round(width / 2), y: Math.round(height * 0.55) };
  const reach = Math.round(width * 0.4);
  // Across: to one wing, to the other, back to the middle.
  await drag(c, { x: c.x + reach, y: c.y });
  await sleep(900);
  await drag(c, { x: c.x - 2 * reach, y: c.y });
  await sleep(900);
  await drag(c, { x: c.x + reach, y: c.y });
  await sleep(700);
  // Along: pull the plaza down (toward the head), then push it back up (to the arrival frame).
  await drag({ x: c.x, y: Math.round(height * 0.3) }, { x: c.x, y: Math.round(height * 0.62) });
  await sleep(1000);
  await drag({ x: c.x, y: Math.round(height * 0.62) }, { x: c.x, y: Math.round(height * 0.3) });
  await sleep(1200);
  // A mouse lights the stalls it passes over (their name shows); a phone has no hover.
  if (!touch) {
    for (let i = 0; i <= 60; i++) {
      await page.mouse.move(Math.round(width * (0.08 + 0.84 * (i / 60))), Math.round(height * (0.42 + 0.12 * Math.sin(i / 9))));
      await sleep(40);
    }
    await sleep(600);
  }
  // A tap on the dark stall (its cue's label hangs under it): the finale's stub hook.
  const cue = await page.locator('[data-hub-cue-label]').evaluate((el) => {
    const [x, y] = getComputedStyle(el).translate.split(' ').map(parseFloat);
    return { x, y };
  });
  const dark = { x: Math.round(cue.x), y: Math.round(cue.y - 60) };
  if (touch) await page.touchscreen.tap(dark.x, dark.y);
  else await page.mouse.click(dark.x, dark.y);
  // Idle: the dark sign tries to start after ~4 s.
  if (!touch) await page.mouse.move(width - 4, 4);
  await sleep(7000);
  // Back into the film (the bar's "↑" on a phone, the wheel on a desktop), then down to the plaza again.
  if (touch) {
    await page.locator('[data-hub-bar] [data-hub-top]').tap();
    await sleep(3500);
  } else {
    for (let i = 0; i < 14; i++) {
      await page.mouse.wheel(0, -160);
      await sleep(60);
    }
  }
  await sleep(1800);
  await scrollTo(1);
  await sleep(2600);
}

async function tapPage() {
  const at = { x: Math.round(width / 2), y: Math.round(height * 0.45) };
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await sleep(openFor);
  const close = page.locator('dialog[data-live-site] .live__close');
  if (await close.isVisible()) {
    if (touch) await close.tap();
    else await close.click();
  }
}

async function finish() {
  await sleep(1600);
  await context.close();
  await browser.close();

  const video = readdirSync(tmp).find((f) => f.endsWith('.webm'));
  if (!video) throw new Error('no video was recorded');
  copyFileSync(join(tmp, video), out);
  rmSync(tmp, { recursive: true, force: true });
  console.log(`recorded ${out}`);
}
