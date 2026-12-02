// Ships the ink world (spec §8i; art/blender/ink_export.py → art/realtime/ink/data) into public/film/ink/,
// the files the app's film loads: data.json (placements, brush polylines, cameras), world.pk.glb and
// torii.pk.glb (meshopt), noren.webp (the noren atlas).
// It also writes their sizes into src/features/film/ink/sizes.ts: the loader's progress is by bytes.
//   node scripts/ink-assets.mjs [--from <dir>]
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--from');
const from = resolve(i >= 0 ? process.argv[i + 1] : join(root, 'art/realtime/ink/data'));
const out = join(root, 'public/film/ink');
mkdirSync(out, { recursive: true });
const files = ['data.json', 'world.pk.glb', 'torii.pk.glb', 'noren.webp'];
for (const f of files) copyFileSync(join(from, f), join(out, f));
const sizes = Object.fromEntries(files.map((f) => [f, statSync(join(out, f)).size]));
const ts = join(root, 'src/features/film/ink/sizes.ts');
const body = readFileSync(ts, 'utf8').replace(/export const INK_SIZES[^;]*;/, `export const INK_SIZES: Record<InkFile, number> = ${JSON.stringify(sizes, null, 2).replace(/"([^"]+)":/g, "'$1':")};`);
writeFileSync(ts, body);
console.log(`ink world → ${out}; sizes → ${ts}`);
