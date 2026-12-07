/**
 * The calm page's stills (spec §2, §8i; Task 6): one per beat, rendered by the film itself (its own
 * renderer, in a real browser), at a fixed, deterministic state, then encoded into public/film/stills/.
 *
 * Re-run after any change to the ink world that shows in a still:
 *
 *   NEXT_PUBLIC_E2E=1 npm run build      # the e2e build: window.__film, and the shader clock can be held
 *   npx serve out -l 4173 --no-clipboard &
 *   npx tsx scripts/capture-stills.ts    # [--url http://localhost:4173/] [--only hub,foot] [--keep]
 *
 * Then rebuild the deploy build (`env -u NEXT_PUBLIC_E2E npm run build`) and commit public/film/stills/.
 *
 * Per still and per crop it:
 *   1. opens the home in Chromium on the GPU (as playwright.config.ts: ANGLE Metal on macOS), at the crop's
 *      viewport and the film's highest pixel ratio (1.5, the full tier's cap), and waits for the film to be ready;
 *   2. holds the shader clock (`__film.inkCheck.time`: the clouds, the water and the koi stand still), keeps the
 *      plaza's arrival peek from playing, jumps the scroll to the still's progress and waits until the film is
 *      exactly there and a few frames have drawn;
 *   3. hides every HTML layer over the canvas (the name, the cue, the dock, the plaza's bar) and screenshots the
 *      canvas alone;
 *   4. encodes AVIF and WebP with sharp at the widths the page's `srcset` lists (CalmStill.tsx), lowering the
 *      quality in steps until each file fits its budget.
 *
 * Names: `{id}.{crop}-{width}.{avif,webp}`, crop `wide` (16:10, desktop), `tall` (a phone's beat, 3:5) or
 * `screen` (a phone's whole screen, 6:13: the opening). The crops and their widths: src/features/home/stills.ts.
 * The stills carry no localised text (the noren names and the scroll's signature are the same in every
 * locale), so one set serves es, ca and en.
 */
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { STILLS, STILL_CROPS, stillBudget, stillFile, type StillCrop } from '../src/features/home/stills';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, 'public/film/stills');
/** `--name value` pairs and bare `--flag`s (a value never starts with `--`; one may contain it). */
const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const next = process.argv[i + 1];
  if (next !== undefined && !next.startsWith('--')) {
    args[a.slice(2)] = next;
    i++;
  } else args[a.slice(2)] = 'true';
}
const URL_ = args.url ?? 'http://localhost:4173/';
const only = args.only ? new Set(args.only.split(',')) : null;
if (only) for (const id of only) if (!STILLS.some((s) => s.id === id)) throw new Error(`--only: no still "${id}" (${STILLS.map((s) => s.id).join(', ')})`);
const keep = args.keep === 'true';
const DPR = 1.5;

const angle = process.platform === 'darwin' ? 'metal' : process.platform === 'win32' ? 'd3d11' : 'vulkan';

async function frameAt(page: Page, p: number) {
  await page.evaluate((t) => {
    const film = window.__film!;
    // the plaza at rest: no arrival peek, no pan, no hover
    film.hub.hinted = true;
    film.inkCheck.time = 12;
    const el = document.querySelector('[data-film]')!;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + t * (r.height - window.innerHeight), behavior: 'instant' });
  }, p);
  await page.waitForFunction((t) => Math.abs(window.__film!.p - t) < 0.0002 && Math.abs(window.__film!.target - t) < 0.0002, p, { timeout: 30_000 });
  // the brush front and the damped parts settle (the clock is held, the scroll still): a second's frames
  const frames = await page.evaluate(() => window.__film!.frames);
  await page.waitForFunction((n) => window.__film!.frames > n + 60, frames, { timeout: 30_000 });
}

async function capture(crop: StillCrop): Promise<Map<string, Buffer>> {
  const browser = await chromium.launch({ args: [`--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist'] });
  const shots = new Map<string, Buffer>();
  try {
    const { width, height } = STILL_CROPS[crop].viewport;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: DPR, reducedMotion: 'no-preference' });
    const page = await context.newPage();
    await page.goto(URL_);
    await page.waitForFunction(() => document.documentElement.dataset.stage === 'ready' && window.__film !== undefined, null, { timeout: 90_000 });
    // only the canvas: every HTML layer over it hidden (the canvas shows by its own inline visibility)
    await page.addStyleTag({
      content: 'body *:not([data-film-canvas]):not([data-film-canvas] *){visibility:hidden!important} .ink-trail,[data-ink-cursor]{display:none!important}',
    });
    for (const still of STILLS) {
      if (only && !only.has(still.id)) continue;
      if (still.wide !== crop && still.phone !== crop) continue;
      await frameAt(page, still.p);
      const png = await page.locator('[data-film-canvas] canvas:not(.ink-trail)').screenshot({ type: 'png', animations: 'disabled' });
      shots.set(still.id, png);
      console.log(`${still.id} ${crop}: p ${still.p}`);
    }
    await context.close();
  } finally {
    await browser.close();
  }
  return shots;
}

async function encode(png: Buffer, id: string, crop: StillCrop): Promise<string[]> {
  const lines: string[] = [];
  for (const width of STILL_CROPS[crop].widths) {
    const resized = sharp(png).resize({ width, withoutEnlargement: false });
    for (const ext of ['avif', 'webp'] as const) {
      const file = join(OUT, stillFile(id, crop, width, ext));
      for (let q = ext === 'avif' ? 52 : 74; ; q -= 4) {
        const img = resized.clone();
        const buf = ext === 'avif' ? await img.avif({ quality: q, effort: 6 }).toBuffer() : await img.webp({ quality: q, effort: 6 }).toBuffer();
        if (buf.length <= stillBudget(width) || q <= 30) {
          writeFileSync(file, buf);
          lines.push(`${stillFile(id, crop, width, ext)} ${buf.length} B q${q}`);
          break;
        }
      }
    }
  }
  return lines;
}

mkdirSync(OUT, { recursive: true });
const tmp = join(tmpdir(), `capture-stills-${process.pid}`);
mkdirSync(tmp, { recursive: true });
for (const crop of Object.keys(STILL_CROPS) as StillCrop[]) {
  const shots = await capture(crop);
  for (const [id, png] of shots) {
    if (keep) writeFileSync(join(tmp, `${id}.${crop}.png`), png);
    for (const line of await encode(png, id, crop)) console.log(`  ${line}`);
  }
}
if (keep) console.log(`raw captures kept in ${tmp}`);
else rmSync(tmp, { recursive: true, force: true });
console.log(`stills in ${OUT}: ${statSync(OUT).isDirectory() ? 'done' : 'missing'}`);
