import { describe, expect, it } from 'vitest';
import { STOP_ORDER, stalls } from '@/content/stalls';
import { framing, shiftXAt } from './framing';

const index = (id: (typeof STOP_ORDER)[number]) => STOP_ORDER.indexOf(id);

describe('framing', () => {
  it('keeps a 50° lens on landscape screens, with no lens shift', () => {
    expect(framing(1440, 900)).toEqual({ fov: 50, shiftY: 0, wide: true });
  });

  it('widens the lens on a phone and lifts the street above the bottom card', () => {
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

describe('shiftXAt', () => {
  it('is zero on phones', () => {
    for (let t = 0; t <= STOP_ORDER.length - 1; t += 0.25) expect(shiftXAt(t, false)).toBe(0);
  });

  it('pushes each stall away from its card, which sits on the other side', () => {
    for (const stall of stalls) {
      const shift = shiftXAt(index(stall.id), true);
      // Positive moves the picture left (the window slides right).
      expect(Math.sign(shift)).toBe(stall.side === 'left' ? 1 : -1);
    }
    expect(shiftXAt(index('entrance'), true)).toBe(0);
    expect(shiftXAt(index('shrine'), true)).toBe(0);
  });

  it('blends continuously between stops', () => {
    let prev = shiftXAt(0, true);
    for (let t = 0.01; t <= STOP_ORDER.length - 1; t += 0.01) {
      const s = shiftXAt(t, true);
      expect(Math.abs(s - prev)).toBeLessThan(0.01);
      prev = s;
    }
  });
});
