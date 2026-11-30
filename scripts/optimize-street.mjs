/**
 * Compress the Blender street kit into public/street/street.glb.
 *
 * Run with: npm run street   (invokes: node scripts/optimize-street.mjs)
 *
 *   1. Blender: blender --background --python art/blender/build_street.py
 *      writes art/blender/out/street.raw.glb (gitignored)
 *   2. This script: meshopt-compresses it into public/street/street.glb
 *
 * Why not `gltf-transform optimize --compress meshopt`: its quantize step
 * stores positions as normalised integers and moves the dequantization
 * scale/offset onto every mesh node, and its prune step drops the empty
 * `anchor_*` nodes. The scene code instances `node.geometry` directly and
 * reads the anchors, so here positions stay float32 (only colours and UVs
 * are quantized), node transforms stay identity, and leaf nodes are kept.
 * src/features/street/assets.test.ts guards all of this.
 */
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const [input = 'art/blender/out/street.raw.glb', output = 'public/street/street.glb'] = process.argv.slice(2);
const QUANTIZED = /^(COLOR|TEXCOORD)(_\d+)?$/;

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const doc = await io.read(input);
await doc.transform(
  dedup(),
  prune({ keepLeaves: true, keepAttributes: true }),
  weld(),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  quantize({ pattern: QUANTIZED, patternTargets: QUANTIZED }),
);
// The meshopt FILTER encoder writes normals as octahedral int8, which is only
// valid glTF with KHR_mesh_quantization declared.
doc.createExtension(KHRMeshQuantization).setRequired(true);
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(output, doc);
console.log(`${input} -> ${output}`);
