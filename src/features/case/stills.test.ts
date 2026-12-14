import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';

/*
 * The renders that still ship from public/stage/stills/ (review 6a, minor 1): the Open Graph card's source
 * (scripts/generate-og.ts, one per locale). A client case page's hero was one too, until the owner asked for the
 * site's own captures there (2026-12-09). They are kept as files (no script renders them any more): this keeps them
 * present, within budget, and alone in the folder.
 */
const DIR = resolve(process.cwd(), 'public/stage/stills');
const MAX_BYTES = 122_880;

const ogFiles = routing.locales.map((l) => `hero.${l}.webp`);

describe('the stills the OG card uses', () => {
  it('every one is there, within its budget', () => {
    for (const f of ogFiles) {
      const size = statSync(resolve(DIR, f), { throwIfNoEntry: false })?.size;
      expect(size, f).toBeGreaterThan(0);
      expect(size!, f).toBeLessThanOrEqual(MAX_BYTES);
    }
  });

  it('nothing else ships from the folder', () => {
    expect(readdirSync(DIR).sort()).toEqual(ogFiles.sort());
  });
});
