/**
 * The product case pages' captures (Task 7): real screens of QuestDay, SakurAI and Rally Voley, taken from the
 * products themselves at fixed viewports, then written at every width of src/content/caseShots.ts in AVIF and WebP.
 *
 *   npx tsx scripts/capture-cases.ts              capture all three, then optimise
 *   npx tsx scripts/capture-cases.ts questday     one product, then optimise it
 *   npx tsx scripts/capture-cases.ts --optimize   only re-encode what assets/raw-cases/ already holds
 *
 * Sources
 *   QuestDay  https://playquestday.com (/es and /), the day's board and its three quests, opened but never played
 *             (no guess is sent: the day's counters stay as they are). The how-to-play dialog is closed first.
 *   SakurAI   https://www.getsakurai.com (/es/ and /), the landing's own demo of the widget answering on a shop's site,
 *             at desktop and phone widths, and its "everything from one dashboard" deck.
 *   Rally Voley  the app's own static build (~/WEB/rally-voley/out, built with its `npm run build`, read-only), served
 *             locally. Its built-in sample ("Ver un partido de ejemplo": Equipo de ejemplo vs Rival de ejemplo): the
 *             report's summary, rotations and points tabs, and the court mid-set (the same sample match, its
 *             events cut after the first set's 23rd point, as the app shows it while you score).
 *
 * Viewports: phone 390 x 844 (touch, mobile), desktop 1440 x 900, both at deviceScaleFactor 2, reduced motion except
 * where an animation has to finish (SakurAI's demo conversation plays, then is captured). Raw PNGs go to
 * assets/raw-cases/ (git-ignored); the published files to public/cases/<slug>/.
 *
 * Never imported by src/ and never run by npm test or CI (it needs the network and a local Rally Voley build).
 */
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { CASE_SHOTS, PRODUCT_SLUGS, shotSrc, type CaseShot, type ProductSlug, type ShotLocale } from '../src/content/caseShots';

const RAW = path.resolve('assets/raw-cases');
const PUB = path.resolve('public');
const RALLY_OUT = process.env.RALLY_OUT ?? path.join(os.homedir(), 'WEB/rally-voley/out');
const RALLY_PORT = 4199;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } as const;

const args = process.argv.slice(2);
const optimizeOnly = args.includes('--optimize');
const only = args.filter((a) => !a.startsWith('--')) as ProductSlug[];
const targets = only.length ? only : [...PRODUCT_SLUGS];

const rawPath = (slug: ProductSlug, id: string, locale: ShotLocale | null) => path.join(RAW, slug, `${id}${locale ? `.${locale}` : ''}.png`);

async function save(page: Page, slug: ProductSlug, id: string, locale: ShotLocale | null, clip?: { x: number; y: number; width: number; height: number }) {
  await mkdir(path.join(RAW, slug), { recursive: true });
  await page.screenshot({ path: rawPath(slug, id, locale), clip, animations: 'disabled', caret: 'hide' });
  console.log(`  ${slug}/${id}${locale ? `.${locale}` : ''}`);
}

// ── QuestDay ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function questday(browser: Browser) {
  for (const locale of ['es', 'en'] as const) {
    const home = locale === 'es' ? 'https://playquestday.com/es' : 'https://playquestday.com/';
    for (const device of ['desktop', 'phone'] as const) {
      const ctx = await browser.newContext({ ...(device === 'phone' ? PHONE : DESKTOP), reducedMotion: 'reduce', locale: locale === 'es' ? 'es-ES' : 'en-GB' });
      const page = await ctx.newPage();
      await page.goto(home, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
      // the first visit opens "how to play": close it with its own button
      const dialog = page.getByRole('dialog');
      if (await dialog.count()) await dialog.getByRole('button').last().click();
      await page.waitForTimeout(800);
      // the quests' own routes (daily_website src/app/[locale]/(site)/{revela,percent,emoji}); English has no prefix
      const base = locale === 'es' ? 'https://playquestday.com/es' : 'https://playquestday.com';
      const quests = ['revela', 'percent', 'emoji'].map((q) => `${base}/${q}`);
      if (device === 'desktop') {
        // the column the site lives in, from its header to under the third card
        await save(page, 'questday', 'board-desktop', locale, { x: 420, y: 0, width: 600, height: 712 });
      } else {
        for (const [id, re] of [['percent-phone', /percent\/?$/], ['revela-phone', /revela\/?$/], ['emoji-phone', /emoji\/?$/]] as const) {
          const href = quests.find((h) => re.test(h));
          if (!href) throw new Error(`QuestDay ${locale}: no link to ${id} on the board`);
          await page.goto(href, { waitUntil: 'networkidle' });
          await page.waitForTimeout(1200);
          await save(page, 'questday', id, locale);
        }
      }
      await ctx.close();
    }
  }
}

