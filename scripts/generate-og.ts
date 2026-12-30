/**
 * What a shared link shows (Open Graph, 1200 x 630), one per language, into public/og/: the title of the page itself,
 * the tree with his name and his line.
 *
 *   npm run build && npm run og      it photographs the page that is in out/, so build it first
 *
 * Run it again when the title, the line or the tree change, and look at the pictures before committing them. Not run in
 * CI nor by `npm test`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { HOME, routing } from '../src/i18n/routing';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.avif': 'image/avif', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.png': 'image/png', '.ico': 'image/x-icon' };
const MAX_BYTES = 300 * 1024;
/** Only what a small picture can carry: his name and his line, larger. */
const CARD = `.titulo nav, .idiomas, .pista, .cuenta { display: none !important; }
.titulo { bottom: 62px !important; left: 64px !important; } h1 { font-size: 124px !important; } .frase { font-size: 30px !important; line-height: 1.3 !important; max-width: 30rem !important; margin-top: 14px !important; }`;

await mkdir('public/og', { recursive: true });
const browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
try {
  for (const locale of routing.locales) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
    await page.route('http://site.test/**', (r) => {
      const { pathname } = new URL(r.request().url()), file = join('out', pathname.endsWith('/') ? `${pathname}index.html` : pathname);
      return existsSync(file) ? r.fulfill({ contentType: TYPES[extname(file)], body: readFileSync(file) }) : r.fulfill({ status: 404 });
    });
    await page.goto(`http://site.test${HOME[locale]}`);
    await page.addStyleTag({ content: CARD });
    await page.waitForFunction(() => document.body.classList.contains('viva'));
    await page.waitForTimeout(7000); // the entrance, and the petals already in the air
    const jpg = await sharp(await page.screenshot()).resize(1200, 630).jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    if (jpg.length > MAX_BYTES) throw new Error(`${locale}.jpg weighs ${(jpg.length / 1024).toFixed(0)} kB, over ${MAX_BYTES / 1024}`);
    await writeFile(`public/og/${locale}.jpg`, jpg);
    console.log(`public/og/${locale}.jpg  ${(jpg.length / 1024).toFixed(0)} kB`);
    await page.close();
  }
} finally {
  await browser.close();
}
