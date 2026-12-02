/*
 * PLACEHOLDER journey frames (Task 4c-web1), until the art task's Cycles sequence lands. Writes the frame
 * contract exactly (sequence.ts): public/film/journey/{phone,desktop}/NNNN.avif + manifest.json, the hand-off
 * cameras from the plaza the app ships (public/film/plaza/plaza.json, Blender's camera.json).
 *
 * The frames cross-fade between the Task 4b look-dev stills (e2e/fixtures/lookdev, tracked: the foot, the
 * climb, the clouds, and the Cycles plaza hand-off frame), each in-between labelled "PLACEHOLDER". The poster
 * is the foot (the torii the loader registers with, measured by hand from it) and the last frame is the
 * Cycles hand-off frame, so the e2e checks the real-time plaza against a Cycles render, never against itself.
 *
 * The real frames replace these: delete public/film/journey/ before merging them (it is git-ignored).
 *
 *   npx tsx scripts/journey-placeholder.ts [--if-missing] [--count 97] [--stills <dir>]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { POSTER, type Format, type JourneyManifest } from '../src/features/film/sequence';

const root = resolve(import.meta.dirname, '..');
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const out = join(root, 'public/film/journey');
if (process.argv.includes('--if-missing') && existsSync(join(out, 'manifest.json'))) {
  console.log(`journey frames already in ${out}`);
  process.exit(0);
}
const COUNT = Number(arg('--count', '97'));
const STRIDE = 8;
const stills = resolve(arg('--stills', join(root, 'e2e/fixtures/lookdev')));
const SIZE: Record<Format, [number, number]> = { phone: [585, 1266], desktop: [1440, 900] };
const STILL_W: Record<Format, number> = { phone: 390, desktop: 1440 };
/** The look-dev stills and where they sit on the journey (0..1): the foot, mid-climb, the clouds, the plaza. */
const KEYS = [
  { at: 0, file: (w: number) => `01-foot.${w}.webp` },
  { at: 0.4, file: (w: number) => `02-climb.${w}.webp` },
  { at: 0.62, file: (w: number) => `03-clouds.${w}.webp` },
  { at: 1, file: (w: number) => `04-plaza.cycles.${w}.webp` },
];
for (const k of KEYS) {
  for (const f of ['phone', 'desktop'] as Format[]) {
    if (!existsSync(join(stills, k.file(STILL_W[f])))) throw new Error(`missing look-dev still ${join(stills, k.file(STILL_W[f]))}`);
  }
}

const label = (w: number, h: number, i: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${w / 2 - 150}" y="${h - 70}" width="300" height="44" rx="8" fill="rgba(0,0,0,.55)"/>` +
      `<text x="${w / 2}" y="${h - 40}" font-family="monospace" font-size="20" fill="#fff" text-anchor="middle">PLACEHOLDER ${String(i).padStart(4, '0')}</text></svg>`,
  );

async function still(format: Format, file: string): Promise<Buffer> {
  const [w, h] = SIZE[format];
  return sharp(join(stills, file)).resize(w, h, { fit: 'cover', kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
}

/** The quaternion of a camera at `position` looking at `target`, up +y (three's Object3D.lookAt for a camera). */
function lookQuaternion(position: readonly number[], target: readonly number[]): [number, number, number, number] {
  const m = new Matrix4().lookAt(new Vector3(...position), new Vector3(...target), new Vector3(0, 1, 0));
  const q = new Quaternion().setFromRotationMatrix(m);
  return [q.x, q.y, q.z, q.w];
}

rmSync(out, { recursive: true, force: true });
for (const format of ['phone', 'desktop'] as Format[]) {
  const [w, h] = SIZE[format];
  mkdirSync(join(out, format), { recursive: true });
  const raws = await Promise.all(KEYS.map((k) => still(format, k.file(STILL_W[format]))));
  for (let i = 0; i < COUNT; i++) {
    const t = i / (COUNT - 1);
    const k = Math.min(KEYS.findIndex((key) => key.at >= t), KEYS.length - 1);
    const b = Math.max(k, 1);
    const a = b - 1;
    const u = Math.min(Math.max((t - KEYS[a].at) / (KEYS[b].at - KEYS[a].at), 0), 1);
    const A = raws[a];
    const B = raws[b];
    const px = Buffer.alloc(A.length);
    for (let j = 0; j < A.length; j++) px[j] = Math.round(A[j] * (1 - u) + B[j] * u);
    let img: Sharp = sharp(px, { raw: { width: w, height: h, channels: 3 } });
    // The poster and the hand-off frame stay clean (the loader registers with one, the real-time plaza matches the other).
    if (i > 0 && i < COUNT - 1) img = sharp(await img.png().toBuffer()).composite([{ input: label(w, h, i) }]);
    // The poster is the LCP: ≤ 60 KB (the art task's budget).
    const quality = i === 0 ? (format === 'phone' ? 42 : 30) : 50;
    await img.avif({ quality, effort: 4 }).toFile(join(out, format, `${String(i).padStart(4, '0')}.avif`));
  }
}

// The hand-off cameras as the shipped plaza was baked for (its camera.json).
const plaza = JSON.parse(readFileSync(join(root, 'public/film/plaza/plaza.json'), 'utf8')) as {
  layouts: Record<'mobile' | 'desktop', { position: [number, number, number]; target: [number, number, number]; fov: number }>;
};
const pose = (layout: 'mobile' | 'desktop') => ({
  position: [...plaza.layouts[layout].position] as [number, number, number],
  quaternion: lookQuaternion(plaza.layouts[layout].position, plaza.layouts[layout].target),
  fov: plaza.layouts[layout].fov,
});
const manifest: JourneyManifest & { placeholder: { source: string } } = {
  version: 1,
  phone: { width: SIZE.phone[0], height: SIZE.phone[1], count: COUNT, poster: POSTER.phone, keyStride: STRIDE },
  desktop: { width: SIZE.desktop[0], height: SIZE.desktop[1], count: COUNT, poster: POSTER.desktop, keyStride: STRIDE },
  handoff: { phone: pose('mobile'), desktop: pose('desktop') },
  placeholder: { source: 'lookdev-stills' },
};
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${COUNT} placeholder frames per format (${manifest.placeholder.source}) → ${out}`);
