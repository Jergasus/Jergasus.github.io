import { describe, expect, it } from 'vitest';
import { INK_DRY, ageOf, dropletsAt, dryness, taper, widthAt } from './inkStroke';

/*
 * Owner (Task 5f): "mejorar la tinta del cursor". A brush dragging ink over wet paper: slow is thick and pooled,
 * fast is thin and breaks into dry streaks (flying white); the stroke bleeds a little as it ages and is gone in
 * ~1.4 s; it tapers in; a sharp turn or a flick throws a few droplets.
 */
describe('the cursor\'s brush', () => {
  it('is thick when slow and thin when fast, the width changing smoothly', () => {
    expect(widthAt(40)).toBeGreaterThan(10);
    expect(widthAt(2500)).toBeLessThan(3.5);
    let prev = widthAt(0);
    for (let v = 20; v <= 4000; v += 20) {
      const w = widthAt(v);
      expect(w).toBeLessThanOrEqual(prev);
      expect(prev - w).toBeLessThan(0.35); // no step from one speed to the next
      prev = w;
    }
  });

  it('breaks into dry streaks only when fast', () => {
    expect(dryness(100)).toBe(0);
    expect(dryness(900)).toBeGreaterThan(0);
    expect(dryness(2400)).toBeGreaterThan(0.7);
    expect(dryness(5000)).toBeLessThanOrEqual(1);
  });

  it('bleeds a little as it ages and is gone in ~1.4 s', () => {
    expect(INK_DRY).toBeCloseTo(1.4, 5);
    const fresh = ageOf(0), mid = ageOf(0.7), old = ageOf(INK_DRY);
    expect(fresh.ink).toBe(1);
    expect(mid.ink).toBeLessThan(1);
    expect(old.ink).toBe(0);
    expect(mid.bleed).toBeGreaterThan(fresh.bleed);
  });

  it('tapers in at the start of a stroke', () => {
    expect(taper(0)).toBeLessThan(0.4);
    expect(taper(5)).toBe(1);
  });

  it('throws a few droplets off a sharp turn or a fast flick, none off a gentle curve', () => {
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    expect(dropletsAt({ turn: 0.2, speed: 900 }, rnd)).toHaveLength(0);
    const sharp = dropletsAt({ turn: 2.2, speed: 900 }, rnd);
    expect(sharp.length).toBeGreaterThanOrEqual(1);
    expect(sharp.length).toBeLessThanOrEqual(3);
    const flick = dropletsAt({ turn: 0.1, speed: 3200 }, rnd);
    expect(flick.length).toBeGreaterThanOrEqual(1);
    for (const d of [...sharp, ...flick]) {
      expect(d.r).toBeGreaterThan(0.5);
      expect(d.r).toBeLessThan(4);
      expect(d.dist).toBeGreaterThan(6);
    }
  });
});
