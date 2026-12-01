/**
 * The static tier's stills (spec §7): the Blender renders of the real kit, one
 * per beat, in AVIF and WebP, into public/stage/stills/.
 *
 * Run with: npm run stills   (npx tsx scripts/render-stills.ts [beat-id ...])
 *
 * Needs Blender (headless) at /Applications/Blender.app, and public/shop/ (the
 * script's render mode reads the kit's K from it). Per still it:
 *   1. exports src/content/dressings.ts as JSON and the display font (Schibsted
 *      Grotesk, from src/design/fonts) as a .ttf, both into art/blender/out/;
 *   2. renders with `art/blender/build_shop.py render` at 1600x1000 (landscape)
 *      or 900x1600 (the phone crop), the neutral sign in the locale's text where
 *      the neutral sign shows (hero, opening, process, contact);
 *   3. encodes AVIF q50 and WebP q72 with sharp at two widths for `srcset`,
 *      lowering the quality in steps until a file fits the budget.
 *
 * Names: `{id}[.{locale}][-m][-600].{avif,webp}`. `.{locale}` only where the
 * sign varies; `-m` is the portrait crop for phones; the 600 px file of each is
 * the small `srcset` candidate (the bare name is 1200 px landscape / 900 px portrait).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { DRESSINGS } from '../src/content/dressings';
import { routing } from '../src/i18n/routing';

const require = createRequire(import.meta.url);
// A dependency of subset-font (devDependency): decodes the woff2 so Blender can load the face.
const wawoff2 = require('wawoff2') as { decompress(input: Uint8Array): Promise<Uint8Array> };

const ROOT = resolve(import.meta.dirname, '..');
const BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender';
const OUT = resolve(ROOT, 'art/blender/out');
const STILLS = resolve(ROOT, 'public/stage/stills');
const MAX_BYTES = 122_880; // src/features/stage/assets.test.ts holds the same line
const SRC = { landscape: [1600, 1000], portrait: [900, 1600] } as const;
const WIDTHS = { landscape: [1200, 600], portrait: [900, 600] } as const;

interface Still {
  id: string;
  beat: number;
  /** Rendered once per locale (the neutral sign reads in it). */
  perLocale: boolean;
  /** Also rendered as the phone crop. */
  portrait: boolean;
}

/** The shop's beats; products has none (spec §8.1). */
const STILLS_LIST: Still[] = [
  { id: 'hero', beat: 1, perLocale: true, portrait: true },
  { id: 'opening', beat: 2, perLocale: true, portrait: false },
  { id: 'le-tigre-cakes', beat: 3, perLocale: false, portrait: true },
  { id: 'los-3-toboganes', beat: 4, perLocale: false, portrait: false },
  { id: 'process', beat: 5, perLocale: true, portrait: false },
  { id: 'contact', beat: 6, perLocale: true, portrait: true },
];

async function encode(png: string, name: string, width: number): Promise<string[]> {
  const lines: string[] = [];
  const resized = () => sharp(png).resize({ width, withoutEnlargement: true });
  for (const [ext, start] of [['avif', 50], ['webp', 72]] as const) {
    for (let q = start; q >= 20; q -= 4) {
      const file = resolve(STILLS, `${name}.${ext}`);
      const img = ext === 'avif' ? resized().avif({ quality: q, effort: 6 }) : resized().webp({ quality: q, effort: 6 });
      await img.toFile(file);
      const bytes = statSync(file).size;
      if (bytes <= MAX_BYTES) {
        lines.push(`${name}.${ext}  ${bytes} B  q${q}`);
        break;
      }
    }
  }
  return lines;
}

async function main() {
  const only = new Set(process.argv.slice(2));
  mkdirSync(OUT, { recursive: true });
  mkdirSync(STILLS, { recursive: true });
  const dressings = resolve(OUT, 'dressings.json');
  writeFileSync(dressings, JSON.stringify(DRESSINGS, null, 2));
  const font = resolve(OUT, 'schibsted-grotesk-800.ttf');
  const woff2 = readFileSync(resolve(ROOT, 'src/design/fonts/schibsted-grotesk-800-latin.woff2'));
  writeFileSync(font, await wawoff2.decompress(woff2));

  const report: string[] = [];
  for (const still of STILLS_LIST) {
    if (only.size && !only.has(still.id)) continue;
    const shapes = still.portrait ? (['landscape', 'portrait'] as const) : (['landscape'] as const);
    for (const locale of still.perLocale ? routing.locales : [null]) {
      for (const shape of shapes) {
        const [w, h] = SRC[shape];
        const base = `${still.id}${locale ? `.${locale}` : ''}${shape === 'portrait' ? '-m' : ''}`;
        const png = resolve(OUT, `still-${base}.png`);
        const args = ['-b', '--python', resolve(ROOT, 'art/blender/build_shop.py'), '--', 'render', `beat=${still.beat}`, `w=${w}`, `h=${h}`, `out=${png}`, `font=${font}`, `dressings=${dressings}`];
        if (locale) args.push(`sign=${DRESSINGS.neutral.sign.text[locale]}`);
        const t0 = Date.now();
        const run = spawnSync(BLENDER, args, { encoding: 'utf8' });
        const seconds = ((Date.now() - t0) / 1000).toFixed(1);
        if (run.status !== 0 || !/RENDERED/.test(run.stdout)) throw new Error(`Blender failed for ${base}:\n${run.stdout}\n${run.stderr}`);
        report.push(`render ${base}  ${w}x${h}  ${seconds}s`);
        for (const width of WIDTHS[shape]) {
          const name = width === WIDTHS[shape][0] ? base : `${base}-600`;
          report.push(...(await encode(png, name, width)));
        }
        rmSync(png);
      }
    }
  }
  console.log(report.join('\n'));
}

await main();
