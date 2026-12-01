import { describe, expect, it } from 'vitest';
import { FEATURED } from '@/content/story';
import { NEXT_SHOP_X, SHOP_HALF, STREET, TILE, VARIANT_WIDTH, pavementTiles, streetSegment } from './street';

describe('the beat-5 street segment', () => {
  it('stands the two featured shops in the data order, the first at the origin (the night shop)', () => {
    const shops = STREET.filter((s) => s.kind === 'featured');
    expect(shops.map((s) => s.slug)).toEqual(FEATURED.slice(0, 2));
    expect(shops[0].x).toBe(0);
    expect(shops[1].x).toBe(NEXT_SHOP_X);
    expect(NEXT_SHOP_X).toBeGreaterThan(8);
    expect(NEXT_SHOP_X).toBeLessThan(18);
  });

  it('is data: other featured cases give the same street with their names', () => {
    const swapped = streetSegment(['los-3-toboganes', 'le-tigre-cakes']);
    expect(swapped.filter((s) => s.kind === 'featured').map((s) => s.slug)).toEqual(['los-3-toboganes', 'le-tigre-cakes']);
    expect(swapped.map((s) => s.x)).toEqual(STREET.map((s) => s.x));
  });

  it('lines the shops up edge to edge, every anonymous shop a whole number of pavement tiles', () => {
    for (let i = 1; i < STREET.length; i++) {
      const a = STREET[i - 1];
      const b = STREET[i];
      expect(b.x - b.width / 2, `${i}`).toBeCloseTo(a.x + a.width / 2, 9);
    }
    for (const s of STREET) {
      if (s.kind === 'featured') expect(s.width).toBe(2 * SHOP_HALF);
      else {
        expect(s.width).toBe(VARIANT_WIDTH[s.variant]);
        expect(Math.abs(s.width / TILE - Math.round(s.width / TILE))).toBeLessThan(1e-9);
      }
    }
  });

  it('paves exactly the anonymous shops: no tile under a featured shop (its own plinth), none overlapping', () => {
    const tiles = pavementTiles(STREET);
    const covered = STREET.filter((s) => s.kind === 'variant').reduce((sum, s) => sum + s.width, 0);
    expect(tiles.length * TILE).toBeCloseTo(covered, 9);
    const sorted = [...tiles].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i] - sorted[i - 1]).toBeGreaterThanOrEqual(TILE - 1e-9);
    for (const shop of STREET.filter((s) => s.kind === 'featured')) {
      for (const x of tiles) expect(Math.abs(x - shop.x)).toBeGreaterThanOrEqual(SHOP_HALF + TILE / 2 - 1e-9);
    }
  });
});
