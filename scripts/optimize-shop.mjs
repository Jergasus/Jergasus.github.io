/**
 * Compress a Blender kit into public/: the shop (public/shop/) or the street
 * (`npm run street`: art/blender/out/street/street.raw.glb -> public/street/).
 *
 * Run with: npm run shop   (invokes: node scripts/optimize-shop.mjs)
 *
 *   1. Blender (headless): Blender -b --python art/blender/build_shop.py
 *      writes art/blender/out/shop.raw.glb and art/blender/out/lightmap-0.png
 *      (both gitignored)
 *   2. This script: meshopt-compresses the GLB into public/shop/shop.glb and
 *      turns the lightmap into public/shop/lightmap-0.webp.
 *
 * Why not `gltf-transform optimize --compress meshopt`: its quantize step
 * stores positions as normalised integers and moves the dequantization
 * scale/offset onto every mesh node, which would break the identity
 * transforms and the door / shutter pivots the scene code animates. Here
 * positions stay float32 and only colours and UVs are quantized; UVs at 16
 * bits, because 8-bit TEXCOORD_1 would step every 8 texels across a 2048
 * lightmap. src/features/stage/assets.test.ts guards all of this.
 */
import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [input = 'art/blender/out/shop.raw.glb', outDir = 'public/shop'] = process.argv.slice(2);
const QUANTIZED = /^(COLOR|TEXCOORD)(_\d+)?$/;
/** Lossy is fine for a smooth lightmap; q85 keeps the AO creases clean. */
const WEBP_QUALITY = 85;

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const doc = await io.read(input);
await doc.transform(
  dedup({ keepUniqueNames: true }),
  prune({ keepLeaves: true, keepAttributes: true }),
  weld(),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ pattern: QUANTIZED, patternTargets: QUANTIZED, quantizeTexcoord: 16, quantizeColor: 8 }),
);
// The meshopt FILTER encoder writes normals as octahedral int8, which is only
// valid glTF with KHR_mesh_quantization declared.
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
const glb = join(outDir, basename(input).replace(/\.raw\.glb$/, '.glb'));
await io.write(glb, doc);
console.log(`${input} -> ${glb}`);

const rawDir = join(input, '..');
for (const png of readdirSync(rawDir).filter((f) => /^lightmap-.*\.png$/.test(f))) {
  const webp = join(outDir, basename(png, '.png') + '.webp');
  const info = await sharp(join(rawDir, png)).removeAlpha().webp({ quality: WEBP_QUALITY, effort: 6 }).toFile(webp);
  console.log(`${png} -> ${webp} (${info.width}x${info.height}, ${info.size} B)`);
}
