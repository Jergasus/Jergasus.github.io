/**
 * The product case pages' captures (Task 7): real screens of QuestDay, SakurAI and Rally Voley, taken from the
 * products themselves at fixed viewports, then written at every width of src/content/caseShots.ts in AVIF and WebP.
 *
 *   npx tsx scripts/capture-cases.ts --optimize                re-encode what assets/raw-cases/ already holds
 *   npx tsx scripts/capture-cases.ts --recapture [slug...]     capture again (all three, or the ones named), then
 *                                                              optimise; RALLY_OUT=<path> is needed for rally-voley
 *
 * THE ALTS DESCRIBE THESE FILES. Each capture's alt text lives in messages/{es,ca,en}.json under
 * caseStudies.<product>.shots.<id>. They are written to hold for any day (the board's three quest cards, the slider,
 * the clue grid), but a re-capture can still change what is on screen: after one, open every new file and check its
 * alt in all three languages, and rewrite any that no longer matches. That is why capturing needs --recapture: without
 * it the script refuses to overwrite the committed captures.
 *
 * Sources
 *   QuestDay  https://playquestday.com (/es and /), the day's board and its three quests, opened but never played
 *             (no guess is sent: the day's counters stay as they are). The how-to-play dialog is closed first.
 *   SakurAI   https://www.getsakurai.com (/es/ and /): the product's own widget, live on the landing, after a real
 *             question each (dark and light themes), and the "look" card of its tour of the dashboard.
 *   Rally Voley  the app's own static build (its `npm run build` output; pass its folder as RALLY_OUT), served
 *             locally. Its built-in sample ("Ver un partido de ejemplo": Equipo de ejemplo vs Rival de ejemplo): the
 *             report's summary, rotations and points tabs, and the court mid-set (the same sample match, its
 *             events cut after the first set's 23rd point, as the app shows it while you score).
 *
 * Viewports: phone 390 x 844 (touch, mobile), desktop 1440 x 900, both at deviceScaleFactor 2 (SakurAI at 3), reduced
 * motion except where the product has to answer or settle (SakurAI's widget and tour). Raw PNGs go to
 * assets/raw-cases/ (git-ignored); the published files to public/cases/<slug>/.
 *
 * Never imported by src/ and never run by npm test or CI (it needs the network and a local Rally Voley build).
 */
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { CASE_SHOTS, PRODUCT_SLUGS, shotSrc, type CaseShot, type ProductSlug, type ShotLocale } from '../src/content/caseShots';

const RAW = path.resolve('assets/raw-cases');
const PUB = path.resolve('public');
const SERVE = path.resolve('node_modules/.bin/serve');
const RALLY_PORT = 4199;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 } as const;

const args = process.argv.slice(2);
const optimizeOnly = args.includes('--optimize');
const recapture = args.includes('--recapture');
const only = args.filter((a) => !a.startsWith('--')) as ProductSlug[];
for (const slug of only) if (!PRODUCT_SLUGS.includes(slug)) throw new Error(`Unknown product "${slug}" (${PRODUCT_SLUGS.join(', ')})`);
const targets = only.length ? only : [...PRODUCT_SLUGS];

if (!optimizeOnly && !recapture) {
  console.error(
    'Refusing to capture: the committed captures are described word for word by their alts (messages caseStudies.*.shots).\n' +
      'Run with --recapture to replace them, then check every new file against its alt in es, ca and en; or --optimize to re-encode.',
  );
  process.exit(1);
}

const rawPath = (slug: ProductSlug, id: string, locale: ShotLocale | null) => path.join(RAW, slug, `${id}${locale ? `.${locale}` : ''}.png`);

async function save(page: Page, slug: ProductSlug, id: string, locale: ShotLocale | null, clip?: { x: number; y: number; width: number; height: number }) {
  await mkdir(path.join(RAW, slug), { recursive: true });
  await page.screenshot({ path: rawPath(slug, id, locale), clip, animations: 'disabled', caret: 'hide' });
  console.log(`  ${slug}/${id}${locale ? `.${locale}` : ''}`);
}

async function open(page: Page, url: string) {
  const response = await page.goto(url, { waitUntil: 'networkidle' });
  if (!response?.ok()) throw new Error(`${url} answered ${response?.status() ?? 'nothing'}`);
}

