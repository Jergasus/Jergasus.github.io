import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BEATS } from '@/content/story';
import { STILLS, STILL_CROPS, STILLS_BASE, stillFile, stillSrcSet } from './stills';

const DIR = join(process.cwd(), 'public', STILLS_BASE);

describe('the calm page\'s stills (scripts/capture-stills.ts)', () => {
  it('one per beat of the journey, in its order, each at a progress inside its beat', () => {
    expect(STILLS.map((s) => s.id)).toEqual(['foot', 'climb', 'clouds', 'descent', 'hub']);
    for (const still of STILLS) {
      const beat = BEATS.find((b) => b.id === still.id)!;
      expect(still.p, still.id).toBeGreaterThanOrEqual(beat.from);
      expect(still.p, still.id).toBeLessThanOrEqual(beat.to);
    }
  });

  it('every width of every crop is in public/, in AVIF and WebP, within its budget', () => {
    for (const still of STILLS) {
      for (const crop of [still.wide, still.phone]) {
        for (const width of STILL_CROPS[crop].widths) {
          for (const ext of ['avif', 'webp'] as const) {
            const file = join(DIR, stillFile(still.id, crop, width, ext));
            expect(existsSync(file), file).toBe(true);
            expect(statSync(file).size, file).toBeLessThanOrEqual(width <= 640 ? 60_000 : width <= 1000 ? 110_000 : width <= 1700 ? 200_000 : 300_000);
          }
        }
      }
    }
  });

  it('nothing else in the folder (a still dropped from the list leaves no file behind)', () => {
    const listed = new Set(
      STILLS.flatMap((s) => [s.wide, s.phone].flatMap((crop) => STILL_CROPS[crop].widths.flatMap((w) => (['avif', 'webp'] as const).map((e) => stillFile(s.id, crop, w, e))))),
    );
    expect(readdirSync(DIR).filter((f) => !listed.has(f))).toEqual([]);
  });

  it('a srcset lists every width of the crop', () => {
    expect(stillSrcSet('hub', 'tall', 'avif')).toBe('/film/stills/hub.tall-600.avif 600w, /film/stills/hub.tall-900.avif 900w');
  });
});
