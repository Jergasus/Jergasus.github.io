import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { routing } from '@/i18n/routing';

/*
 * The renders that still ship from public/stage/stills/ (review 6a, minor 1): a client case page's hero (CasePage.tsx,
 * two widths in AVIF and WebP) and the Open Graph card's source (scripts/generate-og.ts, one per locale). They are
 * kept as files (no script renders them any more): this keeps them present, within budget, and alone in the folder.
 */
const DIR = resolve(process.cwd(), 'public/stage/stills');
const MAX_BYTES = 122_880;

const caseFiles = projects
  .filter((p) => p.kind === 'business' && p.hasCaseStudy)
  .flatMap((p) => ['', '-600'].flatMap((w) => ['avif', 'webp'].map((ext) => `${p.slug}${w}.${ext}`)));
const ogFiles = routing.locales.map((l) => `hero.${l}.webp`);

describe('the stills the case pages and the OG card use', () => {
  it('every one is there, within its budget', () => {
    for (const f of [...caseFiles, ...ogFiles]) {
      const size = statSync(resolve(DIR, f), { throwIfNoEntry: false })?.size;
      expect(size, f).toBeGreaterThan(0);
      expect(size!, f).toBeLessThanOrEqual(MAX_BYTES);
    }
  });

  it('nothing else ships from the folder', () => {
    expect(readdirSync(DIR).sort()).toEqual([...caseFiles, ...ogFiles].sort());
  });
});
