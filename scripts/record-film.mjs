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

const at = { x: Math.round(width / 2), y: Math.round(height * 0.45) };
if (touch) await page.touchscreen.tap(at.x, at.y);
else await page.mouse.click(at.x, at.y);
await sleep(openFor);
const close = page.locator('dialog[data-live-site] .live__close');
if (await close.isVisible()) {
  if (touch) await close.tap();
  else await close.click();
}
await sleep(1600);
await context.close();
await browser.close();

const video = readdirSync(tmp).find((f) => f.endsWith('.webm'));
if (!video) throw new Error('no video was recorded');
copyFileSync(join(tmp, video), out);
rmSync(tmp, { recursive: true, force: true });
console.log(`recorded ${out}`);
