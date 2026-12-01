/**
 * Records the live sites that play in the shop window.
 *
 * Run locally with:  npx tsx scripts/record-screens.ts   (needs ffmpeg on PATH)
 *
 * Each live site is opened at 1280x768 and recorded while it holds for ~1 s and
 * scrolls ~2 screens down and back. ffmpeg trims the preloader and encodes a
 * 480 px wide H.264 clip (30 fps, crf 28, keyframe every 6 frames so a loop
 * seeks cheaply, no audio, faststart, yuv420p for Safari). sharp makes a poster
 * from a representative frame. Output: public/stage/screens/{id}.mp4 + .webp,
 * plus rally-voley.webp, copied from the existing preview (that one is a still).
 * Each clip has to stay under 1,258,291 bytes (assets.test.ts): raise CRF.
 *
 * This script is NEVER imported by src/ and must NOT run in CI or npm test.
 */
import { chromium, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const OUT = path.resolve(process.cwd(), 'public/stage/screens');
const RAW = path.resolve(process.cwd(), 'assets/raw-screens');
// Desktop view, 5:3, so the clip fits the shop window's screen.
const VIEWPORT = { width: 1280, height: 768 };
const MAX_BYTES = 1_258_291;
const CRF = Number(process.env.CRF ?? 28);

interface Site {
  id: string;
  url: string;
  /** Extra settle time after load (preloaders, intros). */
  settleMs: number;
  /** Opening-hours sites: freeze the clock at a moment the business is open. */
  openAt?: Date;
}

const SITES: Site[] = [
  {
    id: 'le-tigre-cakes',
    url: 'https://le-tigre-cakes.vercel.app',
    // Le Tigre shows its real "Abierto" state from the visitor's clock. It is
    // recorded Tuesday 2026-12-01 at 11:00 Europe/Madrid (CET, +01:00), inside
    // its 09:00-14:00 hours, whatever the time of day the script runs. The
    // clock is installed at that time and keeps ticking (setFixedTime would
    // freeze Date.now and stall the preloader at 000%). Wait out the preloader
    // and the café door intro before scrolling.
    settleMs: 9_000,
    openAt: new Date('2026-12-01T11:00:00+01:00'),
  },
  {
    id: 'los-3-toboganes',
    url: 'https://los-3-toboganes.vercel.app',
    // The hero shows a live open/closed badge from the visitor's clock (hours in
    // los-3-toboganes src/content/business.ts: Tue-Sun 10:00-24:00, Europe/Madrid,
    // closed Mondays). Recorded Tuesday 2026-12-01 at 20:00 CET, so it reads open.
    settleMs: 3_000,
    openAt: new Date('2026-12-01T20:00:00+01:00'),
  },
  { id: 'questday', url: 'https://playquestday.com', settleMs: 2_500 },
  { id: 'sakurai', url: 'https://www.getsakurai.com', settleMs: 3_000 },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ~2 screens down over 3.5 s and back over 3.5 s, in small wheel steps. */
async function scrollThere(page: Page) {
  const total = VIEWPORT.height * 2;
  const steps = 70;
  const step = total / steps;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, step);
    await sleep(50);
  }
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, -step);
    await sleep(50);
  }
}

async function record(browser: Awaited<ReturnType<typeof chromium.launch>>, site: Site) {
  console.log(`Recording ${site.id}…`);
  const dir = path.join(RAW, site.id);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    recordVideo: { dir, size: VIEWPORT },
  });
  const started = Date.now();
  const page = await context.newPage();
  if (site.openAt) await page.clock.install({ time: site.openAt });
  await page.goto(site.url, { waitUntil: 'networkidle', timeout: 60_000 });
  await sleep(site.settleMs);
  await page.keyboard.press('Escape'); // first-visit dialogs
  await sleep(300);
  // Everything before this moment (preloader included) is trimmed away.
  const holdFrom = (Date.now() - started) / 1000;
  await sleep(1_000);
  await scrollThere(page);
  await sleep(300);
  await context.close(); // flushes the recording
  const [webm] = (await readdir(dir)).filter((f) => f.endsWith('.webm'));
  return { webm: path.join(dir, webm), holdFrom };
}

async function encode(site: Site, webm: string, from: number) {
  const mp4 = path.join(OUT, `${site.id}.mp4`);
  const png = path.join(RAW, `${site.id}.png`);
  await run('ffmpeg', [
    '-y', '-ss', from.toFixed(2), '-i', webm, '-t', '8',
    '-vf', 'scale=480:-2,fps=30',
    '-c:v', 'libx264', '-crf', String(CRF), '-g', '6', '-an',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4,
  ]);
  // A frame from the hold (the hero, fully settled), never the blank first frame.
  await run('ffmpeg', ['-y', '-ss', '0.6', '-i', mp4, '-frames:v', '1', png]);
  await sharp(png).webp({ quality: 80 }).toFile(path.join(OUT, `${site.id}.webp`));
  const { size } = await stat(mp4);
  console.log(`  ${site.id}.mp4 ${size} bytes${size > MAX_BYTES ? '  TOO BIG: raise CRF' : ''}`);
  if (size > MAX_BYTES) process.exitCode = 1;
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  // ONLY=id[,id] records just those sites (the rest stay as committed).
  const only = process.env.ONLY?.split(',');
  for (const site of SITES.filter((x) => !only || only.includes(x.id))) {
    const { webm, holdFrom } = await record(browser, site);
    await encode(site, webm, holdFrom);
  }
} finally {
  await browser.close();
}
if (!process.env.ONLY) {
  await copyFile(path.resolve(process.cwd(), 'public/previews/rally-voley.webp'), path.join(OUT, 'rally-voley.webp'));
}
console.log('Done. Screens are in public/stage/screens.');
