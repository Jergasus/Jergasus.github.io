/**
 * Captures the first screen of a featured client site for the film's build
 * beat (Dentro del escaparate, spec §6 beat 3, §8 "Phone layout of the builds").
 *
 * Run locally with:  npx tsx scripts/capture-shots.ts   (needs internet)
 *
 * Each site is opened twice: at 390x844 (a phone, the full first screen, at 2x
 * for a sharp texture) and at 1440x900 (desktop). The page is shot once its
 * intro has settled, and the rectangles of the pieces the film flies in
 * (header, hero, text and the two buttons) are read from the live DOM, as a
 * share of the viewport (0..1, y down). Output:
 *   public/film/shots/{id}.390.webp, public/film/shots/{id}.1440.webp
 *   src/content/shots/{id}.json   (imported by the film's build scene)
 *
 * This script is NEVER imported by src/ and must NOT run in CI or npm test.
 */
import { chromium, type Browser, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const IMAGES = path.resolve(process.cwd(), 'public/film/shots');
const DATA = path.resolve(process.cwd(), 'src/content/shots');

/** A rectangle as a share of the viewport: [x0, y0, x1, y1], y down. */
type Rect = [number, number, number, number];
const PIECES = ['header', 'hero', 'text', 'btn1', 'btn2'] as const;
type Piece = (typeof PIECES)[number];

type SizeName = '390' | '1440';

interface Site {
  id: string;
  url: string;
  /**
   * A script (a string: tsx's keepNames helpers, __name, do not exist in the page) that is true
   * once the first screen has settled: preloader gone, entrance played. Waited on, never slept on.
   */
  ready: string;
  /** The page clock: installed here (opening-hours sites read "open"), then paused once ready. */
  openAt: Date;
  /** Virtual ms played after ready (paused clock), for effects that outlast the ready condition. */
  afterReadyMs: number;
  /** Manual rectangles, per shot, for pieces the DOM cannot give (they win over `read`). */
  slices?: Partial<Record<SizeName, Partial<Record<Piece, Rect>>>>;
  /**
   * The first screen cropped to where this element ends (a selector), when the site's first section is shorter than
   * the screen: the shot ends on the section's own edge, nothing of the next one cut by it, nothing hidden (fix
   * round 1, m6). The film's sheet takes the shot's own proportions (Paper.ts).
   */
  cropTo?: string;
  /**
   * Captured with reduced motion: the site then shows what its motion only draws part way at the top of the page
   * (Los Tres Toboganes' slide, drawn with the scroll: at 0 it stopped in a flat cut; fix round 1, m6).
   */
  reducedMotion?: boolean;
  /** Reads each piece's rectangle in CSS px on the live page (DOM selectors). */
  read: (page: Page) => Promise<Record<Piece, { x: number; y: number; width: number; height: number }>>;
}

const SITES: Site[] = [
  {
    id: 'le-tigre-cakes',
    url: 'https://le-tigre-cakes.vercel.app',
    // As in record-screens.ts: Tuesday 2026-12-01 at 11:00 Europe/Madrid, inside its
    // 09:00-14:00 hours, so the site reads "Abierto". The clock runs (a frozen one would
    // stall the preloader) until the first screen is ready, then it is paused.
    openAt: new Date('2026-12-01T11:00:00+01:00'),
    // The 3D neon draws its tubes and flickers on over a few seconds after the intro.
    afterReadyMs: 6_000,
    // Ready: the preloader removed itself, the 3D sign took over (or its 2D fallback came
    // back), the hero lines are sharp and the bio and buttons fully revealed.
    ready: `(() => {
      if (document.querySelector('.preloader')) return false;
      if (document.documentElement.classList.contains('stage-pending')) return false;
      const lines = [...document.querySelectorAll('#inicio [data-hero-line]')];
      const fades = [...document.querySelectorAll('#inicio [data-hero-fade]')];
      if (!lines.length || fades.length < 2) return false;
      const still = (el) => { const cs = getComputedStyle(el); return cs.filter === 'none' && (cs.transform === 'none' || cs.transform === 'matrix(1, 0, 0, 1, 0, 0)'); };
      const open = (el) => { const c = getComputedStyle(el).clipPath; return c === 'none' || /^inset\\(0(%|px)?( 0(%|px)?)*\\)$/.test(c); };
      return lines.every(still) && fades.every((el) => still(el) && open(el));
    })()`,
    // Le Tigre's hero (src/features/hero/hero.tsx in its repo): the fixed header, the
    // centred "Bollería / neon / con garra." block, the bio block and the two buttons.
    // A string, not a function: tsx's keepNames helpers (__name) do not exist in the page.
    read: (page) =>
      page.evaluate(`(() => {
        function box(el) {
          if (!el) throw new Error('missing element');
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, width: r.width, height: r.height };
        }
        const fades = document.querySelectorAll('#inicio [data-hero-fade]');
        const buttons = fades[1] ? fades[1].querySelectorAll('a') : [];
        const top = document.querySelector('#inicio [data-hero-line="top"]');
        return {
          header: box(document.querySelector('header')),
          hero: box(top && top.parentElement),
          text: box(fades[0]),
          btn1: box(buttons[0]),
          btn2: box(buttons[1]),
        };
      })()`),
  },
  {
    id: 'los-3-toboganes',
    url: 'https://los-3-toboganes.vercel.app',
    // As in record-screens.ts: Tuesday 2026-12-01 at 20:00 Europe/Madrid, inside its
    // Tue-Sun 10:00-24:00 hours, so the hero's live badge reads open.
    openAt: new Date('2026-12-01T20:00:00+01:00'),
    // The slide drawing in the background finishes over several seconds (at 4 s the desktop's was still cut flat
    // part way: fix round 1, m6).
    afterReadyMs: 12_000,
    // Ready: the fonts are in and every `animate-rise` block of the hero has finished rising.
    ready: `(() => {
      if (document.fonts.status !== 'loaded') return false;
      const hero = document.querySelector('[data-testid="hero"]');
      if (!hero) return false;
      const rising = [...hero.querySelectorAll('.animate-rise')];
      if (!rising.length) return false;
      return rising.every((el) => { const cs = getComputedStyle(el); return cs.opacity === '1' && (cs.transform === 'none' || cs.transform === 'matrix(1, 0, 0, 1, 0, 0)'); });
    })()`,
    // Task 9 (owner: "como huevos en la parte de abajo"): its hero ends above the fold (at ~622 px of 844 on a
    // phone, ~785 of 900 on a desktop), so the screen ended on the top of the next section's row of plates (the
    // phone) or on its heading (the desktop). The shot is cropped to the hero's own end.
    cropTo: 'main > div',
    reducedMotion: true,
    // Its hero (src/components/site/Hero.tsx in its repo): the sticky header, the big
    // title, the tagline and line under it (one text block), and the two call buttons.
    read: (page) =>
      page.evaluate(`(() => {
        function box(el) {
          if (!el) throw new Error('missing element');
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, width: r.width, height: r.height };
        }
        function union(a, b) {
          const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
          return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
        }
        const hero = document.querySelector('[data-testid="hero"]');
        const lines = hero.querySelectorAll(':scope > p');
        const buttons = hero.querySelectorAll('[data-hero-ctas] a');
        return {
          header: box(document.querySelector('header')),
          hero: box(hero.querySelector('h1')),
          text: union(box(lines[0]), box(lines[1])),
          btn1: box(buttons[0]),
          btn2: box(buttons[1]),
        };
      })()`),
  },
];

const SIZES = [
  { name: '390', viewport: { width: 390, height: 844 }, scale: 2 },
  { name: '1440', viewport: { width: 1440, height: 900 }, scale: 1 },
] as const;

/** Padding (CSS px) around each piece: the hero's neon and descenders spill past its box. */
const PAD: Record<Piece, number> = { header: 0, hero: 24, text: 4, btn1: 3, btn2: 3 };

/** A piece's box may spill past the screen by this much (CSS px); more and the slice would lie. */
const CLIP_TOLERANCE = 4;
const round = (v: number) => Math.round(v * 10_000) / 10_000;

/** A CSS px box as a share of the viewport, padded by `pad` px and clamped to the screen (never clipped itself). */
function share(name: string, b: { x: number; y: number; width: number; height: number }, vw: number, vh: number, pad: number): Rect {
  const over = Math.max(-b.x, -b.y, b.x + b.width - vw, b.y + b.height - vh);
  if (over > CLIP_TOLERANCE) throw new Error(`${name} is clipped by the screen by ${over.toFixed(1)} px: add a manual slice`);
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  return [
    round(clamp((b.x - pad) / vw)),
    round(clamp((b.y - pad) / vh)),
    round(clamp((b.x + b.width + pad) / vw)),
    round(clamp((b.y + b.height + pad) / vh)),
  ];
}

/** Polls a page condition from Node (the page's own timers run on the installed clock). */
async function until(page: Page, condition: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (!(await page.evaluate(condition))) {
    if (Date.now() > deadline) throw new Error('The page never settled (its ready condition stayed false)');
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function capture(browser: Browser, site: Site) {
  const out: Record<string, { width: number; height: number; image: string; slices: Record<Piece, Rect> }> = {};
  for (const size of SIZES) {
    console.log(`  ${site.id} at ${size.name}…`);
    const context = await browser.newContext({
      viewport: size.viewport,
      deviceScaleFactor: size.scale,
      isMobile: size.name === '390',
      hasTouch: size.name === '390',
      locale: 'es-ES',
      timezoneId: 'Europe/Madrid',
      reducedMotion: site.reducedMotion ? 'reduce' : 'no-preference',
    });
    const page = await context.newPage();
    await page.clock.install({ time: site.openAt });
    await page.goto(site.url, { waitUntil: 'networkidle', timeout: 60_000 });
    await page.keyboard.press('Escape'); // first-visit dialogs
    await page.evaluate('window.scrollTo(0, 0)');
    await page.evaluate('document.fonts.ready');
    await until(page, site.ready, 60_000);
    // Freeze the clock, then play exactly `afterReadyMs` more of it (timers and frames, in virtual
    // time) so slower effects (Le Tigre's neon drawing itself) finish the same way on every run.
    const now = (await page.evaluate('Date.now()')) as number;
    await page.clock.pauseAt(now + 500);
    await page.clock.runFor(site.afterReadyMs);
    const boxes = await site.read(page);
    const { width: vw } = size.viewport;
    // (cropped to the first section's end when it is shorter than the screen)
    const vh = site.cropTo
      ? Math.min(size.viewport.height, Math.round((await page.evaluate(`document.querySelector(${JSON.stringify(site.cropTo)}).getBoundingClientRect().bottom`)) as number))
      : size.viewport.height;
    const manual = site.slices?.[size.name] ?? {};
    const slices = Object.fromEntries(
      PIECES.map((k) => [k, manual[k] ?? share(`${site.id} ${size.name} ${k}`, boxes[k], vw, vh, PAD[k])]),
    ) as Record<Piece, Rect>;
    const png = await page.screenshot({ type: 'png', fullPage: false, clip: { x: 0, y: 0, width: vw, height: vh } });
    const file = `${site.id}.${size.name}.webp`;
    await sharp(png).webp({ quality: 82 }).toFile(path.join(IMAGES, file));
    out[size.name] = { width: vw, height: vh, image: `/film/shots/${file}`, slices };
    await context.close();
  }
  await writeFile(path.join(DATA, `${site.id}.json`), `${JSON.stringify(out, null, 2)}\n`);
}

await mkdir(IMAGES, { recursive: true });
await mkdir(DATA, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const only = process.env.ONLY?.split(',');
  for (const site of SITES.filter((x) => !only || only.includes(x.id))) await capture(browser, site);
} finally {
  await browser.close();
}
console.log('Done. Shots are in public/film/shots, rectangles in src/content/shots.');
