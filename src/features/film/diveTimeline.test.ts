import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HANDOFF, POND } from './plaza';
import { KOI_POND } from './school';
import {
  DIVE, DROPS_S, ENTRY_EDGE, ENTRY_STONE, GATHER_RISE, RISE_BREAK, RISE_S, createDivePath, createRise, diveAt, divePose, entryPoint, prepareDive,
  prepareRise, riseAt, risePose, rippleAt, type V3,
} from './diveTimeline';

/*
 * Owner (Task 9): "Lo de meterse en el estanque me gustaría que fuera más como tirarse de cabeza, y entrar
 * perpendicularmente, no como ahora que se acerca y baja suavemente." The dive: a spring (a small rise and tip), the
 * camera pitching over to look straight down and dropping along the surface's normal, head first through it; under
 * the water the drag slows it and it levels out to the panel's view. The way back is a swim up. One continuous move,
 * no flip or roll, readable content within 2 s.
 */
const [cx, cy, cz] = POND.centre;
const centre = { x: cx, y: cy, z: cz };
const fwdOf = (q: Quaternion) => new Vector3(0, 0, -1).applyQuaternion(q);
const rightOf = (q: Quaternion) => new Vector3(1, 0, 0).applyQuaternion(q);
const deg = (a: Vector3, b: Vector3) => (Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) * 180) / Math.PI;
const HZ = 240;
const dt = 1 / HZ;

const strikes = [
  entryPoint({ x: 0, z: 0 }, POND.ra, POND.rb, KOI_POND.stones),
  entryPoint({ x: POND.ra * 0.5, z: -POND.rb * 0.3 }, POND.ra, POND.rb, KOI_POND.stones),
  entryPoint({ x: -POND.ra * 0.45, z: POND.rb * 0.2 }, POND.ra, POND.rb, KOI_POND.stones),
].map((e) => ({ x: cx + e.x, y: cy, z: cz + e.z }));
const cases = (['desktop', 'mobile'] as const).flatMap((layout) => strikes.map((strike, i) => ({ layout, strike, i })));

function start(layout: 'desktop' | 'mobile', strike: V3) {
  const h = HANDOFF[layout];
  const from = { x: h.position[0], y: h.position[1], z: h.position[2] };
  const look = { x: h.target[0], y: h.target[1], z: h.target[2] };
  return { from, look, path: prepareDive(createDivePath(), from, look, strike, centre) };
}
function sampleDive(layout: 'desktop' | 'mobile', strike: V3) {
  const { from, path } = start(layout, strike);
  const out: { s: number; p: Vector3; q: Quaternion }[] = [];
  for (let i = 0; i <= Math.round(DIVE.end * HZ); i++) {
    const p = new Vector3(), q = new Quaternion();
    divePose(i * dt, path, p, q);
    out.push({ s: i * dt, p, q });
  }
  return { out, from, path };
}

