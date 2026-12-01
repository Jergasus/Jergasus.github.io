import { describe, expect, it } from 'vitest';
import { EXPLORE_TAP, exploreHit, isExploreTap } from './explore';

const PAGE = { x: 100, y: 80, width: 300, height: 600 };

describe('isExploreTap (a tap or click on the built page, never a scroll)', () => {
  it('accepts a short press that barely moved and did not scroll', () => {
    expect(isExploreTap({ dx: 2, dy: 3, ms: 140, scrolled: 0 })).toBe(true);
  });

  it('refuses a drag, a long press and anything that scrolled the page', () => {
    expect(isExploreTap({ dx: EXPLORE_TAP.distance, dy: 0, ms: 100, scrolled: 0 })).toBe(false);
    expect(isExploreTap({ dx: 0, dy: 30, ms: 100, scrolled: 0 })).toBe(false);
    expect(isExploreTap({ dx: 0, dy: 0, ms: EXPLORE_TAP.ms, scrolled: 0 })).toBe(false);
    expect(isExploreTap({ dx: 0, dy: 0, ms: 100, scrolled: 2 })).toBe(false);
  });
});

describe('exploreHit (where the page is explorable)', () => {
  it('is inside the drawn page while the page is explorable', () => {
    expect(exploreHit({ x: 250, y: 300 }, PAGE, 1)).toBe(true);
    expect(exploreHit({ x: 100, y: 80 }, PAGE, 1)).toBe(true);
  });

  it('is never outside the page, before it is explorable, or with no page drawn', () => {
    expect(exploreHit({ x: 50, y: 300 }, PAGE, 1)).toBe(false);
    expect(exploreHit({ x: 250, y: 700 }, PAGE, 1)).toBe(false);
    expect(exploreHit({ x: 250, y: 300 }, PAGE, 0.4)).toBe(false);
    expect(exploreHit({ x: 250, y: 300 }, { x: 0, y: 0, width: 0, height: 0 }, 1)).toBe(false);
  });
});
