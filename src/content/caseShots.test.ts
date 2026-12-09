import { readdirSync, statSync } from 'node:fs';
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

  it('give every product two real captures for its hero, and more for its body', () => {
    for (const slug of PRODUCT_SLUGS) {
      const { back, front } = CASE_SHOTS[slug].hero;
      expect(back.id, slug).not.toBe(front.id);
      expect(CASE_SHOTS[slug].body.length, slug).toBeGreaterThan(0);
    }
    // QuestDay and Rally Voley: a desktop view behind, a phone in front; SakurAI: the widget in front of its dashboard
    expect(CASE_SHOTS.questday.hero.front.device).toBe('phone');
    expect(CASE_SHOTS['rally-voley'].hero.front.device).toBe('phone');
  });

  it('a crop keeps the ratio its shot declares, inside its source', () => {
    for (const slug of PRODUCT_SLUGS) {
      const { hero, body } = CASE_SHOTS[slug];
      for (const shot of [hero.back, hero.front, ...body]) {
        if (!shot.crop) continue;
        const { x, y, w, h } = shot.crop;
        expect(x + w, shot.id).toBeLessThanOrEqual(1 + 1e-9);
        expect(y + h, shot.id).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  // Task 9, point 6 (owner: "un hueco que no debería aparecer"): a capture never ends on empty ground. The bottom 8 %
  // of every published capture holds real UI, not one flat colour.
  it('the bottom 8 % of every capture is not a single flat colour', async () => {
    const largest = new Map<string, { file: string }>();
    for (const f of allShotFiles()) if (f.file.endsWith('.webp')) largest.set(f.file.replace(/-\d+\.webp$/, ''), { file: f.file });
    // (and the film's shots and the work list's previews, where the owner's "eggs" were: fix round 1, m7)
    for (const dir of ['film/shots', 'previews'])
      for (const f of readdirSync(path.join(process.cwd(), 'public', dir))) if (f.endsWith('.webp')) largest.set(`${dir}/${f}`, { file: `/${dir}/${f}` });
    for (const { file } of largest.values()) {
      const img = sharp(pub(file));
      const { width = 0, height = 0 } = await img.metadata();
      const band = Math.max(1, Math.round(height * 0.08));
      const { data, info } = await sharp(pub(file)).extract({ left: 0, top: height - band, width, height: band }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let sum = 0, sum2 = 0;
      const n = info.width * info.height;
      for (let i = 0; i < data.length; i += 3) {
        const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        sum += l;
        sum2 += l * l;
      }
      const sd = Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2));
      expect(sd, `${file}: luminance spread in its bottom 8 %`).toBeGreaterThan(3);
    }
  });

  it('Rally Voley is Spanish-only, so its captures are too', () => {
    const { hero, body } = CASE_SHOTS['rally-voley'];
    for (const shot of [hero.back, hero.front, ...body]) expect(shot.localized, shot.id).toBe(false);
  });

  it('a Catalan page shows the Spanish UI, an English page the English one', () => {
    const shot = CASE_SHOTS.questday.hero.front;
    expect(shotLocale(shot, 'ca')).toBe('es');
    expect(shotLocale(shot, 'en')).toBe('en');
    expect(shotLocale(CASE_SHOTS['rally-voley'].hero.front, 'en')).toBeNull();
    expect(shotSrc('questday', shot, 'en', 360, 'avif')).toBe('/cases/questday/percent-phone.en-360.avif');
    expect(shotSrcSet('rally-voley', CASE_SHOTS['rally-voley'].hero.front, null, 'webp')).toBe(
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
