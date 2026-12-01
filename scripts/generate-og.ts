/**
 * The share cards (Open Graph, 1200 x 630): one per locale, into public/og/.
 *
 * Run with: npm run og   (tsx scripts/generate-og.ts)
 *
 * Each card is a small HTML page rendered by Playwright: the locale's hero
 * still (public/stage/stills/hero.{locale}.webp, the shop at night) on the
 * navy backdrop, his name, the kicker and the localized headline, set in the
 * site's own fonts. Fonts and still are inlined as data URIs, so the render
 * makes no request at all. Case pages reuse the locale's card.
 *
 * The PNG is palette-quantised to stay under 300 KB (the share crawlers' budget).
 *
 * Never imported by src/ and not run in CI or `npm test`.
 */
import { readFileSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { SITE_NAME, SITE_URL } from '../src/content/site';
import { routing } from '../src/i18n/routing';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public', 'og');
const MAX_BYTES = 300 * 1024;

const dataUri = (file: string, mime: string) =>
  `data:${mime};base64,${readFileSync(path.join(ROOT, file)).toString('base64')}`;

const fonts = {
  display: dataUri('src/design/fonts/schibsted-grotesk-800-latin.woff2', 'font/woff2'),
  text: dataUri('src/design/fonts/atkinson-hyperlegible-next-latin.woff2', 'font/woff2'),
  mono: dataUri('src/design/fonts/geist-mono-500-latin.woff2', 'font/woff2'),
};

type Hero = { kicker: string; statement: string };

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** "Tu negocio, <hi>abierto</hi> también…" becomes markup with the one word lit. */
const statementHtml = (statement: string) =>
  statement
    .split(/(<hi>.*?<\/hi>)/)
    .map((part) => (part.startsWith('<hi>') ? `<em>${escapeHtml(part.slice(4, -5))}</em>` : escapeHtml(part)))
    .join('');

function cardHtml(locale: string, hero: Hero): string {
  // The kicker reads "Jesús García · Webs para negocios": the name is set apart, the rest is the kicker.
  const kicker = hero.kicker.split(' · ').slice(1).join(' · ');
  const still = dataUri(`public/stage/stills/hero.${locale}.webp`, 'image/webp');
  return `<!doctype html>
<html lang="${locale}">
<meta charset="utf-8">
<style>
  @font-face { font-family: Display; font-weight: 800; src: url(${fonts.display}) format('woff2'); }
  @font-face { font-family: Text; font-weight: 400 700; src: url(${fonts.text}) format('woff2'); }
  @font-face { font-family: Mono; font-weight: 500; src: url(${fonts.mono}) format('woff2'); }
  * { box-sizing: border-box; margin: 0; }
  html { background: #0e1a3d; }
  body {
    width: 1200px; height: 630px; overflow: hidden; position: relative;
    background: #0e1a3d url(${still}) 50% 38% / cover no-repeat;
    color: #f5f2ec; font-family: Text, system-ui, sans-serif;
  }
  /* Quiet the still's left side so the type sits on plain navy. */
  body::before {
    content: ""; position: absolute; inset: 0;
    background: linear-gradient(90deg, #0e1a3d 0%, #0e1a3d 34%, rgb(14 26 61 / 0.55) 52%, transparent 70%);
  }
  main {
    position: relative; height: 100%; padding: 64px 72px;
    display: flex; flex-direction: column; justify-content: space-between; width: 700px;
  }
  .name { font: 800 40px/1 Display; letter-spacing: -0.03em; }
  .kicker {
    margin-top: 14px; font: 500 20px/1.3 Mono; letter-spacing: 0.14em;
    text-transform: uppercase; color: #bcc3dc;
  }
  h1 { font: 800 76px/0.98 Display; letter-spacing: -0.04em; max-width: 560px; text-wrap: balance; }
  h1 em { font-style: normal; color: #ffb25e; }
  .url { font: 500 20px/1 Mono; letter-spacing: 0.08em; color: #bcc3dc; }
</style>
<body>
  <main>
    <div><p class="name">${escapeHtml(SITE_NAME)}</p><p class="kicker">${escapeHtml(kicker)}</p></div>
    <h1>${statementHtml(hero.statement)}</h1>
    <p class="url">${escapeHtml(new URL(SITE_URL).host)}</p>
  </main>
</body>
</html>`;
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  for (const locale of routing.locales) {
    const messages = JSON.parse(readFileSync(path.join(ROOT, 'messages', `${locale}.json`), 'utf8')) as {
      showcase: { hero: Hero };
    };
    await page.setContent(cardHtml(locale, messages.showcase.hero));
    await page.evaluate(() => document.fonts.ready);
    const shot = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1200, height: 630 } });
    const png = await sharp(shot).png({ palette: true, quality: 85, colours: 160, dither: 0.8, effort: 10 }).toBuffer();
    const file = path.join(OUT, `${locale}.png`);
    await writeFile(file, png);
    const size = statSync(file).size;
    console.log(`${locale}.png  ${(size / 1024).toFixed(0)} KB`);
    if (size > MAX_BYTES) {
      console.error(`  too big: over ${MAX_BYTES / 1024} KB`);
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
