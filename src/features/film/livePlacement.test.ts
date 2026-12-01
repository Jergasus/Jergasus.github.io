import { describe, expect, it } from 'vitest';
import { BAR_MARGIN, PHONE_MAX_WIDTH, VOLVER_ROOM, livePlacement } from './livePlacement';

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

  it('covers the page exactly as drawn: the site lays out at its own width and the page height', () => {
    // A page drawn a little taller than the shot (perspective, a tall view): no band under the site.
    const page = { x: 200, y: 90, width: 420, height: 1000 };
    const at = livePlacement({ width: 820, height: 1180 }, page, PHONE);
    expect(at.mode).toBe('aligned');
    expect(at.layout.width).toBe(390);
    expect(at.layout.width * at.scale).toBeCloseTo(page.width, 9);
    expect(at.layout.height * at.scale).toBeCloseTo(page.height, 9);
  });

  it('goes full screen when the page sits too high for Volver above it', () => {
    const page = { x: 120, y: 40, width: 1200, height: 750 };
    expect(livePlacement({ width: 1440, height: 900 }, page, DESK).mode).toBe('full');
    expect(livePlacement({ width: 1440, height: 900 }, { ...page, y: VOLVER_ROOM }, DESK).mode).toBe('aligned');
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
      expect(at.layout).toEqual(DESK);
    }
  });

  it('keeps the close bar of an aligned page on the view, horizontally too', () => {
    const view = { width: 1440, height: 900 };
    const inside = livePlacement(view, { x: 120, y: 90, width: 1200, height: 750 }, DESK);
    expect(inside.bar).toEqual({ x: 0, width: 1200 });
    for (const page of [
      { x: -300, y: 120, width: 1200, height: 700 },
      { x: 600, y: 120, width: 1200, height: 700 },
    ]) {
      const at = livePlacement(view, page, DESK);
      expect(at.mode).toBe('aligned');
      expect(at.x + at.bar.x).toBeGreaterThanOrEqual(BAR_MARGIN);
      expect(at.x + at.bar.x + at.bar.width).toBeLessThanOrEqual(view.width - BAR_MARGIN);
      expect(at.bar.width).toBeGreaterThan(300);
    }
    // Inside the view but within the margin of an edge: the bar still keeps its margin.
    const near = livePlacement(view, { x: 3, y: 120, width: 1434, height: 700 }, DESK);
    expect(near.mode).toBe('aligned');
    expect(near.bar).toEqual({ x: BAR_MARGIN - 3, width: 1440 - 2 * BAR_MARGIN });
    const full = livePlacement(PHONE, null, PHONE);
    expect(full.bar).toEqual({ x: 0, width: 390 });
  });
});