describe('the dive: head first into the pond', () => {
  it('readable content within 2.0 s of the click: the content arrives as the levelling settles', () => {
    expect(diveAt(DIVE.content - 0.01).content).toBe(false);
    expect(diveAt(DIVE.content).content).toBe(true);
    // the panel's first block fades in over 380 ms (globals.css): readable (~2/3 in) about 0.2 s after it arrives,
    // its last (delayed 240 ms) by 0.5 s
    expect(DIVE.content + 0.2).toBeLessThanOrEqual(2.0);
    expect(DIVE.content + 0.5).toBeLessThanOrEqual(2.0);
    expect(DIVE.end).toBeLessThanOrEqual(2.0);
    // and it arrives as the camera levels out, not before
    expect(DIVE.content).toBeGreaterThan(DIVE.level[0] + 0.5 * (DIVE.level[1] - DIVE.level[0]) - 0.1);
  });

  it('springs first: a small rise and tip forward, the ripple starting where the water was struck', () => {
    const { from, path } = start('desktop', strikes[0]);
    const p = new Vector3(), q = new Quaternion();
    divePose(DIVE.gather, path, p, q);
    expect(p.y - from.y).toBeGreaterThan(GATHER_RISE * 0.5);
    expect(diveAt(0.05).ripple).toBeGreaterThan(0);
    // tipped forward: looking further down than at the start
    const q0 = new Quaternion();
    divePose(0, path, new Vector3(), q0);
    expect(fwdOf(q).y).toBeLessThan(fwdOf(q0).y - 0.05);
  });

  describe('sampled at 1/240 s from each layout\'s plaza, struck anywhere', () => {
    it.each(cases)('$layout, strike $i: no step in speed (each 1/240 s within 25% of it, or 0.25 m/s from rest)', ({ layout, strike }) => {
      const { out } = sampleDive(layout, strike);
      let pv = 0;
      for (let i = 1; i < out.length; i++) {
        const v = out[i].p.distanceTo(out[i - 1].p) / dt;
        expect(Math.abs(v - pv), `at s ${out[i].s.toFixed(3)}: ${pv.toFixed(2)} -> ${v.toFixed(2)} m/s`).toBeLessThan(0.25 * Math.max(v, pv, 1));
        pv = v;
      }
    });

    it.each(cases)('$layout, strike $i: the gaze never jumps (under 2° a sample) and never rolls (its right stays level)', ({ layout, strike }) => {
      const { out } = sampleDive(layout, strike);
      let fastest = 0;
      for (let i = 1; i < out.length; i++) {
        const a = deg(fwdOf(out[i].q), fwdOf(out[i - 1].q));
        expect(a, `at s ${out[i].s.toFixed(3)}`).toBeLessThan(2);
        fastest = Math.max(fastest, a / dt);
        // no roll: the camera's right vector stays horizontal, even looking straight down
        expect(Math.abs(rightOf(out[i].q).y), `roll at s ${out[i].s.toFixed(3)}`).toBeLessThan(Math.sin((1.5 * Math.PI) / 180));
      }
      // (the pitch back up under the water is the quickest turn: about 300 °/s at its peak)
      expect(fastest).toBeLessThan(360);
    });

    it.each(cases)('$layout, strike $i: enters perpendicular to the surface, head first, at speed, with no sideways drift', ({ layout, strike }) => {
      const { out } = sampleDive(layout, strike);
      const i = out.findIndex((o) => o.p.y < cy);
      expect(out[i].s).toBeCloseTo(DIVE.surface, 1);
      // looking straight down (within 5° of the surface's normal)
      expect(deg(fwdOf(out[i].q), new Vector3(0, -1, 0))).toBeLessThan(5);
      // moving straight down: its horizontal speed ~0, its vertical speed high
      const v = out[i].p.clone().sub(out[i - 1].p).divideScalar(dt);
      expect(Math.hypot(v.x, v.z)).toBeLessThan(0.05);
      expect(-v.y).toBeGreaterThan(8);
      // at the struck point
      expect(Math.hypot(out[i].p.x - strike.x, out[i].p.z - strike.z)).toBeLessThan(0.01);
      // accelerating down the drop: faster at the surface than over the point
      const top = out[Math.round(DIVE.top * HZ)];
      const vTop = top.p.distanceTo(out[Math.round(DIVE.top * HZ) - 1].p) / dt;
      expect(-v.y).toBeGreaterThan(vTop);
      // and looking straight down from over the point to the surface
      for (let k = Math.round(DIVE.top * HZ); k <= i; k++) expect(deg(fwdOf(out[k].q), new Vector3(0, -1, 0))).toBeLessThan(0.5);
    });

    it.each(cases)('$layout, strike $i: slows under the water, sinks a hair past its place, floats back and levels out', ({ layout, strike }) => {
      const { out, path } = sampleDive(layout, strike);
      const end = out[out.length - 1];
      const settled = new Vector3(cx, cy - 1.15, cz + 1.9);
      expect(end.p.distanceTo(settled)).toBeLessThan(1e-3);
      expect(Math.min(...out.map((o) => o.p.y))).toBeLessThan(settled.y - 0.05);
      expect(end.p.distanceTo(out[out.length - 2].p) / dt).toBeLessThan(0.05);
      // the settled view's orientation, and a slight overshoot of the pitch on the way
      expect(deg(fwdOf(end.q), fwdOf(path.qLevel))).toBeLessThan(0.01);
      const pitch = (q: Quaternion) => Math.asin(fwdOf(q).y);
      const over = Math.max(...out.map((o) => pitch(o.q)));
      expect(over).toBeGreaterThan(pitch(path.qLevel) + 0.02);
      // decelerating from the surface on (the drag): never faster under the water than through the surface
      const si = out.findIndex((o) => o.p.y < cy);
      const vs = out[si].p.distanceTo(out[si - 1].p) / dt;
      // (within 3%: the surface speed is capped, SURFACE_SPEED.max, so a long way on under the water swells it a hair)
      for (let k = si + 1; k < out.length; k++) expect(out[k].p.distanceTo(out[k - 1].p) / dt).toBeLessThanOrEqual(vs * 1.03);
    });
  });

  it('keeps the entry inside the pond, clear of its rim and the stepping stones, wherever the click', () => {
    for (let x = -POND.ra * 1.3; x <= POND.ra * 1.3; x += 0.37)
      for (let z = -POND.rb * 1.3; z <= POND.rb * 1.3; z += 0.31) {
        const e = entryPoint({ x, z }, POND.ra, POND.rb, KOI_POND.stones);
        expect(Math.hypot(e.x / POND.ra, e.z / POND.rb)).toBeLessThanOrEqual(ENTRY_EDGE + 1e-9);
        for (const [sx, sz, r] of KOI_POND.stones) expect(Math.hypot(e.x - sx, e.z - sz)).toBeGreaterThanOrEqual(r + ENTRY_STONE - 1e-9);
      }
    // a click already in such a place is where it goes in
    const free = { x: -POND.ra * 0.4, z: -POND.rb * 0.3 };
    expect(entryPoint(free, POND.ra, POND.rb, KOI_POND.stones)).toEqual(free);
  });
});