// ── SakurAI ────────────────────────────────────────────────────────────────────────────────────────────────────────
async function sakurai(browser: Browser) {
  for (const locale of ['es', 'en'] as const) {
    const url = locale === 'es' ? 'https://www.getsakurai.com/es/' : 'https://www.getsakurai.com/';
    for (const device of ['desktop', 'phone'] as const) {
      // motion on: the demo plays its conversation (question, then the answer); it is captured once it has finished
      const ctx = await browser.newContext({ ...(device === 'phone' ? PHONE : DESKTOP), locale: locale === 'es' ? 'es-ES' : 'en-GB' });
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'networkidle' });
      // the language hint toast, if any, is closed so it never sits over a capture
      await page.evaluate(() => document.querySelectorAll('[class*=lang-hint], [class*=lang-toast], [class*=lang-banner]').forEach((el) => el.remove()));
      const demo = page.locator('#hero-browser-mock');
      await demo.scrollIntoViewIfNeeded();
      await page.waitForTimeout(9000);
      if (device === 'desktop') {
        await page.evaluate(() => window.scrollTo(0, 0));
        await demo.scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
        await demo.screenshot({ path: rawPath('sakurai', 'demo-desktop', locale), animations: 'disabled' });
        console.log(`  sakurai/demo-desktop.${locale}`);
        const deck = page.locator('#deck-stage');
        await deck.scrollIntoViewIfNeeded();
        await page.waitForTimeout(2500);
        await deck.screenshot({ path: rawPath('sakurai', 'panel-desktop', locale), animations: 'disabled' });
        console.log(`  sakurai/panel-desktop.${locale}`);
      } else {
        // the phone's screen with the widget's conversation near its top, the landing's next heading under it
        await page.evaluate(() => {
          const el = document.getElementById('hero-browser-mock')!;
          window.scrollBy(0, el.getBoundingClientRect().top - 28);
        });
        await page.waitForTimeout(800);
        await page.evaluate(() => document.querySelectorAll('[class*=lang-hint], [class*=lang-toast], [class*=lang-banner]').forEach((el) => el.remove()));
        await save(page, 'sakurai', 'widget-phone', locale);
      }
      await ctx.close();
    }
  }
}

// ── Rally Voley ────────────────────────────────────────────────────────────────────────────────────────────────────
async function openSample(ctx: BrowserContext) {
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${RALLY_PORT}/`, { waitUntil: 'networkidle' });
  await page.getByTestId('demo-btn').click();
  await page.waitForURL(/informe/);
  await page.waitForTimeout(1200);
  return page;
}

async function rallyVoley(browser: Browser) {
  if (!existsSync(RALLY_OUT)) throw new Error(`No Rally Voley build at ${RALLY_OUT} (run npm run build there)`);
  const server = spawn('npx', ['serve', RALLY_OUT, '-l', String(RALLY_PORT), '--no-clipboard'], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`http://localhost:${RALLY_PORT}/`)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    const settings = { reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'es-ES' } as const;

    const desk = await browser.newContext({ ...DESKTOP, ...settings });
    const report = await openSample(desk);
    await save(report, 'rally-voley', 'report-desktop', null, { x: 400, y: 0, width: 640, height: 600 });
    await desk.close();

    const ctx = await browser.newContext({ ...PHONE, ...settings });
    const page = await openSample(ctx);
    await save(page, 'rally-voley', 'report-phone-full', null);
    for (const [tab, id] of [['Rotaciones', 'rotations-phone'], ['Puntos', 'points-phone']] as const) {
      await page.getByRole('tab', { name: tab }).or(page.getByRole('button', { name: tab })).first().click();
      await page.waitForTimeout(900);
      await save(page, 'rally-voley', id, null);
    }
    // the court: the sample match as it stood mid-first-set (its own events, cut after the 23rd point)
    const courtId = await page.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const req = indexedDB.open('rally');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('matches', 'readwrite');
            const store = tx.objectStore('matches');
            const all = store.getAll();
            all.onsuccess = () => {
              const sample = all.result.find((m: { demo?: boolean }) => m.demo);
              let points = 0;
              const cut = sample.events.findIndex((e: { type: string }) => e.type === 'point' && ++points === 23);
              const id = 'case-court';
              store.put({ ...sample, id, status: 'in_progress', events: sample.events.slice(0, cut + 1) });
              tx.oncomplete = () => resolve(id);
            };
          };
        }),
    );
    await page.goto(`http://localhost:${RALLY_PORT}/partido/?id=${courtId}`, { waitUntil: 'networkidle' });
    await page.getByTestId('court-view').waitFor();
    await page.waitForTimeout(900);
    await save(page, 'rally-voley', 'court-phone', null);
    await ctx.close();
  } finally {
    server.kill('SIGTERM');
  }
}

// ── Optimise ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function optimize(slug: ProductSlug) {
  const { hero, body } = CASE_SHOTS[slug];
  for (const shot of [hero.desktop, hero.phone, ...body] as CaseShot[]) {
    for (const locale of shot.localized ? (['es', 'en'] as const) : [null]) {
      const src = rawPath(slug, shot.id, locale);
      await mkdir(path.join(PUB, 'cases', slug), { recursive: true });
      for (const width of shot.widths) {
        const height = Math.round((width * shot.height) / shot.width);
        const resized = sharp(src).resize(width, height, { fit: 'cover', position: 'top' });
        const avif = path.join(PUB, shotSrc(slug, shot, locale, width, 'avif'));
        const webp = path.join(PUB, shotSrc(slug, shot, locale, width, 'webp'));
        await resized.clone().avif({ quality: 58, effort: 7 }).toFile(avif);
        await resized.clone().webp({ quality: 80, effort: 6 }).toFile(webp);
        console.log(`  ${path.relative(PUB, avif)} ${((await stat(avif)).size / 1024).toFixed(1)} KB · webp ${((await stat(webp)).size / 1024).toFixed(1)} KB`);
      }
    }
  }
}

if (!optimizeOnly) {
  const browser = await chromium.launch();
  try {
    for (const slug of targets) {
      console.log(`Capturing ${slug}…`);
      if (slug === 'questday') await questday(browser);
      if (slug === 'sakurai') await sakurai(browser);
      if (slug === 'rally-voley') await rallyVoley(browser);
    }
  } finally {
    await browser.close();
  }
}
for (const slug of targets) {
  console.log(`Optimising ${slug}…`);
  await optimize(slug);
}