// ── QuestDay ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function questday(browser: Browser) {
  for (const locale of ['es', 'en'] as const) {
    // English has no prefix; the quests' routes are the same in both languages
    const base = locale === 'es' ? 'https://playquestday.com/es' : 'https://playquestday.com';
    for (const device of ['desktop', 'phone'] as const) {
      const ctx = await browser.newContext({ ...(device === 'phone' ? PHONE : DESKTOP), reducedMotion: 'reduce', locale: locale === 'es' ? 'es-ES' : 'en-GB' });
      const page = await ctx.newPage();
      await open(page, base);
      await page.waitForTimeout(1200);
      // the first visit opens "how to play": close it with its own button ("¡A jugar!" / "Let's play")
      const dialog = page.getByRole('dialog');
      if (await dialog.count()) await dialog.getByRole('button', { name: /jugar|play/i }).click();
      await page.waitForTimeout(800);
      if (device === 'desktop') {
        // the column the site lives in, from its header to under the third card
        await save(page, 'questday', 'board-desktop', locale, { x: 420, y: 0, width: 600, height: 712 });
      } else {
        for (const [id, route] of [['percent-phone', 'percent'], ['revela-phone', 'revela'], ['emoji-phone', 'emoji']] as const) {
          await open(page, `${base}/${route}`);
          await page.waitForTimeout(1200);
          await save(page, 'questday', id, locale);
        }
      }
      await ctx.close();
    }
  }
}

// ── SakurAI ────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The owner's own widget, live on his landing (2026-12-09: "pon 2 imágenes del widget"): it is opened and asked two
 * real questions (two of the ten a visitor of the landing may ask), and its panel is captured after each answer, the
 * first in its dark theme, the second in its light one. Then the "look" card of the landing's tour of the dashboard.
 * The answers are the product's own, so they change from one capture to the next: read them before trusting an alt.
 * The conversation is captured once, in Spanish (on the English landing the agent answered an English question in
 * Spanish, 2026-12-09: not a capture to show); the card in both languages.
 */
const SAKURAI_ASKS = ['¿Cómo se instala en mi web?', '¿En qué idiomas responde?'] as const;

async function sakurai(browser: Browser) {
  for (const locale of ['es', 'en'] as const) {
    const url = locale === 'es' ? 'https://www.getsakurai.com/es/' : 'https://www.getsakurai.com/';
    // at 3x: the widget's panel is 380 px wide and the card 560, and both are shown large
    const ctx = await browser.newContext({ ...DESKTOP, deviceScaleFactor: 3, locale: locale === 'es' ? 'es-ES' : 'en-GB' });
    const page = await ctx.newPage();
    await open(page, url);
    await page.waitForTimeout(2500);
    // the language hint, if any, is removed so it never sits over a capture
    await page.evaluate(() => document.querySelectorAll('#lang-nudge, [class*=lang-hint], [class*=lang-toast], [class*=lang-banner]').forEach((el) => el.remove()));

    // the tour's second card, "look": the agent's name, colour, avatar and position, as the dashboard sets them
    const deck = page.locator('#deck-stage');
    await deck.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    await page.locator('#deck-controls button').nth(1).click({ force: true });
    await page.waitForTimeout(3500);
    const card = await deck.locator('.deck-card').nth(1).boundingBox();
    if (!card) throw new Error('SakurAI: the tour card is not there');
    await save(page, 'sakurai', 'look-card', locale, { x: Math.round(card.x), y: Math.round(card.y), width: 560, height: 414 });
    if (locale !== 'es') {
      await ctx.close();
      continue;
    }

    // the widget itself
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.querySelector('ai-chat-widget')!.shadowRoot!.querySelector<HTMLElement>('button.fab')!.click());
    const panel = page.locator('ai-chat-widget .chat-panel');
    await panel.waitFor();
    await page.waitForTimeout(1200);
    const ask = async (question: string, n: number) => {
      await page.locator('ai-chat-widget input.chat-input').fill(question);
      await page.locator('ai-chat-widget button.send-btn').click();
      // the answer is in when the widget's own counter says so, and its text has stopped growing
      await page.waitForFunction((count) => document.querySelector('ai-chat-widget')!.shadowRoot!.textContent!.includes(`${count}/10`), n, { timeout: 60_000 });
      let last = '';
      for (let same = 0; same < 4; ) {
        await page.waitForTimeout(500);
        const text = await page.evaluate(() => document.querySelector('ai-chat-widget')!.shadowRoot!.textContent!);
        same = text === last ? same + 1 : 0;
        last = text;
      }
      // the question at the top of the conversation, its answer under it
      await page.evaluate((q) => {
        const root = document.querySelector('ai-chat-widget')!.shadowRoot!;
        const scroller = [...root.querySelectorAll<HTMLElement>('*')].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 4);
        const asked = [...root.querySelectorAll<HTMLElement>('*')].filter((el) => el.children.length === 0 && el.textContent!.trim() === q).pop();
        if (!scroller || !asked) return;
        scroller.style.scrollBehavior = 'auto';
        scroller.scrollTop += asked.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
      }, question);
      await page.waitForTimeout(500);
    };
    const shoot = async (id: string) => {
      const box = await panel.boundingBox();
      if (!box) throw new Error('SakurAI: the widget is not open');
      await save(page, 'sakurai', id, null, { x: Math.round(box.x), y: Math.round(box.y), width: 380, height: 550 });
    };
    await ask(SAKURAI_ASKS[0], 1);
    await shoot('widget-dark');
    await ask(SAKURAI_ASKS[1], 2);
    // (its own theme button, the first in its header)
    await page.evaluate(() => document.querySelector('ai-chat-widget')!.shadowRoot!.querySelector<HTMLElement>('.header-btn')!.click());
    await page.waitForTimeout(900);
    await shoot('widget-light');
    await ctx.close();
  }
}

