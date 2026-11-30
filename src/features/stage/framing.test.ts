import { describe, expect, it } from 'vitest';
import { framing } from './framing';

describe('framing', () => {
  it('keeps a 50° lens on landscape screens, with no lens shift', () => {
    expect(framing(1440, 900)).toEqual({ fov: 50, shiftY: 0, wide: true });
  });

  it('widens the lens on a phone and lifts the shop above the bottom card', () => {
    const { fov, shiftY, wide } = framing(375, 812);
    expect(fov).toBeGreaterThan(58);
    expect(fov).toBeLessThanOrEqual(72);
    // The card covers up to ~40% at the bottom: the view centre sits ~30% down.
    expect(shiftY).toBeGreaterThan(0.12);
    expect(shiftY).toBeLessThan(0.25);
    expect(wide).toBe(false);
  });

  it('does not shift on a portrait tablet (the card is a side panel there)', () => {
    const f = framing(768, 1024);
    expect(f.shiftY).toBe(0);
    expect(f.wide).toBe(true);
    expect(f.fov).toBeGreaterThan(50);
  });
});
