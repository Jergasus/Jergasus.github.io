/*
 * PLACEHOLDER journey frames (Task 4c-web1), until the art task's Cycles sequence lands. Writes the frame
 * contract exactly (sequence.ts): public/film/journey/{phone,desktop}/NNNN.avif + manifest.json, the hand-off
 * cameras from the plaza's numbers (plaza.ts, camera.json).
 *
 * With the look-dev stills (.playwright-mcp/torii-lookdev: the foot, the climb, the clouds, and the Cycles
 * plaza hand-off frame), the frames cross-fade between them, each in-between labelled "PLACEHOLDER": the poster
 * is the foot (its torii, the one the loader registers with) and the last frame is the Cycles hand-off frame,
 * so the hand-off can be checked against the real-time plaza. Without them (another machine), plain labelled
 * frames with the loader's torii drawn in vermilion; the manifest says which (`placeholder.source`).
 *
 * The real frames replace these: delete public/film/journey/ before merging them (it is git-ignored).
 *
 *   npx tsx scripts/journey-placeholder.ts [--if-missing] [--count 97] [--stills <dir>]
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { HANDOFF } from '../src/features/film/plaza';
import { TORII } from '../src/features/film/toriiOutline';
import type { Format, JourneyManifest } from '../src/features/film/sequence';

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
const stills = resolve(arg('--stills', join(root, '.playwright-mcp/torii-lookdev')));
const SIZE: Record<Format, [number, number]> = { phone: [585, 1266], desktop: [1440, 900] };
const STILL_W: Record<Format, number> = { phone: 390, desktop: 1440 };
/** The look-dev stills and where they sit on the journey (0..1): the foot, mid-climb, the clouds, the plaza. */
const KEYS = [
  { at: 0, file: (w: number) => `01-foot.${w}.png` },
  { at: 0.4, file: (w: number) => `02-climb.${w}.png` },
  { at: 0.62, file: (w: number) => `03-clouds.${w}.png` },
  { at: 1, file: (w: number) => `side-by-side/04-plaza.cycles.${w}.png` },
];
const haveStills = KEYS.every((k) => (['phone', 'desktop'] as Format[]).every((f) => existsSync(join(stills, k.file(STILL_W[f])))));

const label = (w: number, h: number, i: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${w / 2 - 150}" y="${h - 70}" width="300" height="44" rx="8" fill="rgba(0,0,0,.55)"/>` +
      `<text x="${w / 2}" y="${h - 40}" font-family="monospace" font-size="20" fill="#fff" text-anchor="middle">PLACEHOLDER ${String(i).padStart(4, '0')}</text></svg>`,
  );

/** A synthetic frame: a dusk-to-day gradient by position, the loader's torii in vermilion on the poster's place. */
function synthetic(format: Format, t: number): Buffer {
  const [w, h] = SIZE[format];
  const d = TORII[format];
  const sky = `hsl(${200 + 20 * t}, 45%, ${30 + 35 * t}%)`;
  const strokes = d.strokes.map((s) => `<path d="${s.d}" stroke="${s.red ? '#d4502a' : '#222'}" stroke-width="${format === 'phone' ? 26 : 30}" fill="none"/>`).join('');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${d.size[0]} ${d.size[1]}" preserveAspectRatio="xMidYMid slice">` +
      `<rect width="100%" height="100%" fill="${sky}"/><g opacity="${Math.max(0, 1 - 4 * t)}">${strokes}</g></svg>`,
  );
}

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
  const raws = haveStills ? await Promise.all(KEYS.map((k) => still(format, k.file(STILL_W[format])))) : [];
  for (let i = 0; i < COUNT; i++) {
    const t = i / (COUNT - 1);
    let img: Sharp;
    if (haveStills) {
      const k = Math.min(KEYS.findIndex((key) => key.at >= t), KEYS.length - 1);
      const b = Math.max(k, 1);
      const a = b - 1;
      const u = Math.min(Math.max((t - KEYS[a].at) / (KEYS[b].at - KEYS[a].at), 0), 1);
      const A = raws[a];
      const B = raws[b];
      const px = Buffer.alloc(A.length);
      for (let j = 0; j < A.length; j++) px[j] = Math.round(A[j] * (1 - u) + B[j] * u);
      img = sharp(px, { raw: { width: w, height: h, channels: 3 } });
    } else img = sharp(synthetic(format, t));
    // The poster and the hand-off frame stay clean (the loader registers with one, the real-time plaza matches the other).
    if (i > 0 && i < COUNT - 1) img = sharp(await img.png().toBuffer()).composite([{ input: label(w, h, i) }]);
    // The poster is the LCP: ≤ 60 KB (the art task's budget).
    const quality = i === 0 ? (format === 'phone' ? 42 : 30) : 50;
    await img.avif({ quality, effort: 4 }).toFile(join(out, format, `${String(i).padStart(4, '0')}.avif`));
  }
}

const pose = (layout: 'mobile' | 'desktop') => ({
  position: [...HANDOFF[layout].position] as [number, number, number],
  quaternion: lookQuaternion(HANDOFF[layout].position, HANDOFF[layout].target),
  fov: HANDOFF[layout].fov,
});
const manifest: JourneyManifest & { placeholder: { source: string } } = {
  version: 1,
  phone: { width: SIZE.phone[0], height: SIZE.phone[1], count: COUNT, poster: 'phone/0000.avif', keyStride: STRIDE },
  desktop: { width: SIZE.desktop[0], height: SIZE.desktop[1], count: COUNT, poster: 'desktop/0000.avif', keyStride: STRIDE },
  handoff: { phone: pose('mobile'), desktop: pose('desktop') },
  placeholder: { source: haveStills ? 'lookdev-stills' : 'synthetic' },
};
writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
console.log(`${COUNT} placeholder frames per format (${manifest.placeholder.source}) → ${out}`);