// ── Rally Voley ────────────────────────────────────────────────────────────────────────────────────────────────────
async function openSample(ctx: BrowserContext) {
  const page = await ctx.newPage();
  await open(page, `http://localhost:${RALLY_PORT}/`);
  await page.getByTestId('demo-btn').click();
  await page.waitForURL(/informe/);
  await page.waitForTimeout(1200);
  return page;
}

async function waitForServer(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not answer within ${timeoutMs / 1000} s`);
}

async function rallyVoley(browser: Browser) {
  const rallyOut = process.env.RALLY_OUT;
  if (!rallyOut || !existsSync(path.join(rallyOut, 'index.html'))) {
    throw new Error('Set RALLY_OUT to the folder of Rally Voley\'s static build (its `npm run build` output)');
  }
  // the serve binary itself (not npx), in its own process group: stopping the group stops the server
  const server = spawn(SERVE, [rallyOut, '-l', String(RALLY_PORT), '--no-clipboard'], { stdio: 'ignore', detached: true });
  const stop = () => {
    if (server.pid && server.exitCode === null) process.kill(-server.pid, 'SIGTERM');
  };
  try {
    await waitForServer(`http://localhost:${RALLY_PORT}/`);
    const settings = { reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'es-ES' } as const;

    const desk = await browser.newContext({ ...DESKTOP, ...settings });
    const report = await openSample(desk);
    // (the raw runs taller than the published shot: CASE_SHOTS' height is where it ends, on a card's edge)
    await save(report, 'rally-voley', 'report-desktop', null, { x: 400, y: 0, width: 640, height: 820 });
    await desk.close();

    const ctx = await browser.newContext({ ...PHONE, ...settings });
    const page = await openSample(ctx);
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
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error ?? new Error('the court transaction was aborted'));
            const store = tx.objectStore('matches');
            const all = store.getAll();
            all.onerror = () => reject(all.error);
            all.onsuccess = () => {
              try {
                const sample = all.result.find((m: { demo?: boolean }) => m.demo);
                if (!sample) throw new Error('no sample match in the app');
                let points = 0;
                const cut = sample.events.findIndex((e: { type: string }) => e.type === 'point' && ++points === 23);
                if (cut < 0) throw new Error('the sample match has fewer than 23 points');
                const id = 'case-court';
                store.put({ ...sample, id, status: 'in_progress', events: sample.events.slice(0, cut + 1) });
                tx.oncomplete = () => resolve(id);
              } catch (error) {
                tx.abort();
                reject(error);
              }
            };
          };
        }),
    );
    await open(page, `http://localhost:${RALLY_PORT}/partido/?id=${courtId}`);
    await page.getByTestId('court-view').waitFor();
    await page.waitForTimeout(900);
    await save(page, 'rally-voley', 'court-phone', null);
    await ctx.close();
  } finally {
    stop();
  }
}

// ── Optimise ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function optimize(slug: ProductSlug) {
  const { hero, body } = CASE_SHOTS[slug];
  for (const shot of [hero.back, hero.front, ...body] as CaseShot[]) {
    for (const locale of shot.localized ? (['es', 'en'] as const) : [null]) {
      const src = rawPath(slug, shot.crop?.from ?? shot.id, locale);
      if (!existsSync(src)) throw new Error(`No raw capture at ${path.relative(process.cwd(), src)}`);
      await mkdir(path.join(PUB, 'cases', slug), { recursive: true });
      // a crop of another capture: its region of the raw, in the raw's own pixels
      let raw = sharp(src);
      if (shot.crop) {
        const { width: W = 0, height: H = 0 } = await sharp(src).metadata();
        const c = shot.crop;
        raw = sharp(await sharp(src).extract({ left: Math.round(c.x * W), top: Math.round(c.y * H), width: Math.min(W - Math.round(c.x * W), Math.round(c.w * W)), height: Math.min(H - Math.round(c.y * H), Math.round(c.h * H)) }).toBuffer());
      }
      for (const width of shot.widths) {
        const height = Math.round((width * shot.height) / shot.width);
        const resized = raw.clone().resize(width, height, { fit: 'cover', position: 'top' });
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
  console.log('Captured. Now check every new file against its alt (messages caseStudies.*.shots) in es, ca and en.');
}
for (const slug of targets) {
  console.log(`Optimising ${slug}…`);
  await optimize(slug);
}
