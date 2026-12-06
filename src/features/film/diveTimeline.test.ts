import { describe, expect, it } from 'vitest';
import { DIVE, DIVE_ARC, GLIDE_M, DROPS_S, RISE_BREAK, riseAt, diveAt, diveClock } from './diveTimeline';

/*
 * Owner (Task 5f): "mejorar la animación de meterse dentro del agua". The dive, about 1.6-2.0 s from the click to
 * readable content: a ripple and the koi scattering (~150 ms), the fall (ease in), the crossing (~300-400 ms, the
 * waterline sweeping up), the settle (a buoyant overshoot), and only then the content. The way back is the same,
 * reversed and quicker (~1.0-1.2 s).
 */
const S = (from: number, to: number, step = 0.01) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('the dive into the pond', () => {
  it('takes 1.6-2.0 s from the click to readable content, the content only once the settle has begun', () => {
    expect(DIVE.end).toBeGreaterThanOrEqual(1.6);
    expect(DIVE.end).toBeLessThanOrEqual(2.0);
    const first = S(0, DIVE.end).find((s) => diveAt(s).content)!;
    expect(first).toBeGreaterThanOrEqual(DIVE.cross[1]);
    expect(first).toBeLessThanOrEqual(DIVE.end);
    expect(diveAt(DIVE.end).content).toBe(true);
  });

  it('opens with ~150 ms of anticipation: the ripple spreads before the camera moves', () => {
    expect(DIVE.fall[0]).toBeCloseTo(0.15, 2);
    expect(diveAt(0.1).ripple).toBeGreaterThan(0);
    expect(diveAt(0.1).fall).toBe(0);
  });

  it('falls with ease-in: slow at first, quickening toward the water', () => {
    const [a, b] = DIVE.fall;
    const q = (k: number) => diveAt(a + (b - a) * k).fall;
    expect(q(0.25) - q(0)).toBeLessThan(q(1) - q(0.75));
    for (const k of S(0, 1, 0.05).slice(1)) expect(q(k)).toBeGreaterThanOrEqual(q(k - 0.05));
  });

  it('crosses in ~300-400 ms: the waterline sweeps up the whole view, the burst of bubbles with it, then the view is under', () => {
    const [a, b] = DIVE.cross;
    expect(b - a).toBeGreaterThanOrEqual(0.3);
    expect(b - a).toBeLessThanOrEqual(0.4);
    expect(diveAt(a - 0.01).cross).toBe(0);
    expect(diveAt(b + 0.01).cross).toBe(1);
    expect(diveAt((a + b) / 2).burst).toBeGreaterThan(0.5);
    expect(diveAt(a - 0.05).under).toBe(0);
    expect(diveAt(b + 0.01).under).toBe(1);
    // the line is still on the view while the scene changes beneath it: the switch is hidden
    for (const s of S(a, b, 0.005)) if (diveAt(s).under > 0 && diveAt(s).under < 1) expect(diveAt(s).cross).toBeGreaterThan(0.8);
  });

  // Review 5f m7, re-review 2: the fall ended at ~9.4 m/s and the glide began at ~1.5 m/s, 35° off. The camera's path
  // (the fall's curve, then the glide along its end heading) is continuous in place and in velocity where they meet.
  it('the fall hands over to the glide with no step in place, speed or heading', () => {
    const over = DIVE_ARC.over, water = DIVE_ARC.water;
    const from = [4, 9, 12]; // anywhere the camera starts: it does not reach the fall's end
    const len = Math.hypot(...water.map((v, i) => v - over[i]));
    const dir = water.map((v, i) => (v - over[i]) / len);
    const at = (s: number) => {
      const d = diveAt(s);
      const f = d.fall;
      return from.map((p0, i) => (1 - f) ** 2 * p0 + 2 * f * (1 - f) * over[i] + f * f * water[i] + dir[i] * GLIDE_M * d.glide);
    };
    const end = DIVE.fall[1];
    const h = 1e-4;
    const v = (s: number) => at(s + h).map((p, i) => (p - at(s - h)[i]) / (2 * h));
    // place: no jump
    at(end - 1e-6).forEach((p, i) => expect(p).toBeCloseTo(at(end + 1e-6)[i], 4));
    // velocity just before and just after the hand-over (one-sided, a few ms each side)
    const before = at(end - h).map((p, i) => (p - at(end - 2 * h)[i]) / h);
    const after = at(end + 2 * h).map((p, i) => (p - at(end + h)[i]) / h);
    const speed = (u: number[]) => Math.hypot(...u);
    expect(Math.abs(speed(before) - speed(after)) / speed(before)).toBeLessThan(0.02);
    const cos = before.reduce((a, b, i) => a + b * after[i], 0) / (speed(before) * speed(after));
    expect(cos).toBeGreaterThan(0.9999);
    // and still moving there: it never stops dead over the water
    expect(speed(v(end))).toBeGreaterThan(0.5);
    // the glide stays over the water (the camera goes under in the settle, behind the waterline)
    expect(at(DIVE.cross[1])[1]).toBeGreaterThan(0);
  });

  it('never stops dead before going under: the fall glides on into the crossing, eased out', () => {
    const [a, b] = [DIVE.fall[1], DIVE.cross[1]];
    expect(diveAt(a - 0.01).glide).toBe(0);
    expect(diveAt(b).glide).toBeCloseTo(1, 5);
    // moving at once as the fall ends, slowing toward the crossing's end
    const q = (k: number) => diveAt(a + (b - a) * k).glide;
    expect(q(0.1)).toBeGreaterThan(0.15);
    expect(q(0.25) - q(0)).toBeGreaterThan(q(1) - q(0.75));
    for (const k of S(0, 1, 0.05).slice(1)) expect(q(k)).toBeGreaterThanOrEqual(q(k - 0.05));
  });

  it('on the way back breaks the surface with a ripple spreading out and a few drops, never a rewind', () => {
    expect(RISE_BREAK).toBeGreaterThan(DIVE.cross[0]);
    expect(RISE_BREAK).toBeLessThan(DIVE.cross[1]);
    expect(riseAt(-0.1)).toEqual({ ripple: 0, drops: 0 });
    // the ring spreads outward as time goes on (it does not contract into the point)
    expect(riseAt(0.2).ripple).toBeGreaterThan(riseAt(0.05).ripple);
    expect(riseAt(0.3).drops).toBe(1);
    expect(riseAt(DROPS_S + 0.05).drops).toBe(0);
  });

  it('settles with a buoyant overshoot: sinks a little too far, floats back', () => {
    const ys = S(DIVE.cross[1], DIVE.end, 0.01).map((s) => diveAt(s).sink);
    expect(Math.max(...ys)).toBeGreaterThan(1.02);
    expect(diveAt(DIVE.end).sink).toBeCloseTo(1, 5);
  });

  it('returns the same way reversed, in ~1.0-1.2 s, and is interruptible either way (the clock turns round where it is)', () => {
    let s: number = DIVE.end;
    let t = 0;
    while (s > 0) {
      s = diveClock(s, false, 1 / 60);
      t += 1 / 60;
    }
    expect(t).toBeGreaterThanOrEqual(1.0);
    expect(t).toBeLessThanOrEqual(1.2);
    // turned round mid-way: from where it was, no jump
    const mid = diveClock(0.9, true, 1 / 60);
    expect(diveClock(mid, false, 1 / 60)).toBeLessThan(mid);
    expect(Math.abs(diveClock(0.9, false, 1 / 60) - 0.9)).toBeLessThan(0.05);
  });
});
