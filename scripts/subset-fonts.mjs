// Builds the self-hosted woff2 subsets in src/design/fonts/ (dev time only).
//
//   node scripts/subset-fonts.mjs
//
// The sources come from the google/fonts repository (SIL OFL 1.1). They are
// downloaded once into assets/font-src/ (gitignored) and reused after that.
// The built site never requests a third party: next/font/local serves the
// subsets from the site's own origin.
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import subsetFont from 'subset-font';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..');
const SRC = join(ROOT, 'assets', 'font-src');
const OUT = join(ROOT, 'src', 'design', 'fonts');
const REPO = 'https://raw.githubusercontent.com/google/fonts/main/ofl';

// Basic Latin, Latin-1 (Spanish and Catalan: à è é í ï ò ó ú ü ç ñ, the
// middle dot of l·l), Ŀŀ, the curly quotes and apostrophe, the ellipsis and
// the arrows.
const LATIN = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x13f, 0x140],
  [0x152, 0x153],
  [0x2013, 0x2014],
  [0x2018, 0x201e],
  [0x2022, 0x2022],
  [0x2026, 0x2026],
  [0x2190, 0x2193],
];
const latinText = LATIN.flatMap(([from, to]) =>
  Array.from({ length: to - from + 1 }, (_, i) => String.fromCodePoint(from + i)),
).join('');

const FONTS = [
  {
    // Display: the statement headlines, names and headings. A tight, heavy
    // grotesk that holds its own next to the clay renders at 80-120 px.
    dir: 'schibstedgrotesk',
    file: 'SchibstedGrotesk[wght].ttf',
    out: 'schibsted-grotesk-800-latin.woff2',
    licence: 'OFL-schibsted-grotesk.txt',
    text: latinText,
    axes: { wght: 800 },
  },
  {
    // Text: everything people read.
    dir: 'atkinsonhyperlegiblenext',
    file: 'AtkinsonHyperlegibleNext[wght].ttf',
    out: 'atkinson-hyperlegible-next-latin.woff2',
    licence: 'OFL-atkinson-hyperlegible-next.txt',
    text: latinText,
    axes: { wght: { min: 400, max: 700 } },
  },
  {
    // Mono: the small kickers and the process numerals only, one weight.
    dir: 'geistmono',
    file: 'GeistMono[wght].ttf',
    out: 'geist-mono-500-latin.woff2',
    licence: 'OFL-geist-mono.txt',
    text: latinText,
    axes: { wght: 500 },
  },
  {
    // Serif: SakurAI's case page only (its landing's display face), one weight.
    // Loaded by that page alone (src/features/case/worlds.ts), never preloaded elsewhere.
    dir: 'cormorantgaramond',
    file: 'CormorantGaramond[wght].ttf',
    out: 'cormorant-garamond-600-latin.woff2',
    licence: 'OFL-cormorant-garamond.txt',
    text: latinText,
    axes: { wght: 600 },
  },
];

async function download(url, path) {
  if (existsSync(path)) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  console.log(`downloaded ${url}`);
}

await mkdir(OUT, { recursive: true });
for (const font of FONTS) {
  const source = join(SRC, font.dir, font.file);
  const licence = join(SRC, font.dir, 'OFL.txt');
  await download(`${REPO}/${font.dir}/${encodeURIComponent(font.file)}`, source);
  await download(`${REPO}/${font.dir}/OFL.txt`, licence);

  const subset = await subsetFont(await readFile(source), font.text, {
    targetFormat: 'woff2',
    ...(font.axes ? { variationAxes: font.axes } : {}),
  });
  await writeFile(join(OUT, font.out), subset);
  await copyFile(licence, join(OUT, font.licence));
  console.log(`${font.out}: ${((await stat(join(OUT, font.out))).size / 1024).toFixed(1)} KiB`);
}
