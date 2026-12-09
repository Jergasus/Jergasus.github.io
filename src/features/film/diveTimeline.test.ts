import { describe, expect, it } from 'vitest';
import { HANDOFF, POND } from './plaza';
import {
  DIVE, DIVE_SURFACE_AT, DIVE_TURN, DROPS_S, RISE_BREAK, createDivePath, diveAt, diveClock, divePose, prepareDive, riseAt, rippleAt, type V3,
} from './diveTimeline';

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

  // Motion audit 1 (Task 6c): the fall braked from 9.9 to 1.46 m/s in one frame at the waterline, near-stopped over
  // it, whipped the gaze ~109° in one frame (6542 °/s) and lurched on at 21 m/s; the way up did the same backwards.
  // Now one curve through the surface on one C² timing; sampled at 240 Hz from each layout's plaza, struck anywhere.
  describe('the camera\'s one move, sampled at 1/240 s', () => {
    const [cx, cy, cz] = POND.centre;
    const centre = { x: cx, y: cy, z: cz };
    const strikes = [centre, { x: cx + POND.ra * 0.5, y: cy, z: cz - POND.rb * 0.3 }, { x: cx - POND.ra * 0.45, y: cy, z: cz + POND.rb * 0.2 }];
    const cases = (['desktop', 'mobile'] as const).flatMap((layout) => strikes.map((strike, i) => ({ layout, strike, i })));
    const run = (layout: 'desktop' | 'mobile', strike: V3) => {
      const h = HANDOFF[layout];
      const from = { x: h.position[0], y: h.position[1], z: h.position[2] };
      const look = { x: h.target[0], y: h.target[1], z: h.target[2] };
      const path = prepareDive(createDivePath(), from, look, strike, centre);
      const dt = 1 / 240;
      const pos = { x: 0, y: 0, z: 0 }, at = { x: 0, y: 0, z: 0 };
      const out: { s: number; p: number[]; d: number[] }[] = [];
      for (let s = 0; s <= DIVE.end + 1e-9; s += dt) {
        divePose(s, path, pos, at);
        const d = [at.x - pos.x, at.y - pos.y, at.z - pos.z];
        const l = Math.hypot(...d);
        out.push({ s, p: [pos.x, pos.y, pos.z], d: d.map((x) => x / l) });
      }
      return { out, dt, from };
    };
    it.each(cases)('$layout, strike $i: no step in speed (each 1/240 s within 25% of it, or 0.25 m/s from rest)', ({ layout, strike }) => {
      const { out, dt } = run(layout, strike);
      let pv = 0;
      for (let i = 1; i < out.length; i++) {
        const v = Math.hypot(...out[i].p.map((x, k) => x - out[i - 1].p[k])) / dt;
        expect(Math.abs(v - pv), `at s ${out[i].s.toFixed(3)}: ${pv.toFixed(2)} -> ${v.toFixed(2)} m/s`).toBeLessThan(0.25 * Math.max(v, pv, 1));
        pv = v;
      }
    });
    it.each(cases)('$layout, strike $i: the gaze never whips (under 4° a sample, under 120 °/s while the view shows)', ({ layout, strike }) => {
      const { out, dt } = run(layout, strike);
      for (let i = 1; i < out.length; i++) {
        const dot = Math.min(1, out[i].d.reduce((a, x, k) => a + x * out[i - 1].d[k], 0));
        const deg = (Math.acos(dot) * 180) / Math.PI;
        expect(deg).toBeLessThan(4);
        if (diveAt(out[i].s).cross < 0.9) expect(deg / dt, `at s ${out[i].s.toFixed(3)}`).toBeLessThan(120);
      }
    });
    it.each(cases)('$layout, strike $i: still at first, through the surface at speed under the waterline, a buoyant overshoot, then still', ({ layout, strike }) => {
      const { out, dt, from } = run(layout, strike);
      // waits for the ripple, then moves from where it was
      expect(out[Math.round(0.14 / dt)].p.map((x, k) => x - [from.x, from.y, from.z][k]).every((x) => Math.abs(x) < 1e-9)).toBe(true);
      // only goes down until it is under, and goes under as the view turns under (behind the waterline)
      const first = out.findIndex((o) => o.p[1] < cy);
      expect(out[first].s).toBeCloseTo(DIVE_SURFACE_AT, 1);
      expect(diveAt(out[first].s).cross).toBeGreaterThan(0.95);
      for (let i = 1; i < first; i++) expect(out[i].p[1]).toBeLessThanOrEqual(out[i - 1].p[1] + 1e-9);
      const v = Math.hypot(...out[first].p.map((x, k) => x - out[first - 1].p[k])) / dt;
      expect(v).toBeGreaterThan(2);
      // sinks past its settled place and floats back to it, at rest there
      const end = out[out.length - 1].p;
      const settled = [cx, cy - 1.15, cz + 1.9];
      end.forEach((x, k) => expect(x).toBeCloseTo(settled[k], 3));
      expect(Math.min(...out.map((o) => o.p[1]))).toBeLessThan(settled[1] - 0.05);
      expect(Math.hypot(...end.map((x, k) => x - out[out.length - 2].p[k])) / dt).toBeLessThan(0.05);
    });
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

  it('settles the underwater view with a buoyant overshoot: a little too far, floats back', () => {
    const ys = S(DIVE.cross[1], DIVE.end, 0.01).map((s) => diveAt(s).sink);
    expect(Math.max(...ys)).toBeGreaterThan(1.02);
    expect(diveAt(DIVE.end).sink).toBeCloseTo(1, 5);
  });

  it('returns the same way reversed, in ~1.0-1.2 s', () => {
    const c = { s: DIVE.end as number, rate: 0 };
    let t = 0;
    while (c.s > 0) {
      diveClock(c, false, 1 / 60);
      t += 1 / 60;
    }
    expect(t).toBeGreaterThanOrEqual(1.0);
    expect(t).toBeLessThanOrEqual(1.2);
    // and the dive itself, from the click to its end: within 2 s
    const d = { s: 0, rate: 0 };
    let u = 0;
    while (d.s < DIVE.end) {
      diveClock(d, true, 1 / 60);
      u += 1 / 60;
    }
    expect(u).toBeLessThanOrEqual(2.0);
  });

  // Task 6c: interruptible from its current state. Turned round mid-way, the clock slows, stops and goes back: no
  // jump in place and no step in its rate (the camera's speed) from one frame to the next.
  it('turned round mid-way, the clock slows and goes back: no jump, no step in its rate', () => {
    const c = { s: 0, rate: 0 };
    for (let i = 0; i < 50; i++) diveClock(c, true, 1 / 60);
    const at = c.s;
    let prev = c.rate;
    for (let i = 0; i < 20; i++) {
      const s0 = c.s;
      diveClock(c, false, 1 / 60);
      expect(Math.abs(c.s - s0)).toBeLessThan(0.04);
      expect(Math.abs(c.rate - prev)).toBeLessThanOrEqual(DIVE_TURN / 60 + 1e-9);
      prev = c.rate;
    }
    expect(c.s).toBeLessThan(at);
  });

  it('runs the same at 30, 60 and 120 Hz', () => {
    const at = (hz: number) => {
      const c = { s: 0, rate: 0 };
      for (let i = 0; i < hz * 0.9; i++) diveClock(c, true, 1 / hz);
      for (let i = 0; i < hz * 0.3; i++) diveClock(c, false, 1 / hz);
      return c.s;
    };
    expect(at(30)).toBeCloseTo(at(120), 3);
    expect(at(60)).toBeCloseTo(at(120), 3);
  });

  // Task 6c, motion audit 16: the rings spread at a constant speed; a real ripple slows as it spreads.
  it('spreads its ripple fast at first, slowing as it goes, over 0.9 s', () => {
    expect(rippleAt(0)).toBe(0);
    expect(rippleAt(0.9)).toBe(1);
    expect(rippleAt(1.5)).toBe(1);
    expect(rippleAt(0.3) - rippleAt(0)).toBeGreaterThan(rippleAt(0.9) - rippleAt(0.6));
    expect(diveAt(0.3).ripple).toBe(rippleAt(0.3));
    expect(riseAt(0.3).ripple).toBe(rippleAt(0.3));
  });
});
