import { describe, expect, it } from 'vitest';
import { PHONE_MAX_WIDTH, livePlacement } from './livePlacement';

const DESK = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

describe('livePlacement (where the real site opens)', () => {
  it('fills the screen on a phone', () => {
    const at = livePlacement({ width: 390, height: 844 }, { x: 40, y: 50, width: 310, height: 670 }, PHONE);
    expect(at.mode).toBe('full');
    expect(at).toMatchObject({ x: 0, y: 0, width: 390, height: 844, scale: 1 });
    expect(livePlacement({ width: PHONE_MAX_WIDTH - 1, height: 500 }, null, DESK).mode).toBe('full');
  });

  it('sits exactly on the built page on a desktop, the site at its own size scaled to it', () => {
    const page = { x: 120, y: 90, width: 1200, height: 750 };
    const at = livePlacement({ width: 1440, height: 900 }, page, DESK);
    expect(at.mode).toBe('aligned');
    expect(at).toMatchObject(page);
    expect(at.scale).toBeCloseTo(1200 / 1440, 9);
  });

  it('a phone-shaped page on a wide portrait view aligns too, at the phone size', () => {
    const page = { x: 230, y: 80, width: 340, height: 736 };
    const at = livePlacement({ width: 800, height: 1000 }, page, PHONE);
    expect(at.mode).toBe('aligned');
    expect(at.scale).toBeCloseTo(340 / 390, 9);
  });

  it('centres a fitted frame when there is no page on screen (static tier, or the page is off the view)', () => {
    for (const page of [null, { x: -2000, y: 0, width: 1200, height: 750 }, { x: 0, y: 0, width: 0, height: 0 }]) {
      const at = livePlacement({ width: 1440, height: 900 }, page, DESK);
      expect(at.mode).toBe('centred');
      expect(at.width / at.height).toBeCloseTo(1440 / 900, 6);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.y).toBeGreaterThanOrEqual(0);
      expect(at.x + at.width).toBeLessThanOrEqual(1440);
      expect(at.y + at.height).toBeLessThanOrEqual(900);
      expect(at.x * 2 + at.width).toBeCloseTo(1440, 6);
      expect(at.scale).toBeCloseTo(at.width / 1440, 9);
    }
  });
});
