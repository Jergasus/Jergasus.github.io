// Ships the real-time plaza (art/realtime/plaza: plaza_rt.py's ./build, encoded by pack.sh) into
// public/film/plaza/, the way the app loads it (spec §8g, Task 4c):
//   plaza.json  what the hand-off frame needs: the cameras, the slots, the pond, its reflection cube,
//               the lantern glows, the plate's depth encoding (camera.json without the environment)
//   env.json    the pan environment: the far views, the impostor cards, the ground (loaded after the hand-off)
//   both tiers of every layer the app draws: KTX2 (Basis ETC1S) for the baked maps and the cards, AVIF for
//   the photographic layers, the meshopt GLBs and the depth grids
//   basis/      three's Basis transcoder, self-hosted (no third-party request), copied from node_modules so it
//               always matches the KTX2Loader it is bundled with (plaza.test.ts checks)
//
//   node scripts/plaza-assets.mjs [--from <build dir>]
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const from = resolve(arg('--from', join(root, 'art/realtime/plaza/build')));
const out = join(root, 'public/film/plaza');
if (!existsSync(join(from, 'camera.json'))) {
  console.error(`no plaza build in ${from} (run art/blender/plaza_rt.py and art/realtime/plaza/pack.sh first)`);
  process.exit(1);
}
mkdirSync(join(out, 'basis'), { recursive: true });

const meta = JSON.parse(readFileSync(join(from, 'camera.json'), 'utf8'));
const { far, impostors, env, ...rest } = meta;
const { ground, ...envRest } = env;
// The pond (drawn at the hand-off) needs the sun the impostor cards were lit by.
writeFileSync(join(out, 'plaza.json'), JSON.stringify({ ...rest, env: envRest, sun: impostors.sun }));
writeFileSync(join(out, 'env.json'), JSON.stringify({ far, impostors, ground }));

const files = [];
for (const l of ['mobile', 'desktop']) files.push(`plate.${l}.avif`, `depth.${l}.bin`);
for (const t of ['phone', 'desktop']) {
  for (const m of ['atlas', 'sheet', 'props', 'ring', 'pond']) files.push(`${m}.${t}.ktx2`);
  files.push(`pondenv.${t}.avif`, `ground.plaza.${t}.avif`, `ground.ring.${t}.avif`);
  for (const v of far.views) files.push(`far.${v.k}.${t}.avif`);
  impostors.types.forEach((_, i) => files.push(`imp.${i}.${t}.ktx2`));
}
for (const v of far.views) files.push(`far.${v.k}.bin`, `far.${v.k}.phone.bin`);
files.push('ground.ring.bin', 'stalls.glb', 'props.glb', 'ring.glb', 'pond.glb');

let bytes = 0;
for (const f of files) {
  copyFileSync(join(from, f), join(out, f));
  bytes += readFileSync(join(out, f)).length;
}
const basis = join(root, 'node_modules/three/examples/jsm/libs/basis');
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copyFileSync(join(basis, f), join(out, 'basis', f));
console.log(`${files.length} files, ${(bytes / 2 ** 20).toFixed(2)} MiB → ${out}`);
