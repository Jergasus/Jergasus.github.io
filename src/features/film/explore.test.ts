import { describe, expect, it } from 'vitest';
import { DISARM, DISARM_GATE, EXPLORE_TAP, HOLD_MS, dampDisarm, disarmShown, disarmTarget, exploreHit, isExploreTap, wasHeld } from './explore';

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

describe('the disarm (beat 4: hover or press and hold separates the page into its layers)', () => {
  it('is 0 at rest and 1 on hover or hold, only while the page is explorable', () => {
    expect(disarmTarget({ hover: false, held: false, explore: 1 })).toBe(0);
    expect(disarmTarget({ hover: true, held: false, explore: 1 })).toBe(1);
    expect(disarmTarget({ hover: false, held: true, explore: 1 })).toBe(1);
    expect(disarmTarget({ hover: true, held: true, explore: 0.3 })).toBe(0);
  });

  it('a hold is about a quarter second', () => {
    expect(HOLD_MS).toBeGreaterThanOrEqual(200);
    expect(HOLD_MS).toBeLessThanOrEqual(300);
  });

  it('a long press that disarmed the page is not a tap: it never also opens the site', () => {
    expect(isExploreTap({ dx: 0, dy: 0, ms: 120, scrolled: 0, held: false })).toBe(true);
    expect(isExploreTap({ dx: 0, dy: 0, ms: 120, scrolled: 0, held: true })).toBe(false);
  });

  it('a finger resting HOLD_MS or longer held, even before the hold timer fired; a mouse never holds', () => {
    expect(wasHeld({ holding: false, pointerType: 'touch', ms: HOLD_MS - 1 })).toBe(false);
    expect(wasHeld({ holding: false, pointerType: 'touch', ms: HOLD_MS })).toBe(true);
    expect(wasHeld({ holding: false, pointerType: 'pen', ms: 450 })).toBe(true);
    expect(wasHeld({ holding: true, pointerType: 'touch', ms: 10 })).toBe(true);
    expect(wasHeld({ holding: false, pointerType: 'mouse', ms: 450 })).toBe(false);
    // So a 300-499 ms finger press is never a tap.
    for (const ms of [300, 400, 499]) {
      const held = wasHeld({ holding: false, pointerType: 'touch', ms });
      expect(isExploreTap({ dx: 0, dy: 0, ms, scrolled: 0, held })).toBe(false);
    }
  });

  it('eases toward its target, frame-rate independent, and lands on it', () => {
    let v = 0;
    for (let i = 0; i < 6; i++) v = dampDisarm(v, 1, 1 / 60);
    expect(v).toBeGreaterThan(0.2);
    expect(v).toBeLessThan(1);
    let a = 0;
    let b = 0;
    for (let i = 0; i < 60; i++) a = dampDisarm(a, 1, 1 / 60);
    for (let i = 0; i < 30; i++) b = dampDisarm(b, 1, 1 / 30);
    expect(a).toBeCloseTo(b, 6);
    for (let i = 0; i < 600; i++) v = dampDisarm(v, 0, 1 / 60);
    expect(v).toBe(0);
    expect(DISARM.rate).toBeGreaterThan(0);
  });
});

// Task 6c, motion audit 9: scrolling back from a built site with the mouse over it, the parted layers and the lean
// snapped together in one frame at explore 0.5. Now they ease back with the scroll, and reset only where unseen.
describe('the disarm eases back as the page stops being explorable', () => {
  it('shows none below 0.3 and all from 0.6, eased between', () => {
    expect(disarmShown(0.29)).toBe(0);
    expect(disarmShown(0.6)).toBe(1);
    expect(disarmShown(0.45)).toBeCloseTo(0.5, 6);
    for (let e = 0; e <= 1; e += 0.01) expect(disarmShown(e + 0.01)).toBeGreaterThanOrEqual(disarmShown(e));
  });
  it('a scroll back (explore 1 to 0 in 600 ms) moves the drawn disarm by small steps, never a snap of it all', () => {
    let disarm = 1;
    let prev = disarm;
    for (let i = 1; i <= 36; i++) {
      const explore = 1 - i / 36;
      const target = disarmTarget({ hover: true, held: false, explore });
      disarm = explore < DISARM_GATE[0] ? 0 : dampDisarm(disarm, target, 1 / 60);
      const drawn = disarm * disarmShown(explore);
      expect(Math.abs(drawn - prev), `explore ${explore.toFixed(2)}`).toBeLessThan(0.2);
      prev = drawn;
    }
  });
});
