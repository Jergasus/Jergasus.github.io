import { describe, expect, it } from 'vitest';
import { widthAt } from './inkStroke';
import { JUMP_PX, MAX_PER_SEGMENT, REST_S, STEP, brushEnd, brushTo, newBrush, noise1, startAfterRest, startsNewStroke, taperAt, type InkPoint } from './inkPath';

/** A stroke through samples (x, y at t), laid to its end. */
function stroke(samples: [number, number, number][]) {
  const out: InkPoint[] = [];
  const [x0, y0, t0] = samples[0];
  const b = newBrush(x0, y0, t0, 7);
  for (const [x, y, t] of samples.slice(1)) brushTo(b, x, y, t, out);
  brushEnd(b, out);
  return { out, b };
}

describe('the cursor\'s ink along its curve (Task 6c: the ink at speed)', () => {
  it('lays its ink at a fixed step along the curve, however sparse the samples', () => {
    // a fast flick: 4 samples 160 px apart in 48 ms
    const { out } = stroke([[100, 300, 0], [260, 300, 0.016], [420, 310, 0.032], [580, 330, 0.048]]);
    expect(out.length).toBeGreaterThan(120);
    for (let i = 1; i < out.length; i++) {
      const d = Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
      expect(d).toBeLessThanOrEqual(STEP + 1e-6);
      expect(d).toBeGreaterThan(STEP * 0.6);
    }
    // from the first sample to the last
    expect(out[0]).toMatchObject({ x: 100, y: 300 });
    expect(Math.hypot(out.at(-1)!.x - 580, out.at(-1)!.y - 330)).toBeLessThan(STEP);
  });

  it('draws a fast circle round: ten sparse samples, its ink on the circle, never on the chords', () => {
    const R = 120, cx = 400, cy = 400;
    const pts: [number, number, number][] = Array.from({ length: 13 }, (_, i) => [cx + R * Math.cos((i / 10) * 2 * Math.PI), cy + R * Math.sin((i / 10) * 2 * Math.PI), i * 0.016]);
    const { out } = stroke(pts);
    // the chord's middle is R cos(18°) = 0.951 R from the centre; the ink stays within 1.5% of the circle
    const inner = out.filter((p, i) => i > 30 && i < out.length - 30);
    for (const p of inner) expect(Math.abs(Math.hypot(p.x - cx, p.y - cy) - R) / R).toBeLessThan(0.015);
  });

  it('keeps its streaks on their side at a hard reversal (the normal never flips)', () => {
    const { out } = stroke([[100, 300, 0], [200, 300, 0.016], [300, 300, 0.032], [200, 302, 0.048], [100, 304, 0.064]]);
    for (let i = 1; i < out.length; i++) expect(out[i].nx * out[i - 1].nx + out[i].ny * out[i - 1].ny).toBeGreaterThan(0.6);
  });

  it('starts a new stroke after a rest, at a jump, and never at an even run of steps', () => {
    const b = newBrush(0, 0, 0);
    const out: InkPoint[] = [];
    for (let i = 1; i <= 6; i++) brushTo(b, i * 20, 0, i * 0.016, out);
    expect(startsNewStroke(null, 0, 0, 0)).toBe(true);
    // an even run of big steps (a fast, sparse move) goes on
    expect(startsNewStroke(b, 140, 0, 0.112)).toBe(false);
    // a rest
    expect(startsNewStroke(b, 140, 0, 0.096 + REST_S + 0.01)).toBe(true);
    // a jump: far beyond the recent step
    expect(startsNewStroke(b, 120 + Math.max(JUMP_PX, 20 * 7), 0, 0.112)).toBe(true);
  });

  it('tapers in where it lands', () => {
    expect(taperAt(0)).toBeCloseTo(0.25, 6);
    expect(taperAt(30)).toBe(1);
    expect(taperAt(5)).toBeLessThan(taperAt(10));
  });

  it('bounds its work for one very fast, long move', () => {
    const { out } = stroke([[0, 0, 0], [3000, 0, 0.016], [6000, 40, 0.032]]);
    expect(out.length).toBeLessThanOrEqual(2 * MAX_PER_SEGMENT + 4);
  });

  it('dries the same way while it fades: its breakup depends on the stroke, not on time', () => {
    expect(noise1(3.7, 5)).toBe(noise1(3.7, 5));
    expect(noise1(3.7, 5)).not.toBe(noise1(3.7, 6));
    for (let x = 0; x < 10; x += 0.1) {
      expect(noise1(x, 2)).toBeGreaterThanOrEqual(0);
      expect(noise1(x, 2)).toBeLessThanOrEqual(1);
      expect(Math.abs(noise1(x + 0.01, 2) - noise1(x, 2))).toBeLessThan(0.05);
    }
  });

  // Fix round 1, I4: after a rest, a step under 240 px became the stroke's first segment, eased from the rest's slow,
  // wet width: a long, thick, dark blade (119 of 200 px solid). Now a long first step is a jump (a new stroke where it
  // lands) and a short one starts at its own speed's width, out of a short press.
  // (Task 6d, item 20: the cases sit on both sides of JUMP_PX; 400 px was a jump on the old 240 px threshold too, so
  // it could not fail. What the fix asked for is stated in pixels, not through the constant: a press out of the pool
  // is short, 120 and 200 px are jumps.)
  it('after a rest, 30 and 60 px are a press out of the pool; 120 and 200 px are jumps', () => {
    const rest = { x: 100, y: 300 };
    for (const D of [30, 60]) expect(startAfterRest(rest, rest.x + D, rest.y), `${D}`).toBe(rest);
    for (const D of [120, 200]) expect(startAfterRest(rest, rest.x + D, rest.y), `${D}`).toBeNull();
  });
  it.each([30, JUMP_PX, JUMP_PX + 1, 120, 200])('a rest, then a first step of %i px: no blade', (D) => {
    const rest = { x: 100, y: 300, t: 0 };
    const out: InkPoint[] = [];
    // as inkCursor.ts add(): the move on from the rest, then three more steps at the same pace
    const t1 = 0.5;
    const from = startAfterRest(rest, rest.x + D, rest.y);
    const b = from ? newBrush(from.x, from.y, t1 - 1 / 120, 3) : newBrush(rest.x + D, rest.y, t1, 3);
    if (from) brushTo(b, rest.x + D, rest.y, t1, out);
    for (let i = 1; i <= 3; i++) brushTo(b, rest.x + D + i * 40, rest.y, t1 + i * 0.008, out);
    brushEnd(b, out);
    if (D > JUMP_PX) {
      // a jump: nothing drawn across the gap from the rest
      expect(from).toBeNull();
      for (const p of out) expect(p.x).toBeGreaterThanOrEqual(rest.x + D - 1e-6);
    } else {
      expect(from).toBe(rest);
      const fast = widthAt((D * 120 + 40 / 0.008) / 2);
      // never wider than a fast stroke's brush, and nowhere solid and wet for more than a few px (a short press)
      let wet = 0;
      for (let i = 1; i < out.length; i++) {
        expect(out[i].r * taperAt(out[i].s)).toBeLessThanOrEqual(Math.max(widthAt(D * 120), fast) + 1e-6);
        if (out[i].dry < 0.12) wet += Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y);
      }
      expect(wet).toBeLessThan(8);
    }
  });
});
