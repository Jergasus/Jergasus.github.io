import { describe, expect, it } from 'vitest';
import { WAKE, createWake, wakeStep } from './wake';

/*
 * Owner (Task 5e): "que al poner el cursor en un proyecto se note que se ha puesto el cursor". A stall woken by the
 * cursor, a finger or the keyboard: in within ~150 ms, back within ~250 ms, one stall at a time, its brush mark drawn
 * in over ~250 ms (never popped), its noren swinging once; under reduced motion all of it at once.
 */
const DT = 1 / 60;
const run = (w = createWake(), want: number, s: number, reduced = false) => {
  for (let t = 0; t < s - 1e-9; t += DT) wakeStep(w, want, DT, reduced);
  return w;
};

describe('a stall waking', () => {
  it('wakes within ~150 ms, enough to read as feedback at 100 ms (a tap)', () => {
    expect(run(undefined, 2, 0.1).glow).toBeGreaterThan(0.6);
    const w = run(undefined, 2, WAKE.in + DT);
    expect(w.lit).toBe(2);
    expect(w.glow).toBe(1);
  });

  it('settles back within ~250 ms', () => {
    const w = run(undefined, 2, 0.5);
    run(w, -1, WAKE.out + DT);
    expect(w.glow).toBe(0);
    expect(w.lit).toBe(-1);
  });

  it('draws its brush mark in over ~250 ms: not popped, then whole', () => {
    expect(run(undefined, 1, 0.1).draw).toBeLessThan(0.6);
    expect(run(undefined, 1, 0.1).draw).toBeGreaterThan(0.2);
    expect(run(undefined, 1, WAKE.draw + DT).draw).toBe(1);
  });

  it('swings its noren once: out, back, and still within a second', () => {
    const w = createWake();
    let peak = 0;
    let crossings = 0;
    let prev = 0;
    for (let t = 0; t < 1.2; t += DT) {
      wakeStep(w, 0, DT, false);
      peak = Math.max(peak, Math.abs(w.swing));
      if (Math.sign(w.swing) !== Math.sign(prev) && prev !== 0) crossings++;
      prev = w.swing;
    }
    expect(peak).toBeGreaterThan(0.5);
    expect(crossings).toBeLessThanOrEqual(3);
    expect(Math.abs(w.swing)).toBeLessThan(0.05);
  });

  it('is one stall at a time: another wakes once the last has let go, quickly', () => {
    const w = run(undefined, 0, 0.5);
    wakeStep(w, 3, DT, false);
    expect(w.lit).toBe(0);
    run(w, 3, 0.4);
    expect(w.lit).toBe(3);
    expect(w.glow).toBe(1);
  });

  it('under reduced motion changes at once: lit, its mark whole, no swing', () => {
    const w = createWake();
    wakeStep(w, 4, DT, true);
    expect([w.lit, w.glow, w.draw, w.swing]).toEqual([4, 1, 1, 0]);
    wakeStep(w, -1, DT, true);
    expect([w.lit, w.glow]).toEqual([-1, 0]);
  });
});