describe('the way back: a swim up', () => {
  const plaza = (layout: 'desktop' | 'mobile') => {
    const { from, path } = start(layout, strikes[0]);
    return { end: from, endQ: path.q0, path };
  };
  /** The dive run to clock s, then closed: the pose and velocity it had, and the way back from there sampled. */
  function turnBack(layout: 'desktop' | 'mobile', s: number) {
    const { end, endQ, path } = plaza(layout);
    const p = new Vector3(), q = new Quaternion(), pb = new Vector3();
    divePose(s, path, p, q);
    divePose(Math.max(0, s - dt), path, pb, new Quaternion());
    const vel = p.clone().sub(pb).divideScalar(dt);
    const breakAt = { x: p.x, y: cy, z: p.z + 0.8 };
    const r = prepareRise(createRise(), p, vel, q, cy, breakAt, end, endQ);
    const out: { p: Vector3; q: Quaternion }[] = [{ p: p.clone(), q: q.clone() }];
    for (let i = 1; i <= Math.round(r.T * HZ); i++) {
      const rp = new Vector3(), rq = new Quaternion();
      risePose(i * dt, r, rp, rq);
      out.push({ p: rp, q: rq });
    }
    return { out, r, end, endQ, vel };
  }

  it('from the settled view: tilts up, breaks the surface going up, tips back to the plaza\'s view, in 1.0-1.2 s', () => {
    for (const layout of ['desktop', 'mobile'] as const) {
      const { out, r, end, endQ } = turnBack(layout, DIVE.end);
      expect(r.T).toBe(RISE_S);
      expect(RISE_S).toBeGreaterThanOrEqual(1.0);
      expect(RISE_S).toBeLessThanOrEqual(1.2);
      // it looks up as it rises
      const k = Math.round(r.T1 * HZ);
      expect(fwdOf(out[k].q).y).toBeGreaterThan(0.5);
      // breaks the surface going up
      const b = out.findIndex((o) => o.p.y >= cy);
      expect(b).toBeGreaterThan(0);
      expect(out[b].p.y - out[b - 1].p.y).toBeGreaterThan(0);
      // back where it left, as it looked, at rest
      const last = out[out.length - 1];
      expect(last.p.distanceTo(new Vector3(end.x, end.y, end.z))).toBeLessThan(1e-6);
      expect(deg(fwdOf(last.q), fwdOf(endQ))).toBeLessThan(0.01);
      expect(last.p.distanceTo(out[out.length - 2].p) / dt).toBeLessThan(0.5);
    }
  });

  it.each([0.05, 0.5, 0.9, 1.15, 1.3, 1.6, DIVE.end])('turned back at %s s: from the pose it had, no jump in place or gaze, no roll', (s) => {
    for (const layout of ['desktop', 'mobile'] as const) {
      const { out, vel } = turnBack(layout, s);
      // the first step carries on at the very speed it had: no cap (fix round 1, I2: a cap at 20 m/s passed the old
      // check, which compared against the uncapped speed with a 60 % allowance)
      const step = out[1].p.distanceTo(out[0].p) / dt;
      expect(Math.abs(step - vel.length()), `speed ${vel.length().toFixed(2)} -> ${step.toFixed(2)} m/s`).toBeLessThanOrEqual(0.05 * Math.max(vel.length(), 1));
      for (let i = 1; i < out.length; i++) {
        expect(deg(fwdOf(out[i].q), fwdOf(out[i - 1].q)), `sample ${i}`).toBeLessThan(2);
        expect(Math.abs(rightOf(out[i].q).y)).toBeLessThan(Math.sin((1.5 * Math.PI) / 180));
      }
    }
  });

  it('a dive closed before going under comes straight back and breaks no surface', () => {
    const { r } = turnBack('desktop', 0.5);
    expect(r.under).toBe(false);
    expect(RISE_BREAK).toBe(DIVE.surface);
  });

  it('runs the same at 30, 60 and 120 Hz (its clocks are sums of the frames\' time)', () => {
    const run = (hz: number) => {
      const { end, endQ, path } = plaza('desktop');
      let s = 0;
      const p = new Vector3(), q = new Quaternion();
      for (let i = 0; i < hz * 1.5; i++) s += 1 / hz;
      divePose(s, path, p, q);
      const r = prepareRise(createRise(), p, { x: 0, y: 0, z: 0 }, q, cy, { x: p.x, y: cy, z: p.z }, end, endQ);
      let t = 0;
      for (let i = 0; i < hz * 0.6; i++) t += 1 / hz;
      risePose(t, r, p, q);
      return p;
    };
    expect(run(30).distanceTo(run(120))).toBeLessThan(1e-3);
    expect(run(60).distanceTo(run(120))).toBeLessThan(1e-3);
  });

  it('breaking the surface throws a ripple spreading out and a few drops', () => {
    expect(riseAt(-0.1)).toEqual({ ripple: 0, drops: 0 });
    expect(riseAt(0.2).ripple).toBeGreaterThan(riseAt(0.05).ripple);
    expect(riseAt(0.3).drops).toBe(1);
    expect(riseAt(DROPS_S + 0.05).drops).toBe(0);
  });
});

describe('the water\'s marks', () => {
  it('spreads its ripple fast at first, slowing as it goes, over 0.9 s', () => {
    expect(rippleAt(0)).toBe(0);
    expect(rippleAt(0.9)).toBe(1);
    expect(rippleAt(1.5)).toBe(1);
    expect(rippleAt(0.3) - rippleAt(0)).toBeGreaterThan(rippleAt(0.9) - rippleAt(0.6));
    expect(diveAt(0.3).ripple).toBe(rippleAt(0.3));
  });

  it('streams the bubbles out past the lens only after the crossing, for under a second', () => {
    expect(diveAt(DIVE.surface - 0.05).burst).toBe(0);
    expect(diveAt(DIVE.surface + 0.2).burst).toBeGreaterThan(0.5);
    expect(diveAt(DIVE.surface + 0.85).burst).toBe(0);
    expect(diveAt(DIVE.surface - 0.01).under).toBe(0);
    expect(diveAt(DIVE.surface + 0.01).under).toBe(1);
  });
});
