import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const OG_MAX = 300 * 1024;

describe('share cards', () => {
  for (const locale of ['es', 'ca', 'en']) {
    const file = path.join(process.cwd(), 'public', 'og', `${locale}.png`);

    it(`${locale}: a 1200 x 630 PNG under 300 KB`, () => {
      expect(statSync(file).size).toBeLessThanOrEqual(OG_MAX);
      const png = readFileSync(file);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      // IHDR: width and height as big-endian uint32 at bytes 16 and 20.
      expect(png.readUInt32BE(16)).toBe(1200);
      expect(png.readUInt32BE(20)).toBe(630);
    });
  }

  it('npm run og regenerates them from scripts/generate-og.ts', () => {
    const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.og).toContain('scripts/generate-og.ts');
    expect(() => statSync(path.join(process.cwd(), 'scripts', 'generate-og.ts'))).not.toThrow();
  });
});
