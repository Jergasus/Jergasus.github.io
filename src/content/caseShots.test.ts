import { statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { CASE_SHOTS, PRODUCT_SLUGS, allShotFiles, shotLocale, shotSrc, shotSrcSet } from './caseShots';
import { projects } from './projects';

const pub = (file: string) => path.join(process.cwd(), 'public', file);
// A phone screen at 720 px or a desktop crop at 1600 px: small enough for a case page, sharp enough at 2x.
const MAX_AVIF = 90 * 1024;
const MAX_WEBP = 150 * 1024;

describe('the product case captures', () => {
  it('cover exactly the three products', () => {
    const products = projects.filter((p) => p.kind === 'product').map((p) => p.slug);
    expect([...PRODUCT_SLUGS].sort()).toEqual(products.sort());
  });

  it('give every product a desktop view and a phone view for its hero', () => {
    for (const slug of PRODUCT_SLUGS) {
      expect(CASE_SHOTS[slug].hero.desktop.device, slug).toBe('desktop');
      expect(CASE_SHOTS[slug].hero.phone.device, slug).toBe('phone');
      expect(CASE_SHOTS[slug].body.length, slug).toBeGreaterThan(0);
    }
  });

  it('Rally Voley is Spanish-only, so its captures are too', () => {
    const { hero, body } = CASE_SHOTS['rally-voley'];
    for (const shot of [hero.desktop, hero.phone, ...body]) expect(shot.localized, shot.id).toBe(false);
  });

  it('a Catalan page shows the Spanish UI, an English page the English one', () => {
    const shot = CASE_SHOTS.questday.hero.phone;
    expect(shotLocale(shot, 'ca')).toBe('es');
    expect(shotLocale(shot, 'en')).toBe('en');
    expect(shotLocale(CASE_SHOTS['rally-voley'].hero.phone, 'en')).toBeNull();
    expect(shotSrc('questday', shot, 'en', 360, 'avif')).toBe('/cases/questday/percent-phone.en-360.avif');
    expect(shotSrcSet('rally-voley', CASE_SHOTS['rally-voley'].hero.phone, null, 'webp')).toBe(
      '/cases/rally-voley/court-phone-360.webp 360w, /cases/rally-voley/court-phone-720.webp 720w',
    );
  });

  it('every rendition is published, within budget, at its width and the capture’s ratio', async () => {
    for (const { file, width, shot } of allShotFiles()) {
      const size = statSync(pub(file), { throwIfNoEntry: false })?.size;
      expect(size, file).toBeGreaterThan(0);
      expect(size!, file).toBeLessThanOrEqual(file.endsWith('.avif') ? MAX_AVIF : MAX_WEBP);
      const meta = await sharp(pub(file)).metadata();
      expect(meta.width, file).toBe(width);
      expect(Math.abs(meta.height! / meta.width! - shot.height / shot.width), file).toBeLessThan(0.01);
    }
  });
});
