import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILM_HEIGHT_VH, JOURNEY_END, JOURNEY_MARKS, JOURNEY_VH, tunedU } from '@/content/story';
import { coverFov, hubPose } from '../hub';
import { HANDOFF, POND } from '../plaza';
import { createFrame, type CameraPose, type Layout } from '../timeline';
import { dampSpring } from '../progress';
import { pushCamera, targetRect } from './opening';
import { CUT, CUT_HOLD, SEA, SWAP, TUNNEL_GATES, TUNNEL_IN, atmosphere, createCutHold, createInkPath, cutVeil, descentEase, holdCut, toPlaza, type InkData } from './path';

/*
 * The ink journey's camera (spec §8i): a pure function of the journey's progress u. It pushes into the
 * hanging scroll's painting (u < SWAP), climbs a SHORT way up the stairs through the torii, never leaving
 * them and never rolling, into the clouds; a hidden cut (CUT) inside the densest cloud moves it above the
 * plaza, and it sinks onto the hub's hand-off camera as the clouds part.
 */
const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData;
const data = toPlaza(raw);
const path = createInkPath(data);
const LAYOUTS: Layout[] = ['mobile', 'desktop'];
const us = (from: number, to: number, step = 1e-3) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.min(from + i * step, to));
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The stairs' centreline: the torii of the tunnel, in walking order (each stands on the stairs). */
const gates = data.torii.filter((t) => !t.gate).map((t) => t.p).sort((a, b) => b[2] - a[2]);
/** The stair line at a z: interpolated between the gates around it. */
function stairAt(z: number): [number, number] | null {
  for (let i = 0; i < gates.length - 1; i++) {
    const [a, b] = [gates[i], gates[i + 1]];
    if (z <= a[2] && z >= b[2]) {
      const t = (a[2] - z) / (a[2] - b[2]);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
  }
  return null;
}

describe('the path\'s marks are the story\'s', () => {
  it('the push ends, the cloud sea closes in and the cut falls where the beats change', () => {
    expect(SWAP).toBe(JOURNEY_MARKS.swap);
    expect(SEA).toBe(JOURNEY_MARKS.sea);
    expect(CUT).toBe(JOURNEY_MARKS.cut);
  });
});

/** The u at which the camera passes the first tunnel gate (walking into -z). */
const passesFirst = (layout: Layout) => {
  for (let u = SWAP; u < CUT; u += 1e-5) if (path.pose(u, layout).position[2] < gates[0][2]) return u;
  return CUT;
};

// Owner feedback (Task 5d): "igual no hacer el recorrido de toris tan largo". The tunnel took ~30 % of the
// film's scroll; it was cut by about half, with fewer gates and fewer stairs, not by a faster camera. Task 6a
// shortened the descent (and the page with it): the tunnel keeps its scroll, so its bound is in viewport heights:
// about one (it was ≤ 16 % of a 6.53 vh run, ≤ 1.05 vh).
describe('the torii tunnel, shortened', () => {
  it.each(LAYOUTS)('takes about one viewport height of scroll, from the first gate to the cut (%s)', (layout) => {
    const into = passesFirst(layout);
    expect(Math.abs(into - TUNNEL_IN), 'TUNNEL_IN is where the camera passes the first gate').toBeLessThan(2e-3);
    const vh = (CUT - into) * JOURNEY_END * (FILM_HEIGHT_VH - 1);
    expect(vh).toBeLessThanOrEqual(1.05);
    expect(vh).toBeGreaterThan(0.8);
  });

  // The spike's camera ran 12-14.6 m per viewport height up the stairs and peaked at 19.7 on the forecourt (its
  // spline was paced by parameter, not length); this one is paced by length and never beats the stairs' pace.
  it.each(LAYOUTS)('climbs no faster per scroll than the approved spike did on its stairs (≤ 14.5 m per viewport height) (%s)', (layout) => {
    const du = 0.01;
    for (let u = SWAP; u + du <= CUT; u += du / 2) {
      const d = dist(path.pose(u, layout).position, path.pose(u + du, layout).position);
      expect(d / (du * JOURNEY_VH), `u ${u.toFixed(3)}`).toBeLessThanOrEqual(14.5);
    }
  });

  it('keeps only the gates the climb can see: the stairs\' first gates, in walking order', () => {
    const all = raw.torii.filter((t) => !t.gate).sort((a, b) => b.p[2] - a.p[2]);
    expect(gates).toHaveLength(TUNNEL_GATES);
    expect(TUNNEL_GATES).toBeLessThan(all.length / 2);
    gates.forEach((g, i) => expect(dist(g, all[i].p.map((v, k) => v - raw.plazaCentre[k]))).toBeLessThan(1e-9));
    expect(data.torii.filter((t) => t.gate)).toHaveLength(1);
  });
});

/** Where a world point falls across the view (0 left .. 1 right) through a pose on a view of `aspect`. */
function screenX(pose: CameraPose, aspect: number, p: readonly number[]) {
  const f = [pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]];
  const fl = Math.hypot(f[0], f[1], f[2]);
  const fw = f.map((v) => v / fl);
  const r = [-fw[2], 0, fw[0]].map((v) => v / Math.hypot(fw[0], fw[2]));
  const d = [p[0] - pose.position[0], p[1] - pose.position[1], p[2] - pose.position[2]];
  const z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
  const x = d[0] * r[0] + d[2] * r[2];
  const vfov = coverFov(pose.fov, pose.cover ?? 1, aspect);
  const halfW = Math.tan((vfov * Math.PI) / 360) * aspect;
  return 0.5 + x / z / halfW / 2;
}

// Owner feedback (Task 5d): the torii is the painting's subject. The scroll's painting is the foot's view, so
// the big gate reads at first glance: about half the view across on a phone, a good share of a wide one.
describe('the foot: the big gate is the subject', () => {
  const gate = data.torii.find((t) => t.gate)!.p;
  const HALF = 2.64; // the big gate's kasagi, half its span (m)
  for (const [layout, aspect, lo, hi] of [['mobile', 390 / 844, 0.5, 0.75], ['desktop', 1440 / 900, 0.36, 0.52]] as const) {
    it(`spans ${lo * 100}-${hi * 100} % of the view across, centred (${layout})`, () => {
      const pose = path.pose(SWAP, layout);
      const l = screenX(pose, aspect, [gate[0] - HALF, gate[1] + 4.6, gate[2]]);
      const r = screenX(pose, aspect, [gate[0] + HALF, gate[1] + 4.6, gate[2]]);
      expect(r - l).toBeGreaterThan(lo);
      expect(r - l).toBeLessThan(hi);
      expect(Math.abs((l + r) / 2 - 0.5)).toBeLessThan(0.02);
    });
  }
});

describe('the ink world in the plaza\'s coordinates', () => {
  it('puts the plaza where the hub has it: the hand-off cameras and the pond', () => {
    const dir = (p: readonly number[], t: readonly number[]) => {
      const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      return d.map((x) => x / l);
    };
    for (const [cam, layout] of [[data.cameras.land, 'desktop'], [data.cameras.port, 'mobile']] as const) {
      expect(dist(cam.p, HANDOFF[layout].position), layout).toBeLessThan(2e-3);
      // the same view (the export's target is another point on the same ray)
      expect(dist(dir(cam.p, cam.t), dir(HANDOFF[layout].position, HANDOFF[layout].target)), layout).toBeLessThan(1e-3);
    }
    expect(Math.hypot(data.pond.c[0] - POND.centre[0], data.pond.c[2] - POND.centre[2])).toBeLessThan(2e-3);
  });

  it('does not change the exported data it was given', () => {
    expect(raw.cameras.land.p[1]).toBeGreaterThan(40);
  });
});

describe.each(LAYOUTS)('the journey camera (%s)', (layout) => {
  const pose = (u: number, out?: CameraPose) => path.pose(u, layout, out);

  it('is pure: the same u gives the same pose, whatever came before, filling a given pose in place', () => {
    const out = createFrame().camera;
    for (const u of [0.9, 0.2, CUT + 0.01, 0.05]) pose(u, out);
    expect(pose(0.4, out)).toBe(out);
    expect(out).toEqual(pose(0.4));
  });

  // Review 5d, I1: the climb's arc-length table and its lookup were built at different resolutions, and every
  // pose in the last ~5e-7 of the climb threw (NaN), which ends the film. Swept densely up to the cut.
  it('gives a finite pose everywhere, right up to the cut', () => {
    const finite = (q: CameraPose) => [...q.position, ...q.target].every(Number.isFinite);
    for (let u = SWAP; u < CUT; u += 1e-4) expect(finite(pose(u)), `u ${u}`).toBe(true);
    for (let k = 1; k <= 20_000; k++) {
      const u = CUT - k * 5e-8;
      expect(finite(pose(u)), `u ${u}`).toBe(true);
    }
    for (const u of [CUT - Number.EPSILON, CUT - 1e-12, CUT - 1e-9]) expect(finite(pose(u)), `u ${u}`).toBe(true);
  });

  it('never rolls: up is always +y, and it never looks straight up or down', () => {
    for (const u of us(0, 1)) {
      const p = pose(u);
      expect(p.roll, `u ${u}`).toBe(0);
      const f = [p.target[0] - p.position[0], p.target[1] - p.position[1], p.target[2] - p.position[2]];
      expect(Math.abs(f[1]) / Math.hypot(...f), `u ${u}`).toBeLessThan(0.9);
    }
  });

  it('holds the foot through the push into the painting (the painting is that view)', () => {
    for (const u of us(0, SWAP, 0.01)) expect(pose(u)).toEqual(pose(SWAP));
  });

  // Task 6c, motion audit 6: the climb started from rest at SWAP while the push eased to a stop: ~280 px at 1440×900
  // where the view barely moved. Now it starts at half the stairs' pace and gathers the rest without a step.
  it.each(LAYOUTS)('starts the climb already moving, at half its pace, and gathers speed with no step (%s)', (layout) => {
    const du = 4 / 3600;
    const speed = (u: number) => dist(path.pose(u + du, layout).position, path.pose(u, layout).position) / du;
    const pace = speed((SEA + CUT) / 2);
    expect(speed(SWAP + 1e-6) / pace).toBeGreaterThan(0.45);
    let prev = speed(SWAP + 1e-6);
    for (const u of us(SWAP + du, TUNNEL_IN + 0.02, du)) {
      const v = speed(u);
      expect(Math.abs(v - prev) / pace, `u ${u}`).toBeLessThan(0.01);
      expect(v).toBeLessThanOrEqual(pace * 1.001);
      prev = v;
    }
    // the view grows at the rate the push ends with: the gate's distance times it is the first speed
    expect(path.handover(layout)).toBeCloseTo(speed(SWAP + 1e-6) / (layout === 'desktop' ? 9 : 11), 1);
  });

  // Task 6c, motion audit 7: the gaze nodded with the stairs' flights (pitch swinging ~10° up the tunnel, the turn
  // rate pumping to 3.4-3.7 °/100 px). Smoothed, it glides: a small swing, a low and even turn rate.
  it.each(LAYOUTS)('climbs with a steady gaze: pitch within 5° up the stairs, turning under 1.5°/100 px (%s)', (layout) => {
    const pxPerU = 4.26 * (layout === 'desktop' ? 900 : 844);
    const du = 4 / pxPerU;
    const dir = (u: number) => {
      const q = path.pose(u, layout);
      const d = q.target.map((x, i) => x - q.position[i]);
      const l = Math.hypot(...d);
      return d.map((x) => x / l);
    };
    const pitches: number[] = [];
    let prev = dir(SWAP);
    for (const u of us(SWAP + du, CUT - du, du)) {
      const d = dir(u);
      const turn = (Math.acos(Math.min(1, d[0] * prev[0] + d[1] * prev[1] + d[2] * prev[2])) * 180) / Math.PI;
      expect(turn * (100 / 4), `u ${u}`).toBeLessThan(1.5);
      if (u >= TUNNEL_IN) pitches.push((Math.asin(d[1]) * 180) / Math.PI);
      prev = d;
    }
    expect(Math.max(...pitches) - Math.min(...pitches)).toBeLessThan(5);
  });

  it('never leaves the stairs before the cut: at eye height over them, never off their line', () => {
    let onStairs = 0;
    for (const u of us(SWAP, CUT - 1e-6)) {
      const [x, y, z] = pose(u).position;
      const s = stairAt(z);
      if (!s) {
        // the forecourt before the first gate: on the path's line, at eye height over the paving
        expect(z, `u ${u}`).toBeGreaterThan(gates[0][2]);
        expect(Math.abs(x - gates[0][0]), `u ${u}`).toBeLessThan(1);
        expect(y - gates[0][1], `u ${u}`).toBeGreaterThan(1.2);
        expect(y - gates[0][1], `u ${u}`).toBeLessThan(2.2);
        continue;
      }
      onStairs++;
      expect(Math.abs(x - s[0]), `u ${u} lateral`).toBeLessThan(1);
      expect(y - s[1], `u ${u} eye height`).toBeGreaterThan(1.0);
      expect(y - s[1], `u ${u} eye height`).toBeLessThan(2.6);
    }
    expect(onStairs).toBeGreaterThan(100);
  });

  it('climbs only a short way (≤ 16 m of stairs, after the forecourt) before the clouds take it', () => {
    let climbed = 0;
    let prev = pose(SWAP).position;
    for (const u of us(SWAP, CUT - 1e-6)) {
      const p = pose(u).position;
      if (stairAt(p[2])) climbed += dist(prev, p);
      prev = p;
    }
    expect(climbed).toBeGreaterThan(8);
    expect(climbed).toBeLessThan(16);
  });

  it('moves continuously, except for the one hidden cut, inside the densest cloud', () => {
    let prev = pose(0);
    const jumps: number[] = [];
    for (const u of us(0, 1, 5e-4)) {
      const p = pose(u);
      if (dist(prev.position, p.position) > 0.6) jumps.push(u);
      prev = p;
    }
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0] - CUT)).toBeLessThan(1e-3);
    // at the cut the view is almost all paper: the world fades within a few metres, and the plaza's clouds are dense
    const before = atmosphere(CUT - 1e-4);
    expect(before.fogUp[1]).toBeLessThan(5);
    expect(before.fogUp[2]).toBe(1);
    expect(atmosphere(CUT).plazaClouds).toBe(1);
  });

  it('lands exactly on the hub\'s hand-off camera at the end of the journey', () => {
    const end = pose(1);
    const hub = hubPose(layout, { x: 0, z: 0 });
    expect(dist(end.position, hub.position)).toBeLessThan(1e-6);
    expect(dist(end.target, hub.target)).toBeLessThan(1e-6);
    expect(end.fov).toBe(hub.fov);
    expect(end.cover).toBe(hub.cover);
  });
});

// Task 6a (owner): the descent takes about 1 vh of scroll, one continuous eased sink: the hidden cut hides the jump in
// place, never a jump in speed (the climb's pace carries on into the sink), and it eases onto the hand-off view
// (an ease-out of exponent ≤ 2, the motion audit's bound), at rest there.
describe('the descent', () => {
  it.each(LAYOUTS)('keeps the climb\'s speed across the cut, sinks without a step and comes to rest on the hand-off (%s)', (layout) => {
    const path = createInkPath(data);
    const at = (u: number) => path.pose(u, layout).position;
    // speed in metres per viewport height of scroll, from two poses du apart
    const du = 1e-5;
    const speed = (u: number) => Math.hypot(...at(u + du).map((v, i) => v - at(u)[i])) / (du * JOURNEY_VH);
    const before = speed(CUT - 3 * du);
    const after = speed(CUT + du);
    expect(Math.abs(after - before) / before, `climb ${before.toFixed(2)} m/vh, sink ${after.toFixed(2)} m/vh`).toBeLessThan(0.05);
    // no step anywhere in the sink: between samples 0.002 vh apart the speed changes by < 2 % of its peak
    let peak = 0;
    const speeds: number[] = [];
    for (let u = CUT + du; u < 1 - 2 * du; u += 0.002 / JOURNEY_VH) {
      const v = speed(u);
      speeds.push(v);
      peak = Math.max(peak, v);
    }
    for (let i = 1; i < speeds.length; i++) expect(Math.abs(speeds[i] - speeds[i - 1]), `sample ${i}`).toBeLessThan(0.02 * peak);
    // at rest on the hand-off: the last stretch slows to nothing, quadratically (exponent 2: speed ∝ distance left)
    expect(speed(1 - 3 * du)).toBeLessThan(0.01 * peak);
    expect(at(1)).toEqual(path.pose(1, layout).position);
  });

  it('is the ease the path uses: from the given speed, monotone, onto 1 at rest', () => {
    for (const v0 of [0, 0.5, 1.5, 3]) {
      expect(descentEase(0, v0)).toBe(0);
      expect(descentEase(1, v0)).toBeCloseTo(1, 12);
      const h = 1e-6;
      expect((descentEase(h, v0) - descentEase(0, v0)) / h).toBeCloseTo(v0, 4);
      expect((descentEase(1, v0) - descentEase(1 - h, v0)) / h).toBeCloseTo(0, 4);
      for (let x = 0; x < 1; x += 0.01) expect(descentEase(x + 0.01, v0)).toBeGreaterThanOrEqual(descentEase(x, v0) - 1e-12);
    }
  });

  it('takes about one viewport height of scroll from the cut to the hand-off', () => {
    expect((1 - CUT) * JOURNEY_VH).toBeGreaterThanOrEqual(1);
    expect((1 - CUT) * JOURNEY_VH).toBeLessThanOrEqual(1.2);
  });
});

describe('the atmosphere along the journey', () => {
  it('paints the world in from the painting\'s edge as the climb starts, all of it from the cut on', () => {
    expect(atmosphere(0).revealR).toBe(atmosphere(SWAP - 1e-6).revealR);
    expect(atmosphere(TUNNEL_IN).revealR).toBeGreaterThan(atmosphere(SWAP).revealR);
    expect(atmosphere(CUT).revealR).toBeGreaterThanOrEqual(90);
  });

  it('closes the climb into the cloud sea, then parts the plaza\'s clouds as the camera sinks', () => {
    expect(atmosphere(TUNNEL_IN).fogUp[2]).toBe(0);
    expect(atmosphere(SEA + tunedU(0.03)).fogUp[2]).toBe(1);
    expect(atmosphere(SEA).climbClouds).toBe(1);
    expect(atmosphere(CUT + tunedU(0.05)).climbClouds).toBe(0);
    expect(atmosphere(0.95).plazaClouds).toBeLessThan(1);
    // the plaza clear of cloud where it goes live (Task 6a: 0.32 vh after the cut; it was 0.65 vh)
    expect(atmosphere(JOURNEY_MARKS.plaza).plazaClouds).toBe(0);
    expect((JOURNEY_MARKS.plaza - CUT) * JOURNEY_VH).toBeLessThanOrEqual(0.65);
    expect(atmosphere(1).plazaClouds).toBe(0);
    expect(atmosphere(1).fogUp[2]).toBe(0);
  });

  it('shows the far mountains in the painting and up the climb, gone once the cloud sea closes in, never over the plaza', () => {
    expect(atmosphere(0).far).toBe(1);
    expect(atmosphere(TUNNEL_IN).far).toBe(1);
    expect(atmosphere(SEA + tunedU(0.01)).far).toBe(0);
    for (let u = CUT; u <= 1; u += 0.01) expect(atmosphere(u).far, `u ${u}`).toBe(0);
  });

  // Owner feedback (Task 5d): never a flat white or grey frame. Inside the bank the veil (streaming mist over the
  // whole view) takes all of it across the hidden cut, and its stream runs on unbroken there.
  it('veils the whole view across the hidden cut, only inside the bank, ramping in and out without a pop', () => {
    for (let u = 0; u <= SEA; u += 1e-3) expect(atmosphere(u).veil, `u ${u}`).toBe(0);
    for (const u of [CUT - tunedU(0.002), CUT - 1e-6, CUT, CUT + 0.002]) expect(atmosphere(u).veil, `u ${u}`).toBeGreaterThan(0.97);
    for (let u = CUT + 0.16 / JOURNEY_VH; u <= 1; u += 1e-3) expect(atmosphere(u).veil, `u ${u}`).toBe(0);
    let prev = atmosphere(0);
    for (let u = 1e-4; u <= 1; u += 1e-4) {
      const a = atmosphere(u);
      expect(Math.abs(a.veil - prev.veil), `u ${u}`).toBeLessThan(0.02);
      expect(a.flow - prev.flow, `u ${u}`).toBeGreaterThan(0);
      expect(a.flow - prev.flow, `u ${u}`).toBeLessThan(0.01);
      prev = { ...a, mist: [...a.mist], fogUp: [...a.fogUp] } as typeof a;
    }
  });

  // Lead's note (Task 5d, round 2): the last stretch of the tunnel went pink, an even haze over the near beams.
  // Mist is by distance: the near gates stay crisp while the bank grows toward the camera from the far end;
  // the veil only closes over everything in a quick final ramp to hide the cut.
  it('fogs the tunnel by distance, the near gates clear until the very end; the veil is only a last quick ramp', () => {
    for (let u = SWAP; u < CUT - tunedU(0.012); u += 1e-3) expect(atmosphere(u).veil, `u ${u}`).toBe(0);
    // within the last ~0.08 vh it takes the whole view
    expect(atmosphere(CUT - tunedU(0.002)).veil).toBeGreaterThan(0.97);
    // the nearest gates (within 2.5 m: four or five of them) are clear of the fog until the last ~0.1 vh
    for (let u = SEA; u < CUT - tunedU(0.016); u += 1e-3) expect(atmosphere(u).fogUp[0], `u ${u}`).toBeGreaterThan(2.5);
    // and the bank grows toward the camera: the fog's reach closes steadily
    expect(atmosphere(SEA + tunedU(0.04)).fogUp[1]).toBeLessThan(atmosphere(SEA).fogUp[1]);
  });

  it('is pure and fills a given object in place', () => {
    const out = atmosphere(0.4);
    expect(atmosphere(0.4, atmosphere(0.9))).toEqual(out);
  });
});

// Task 6c, motion audit 13: the full veil spans ~35 px of scroll; a flick can step across it in one frame. A frame
// that crosses the cut is veiled whole for 2 frames and 50 ms at least, at any frame rate; a jump is not a crossing.
describe('the hidden cut, held in time', () => {
  const across = (hz: number, jumped = false) => {
    const h = createCutHold();
    holdCut(h, CUT - 0.05, 1 / hz);
    h.jumped = jumped;
    const held: boolean[] = [];
    for (let i = 0; i < 12; i++) held.push(holdCut(h, CUT + 0.05 + i * 0.001, 1 / hz));
    return held;
  };
  it('holds the veil whole for 2 frames and 50 ms, whichever is longer', () => {
    expect(across(30).filter(Boolean)).toHaveLength(CUT_HOLD.frames);
    expect(across(60).filter(Boolean)).toHaveLength(3);
    expect(across(120).filter(Boolean)).toHaveLength(6);
    expect(across(60)[0]).toBe(true);
    // back the other way too
    const h = createCutHold();
    holdCut(h, CUT + 0.01, 1 / 60);
    expect(holdCut(h, CUT - 0.01, 1 / 60)).toBe(true);
  });
  it('a jump across is not held, and a scroll that stays on one side never is', () => {
    expect(across(60, true).some(Boolean)).toBe(false);
    const h = createCutHold();
    for (let i = 0; i < 20; i++) expect(holdCut(h, CUT - 0.1 + i * 0.001, 1 / 60)).toBe(false);
  });
});

// Task 6c, the acceptance bar: every scroll-driven camera segment (the hand-over, the climb, the tunnel, the bank,
// the descent to the hand-off), both layouts, sampled every 4 px of scroll: no step in speed, no jolt in the gaze.
// (The push into the painting is sampled the same way below: 'the push into the painting has no step'. The cut itself
// is hidden, veiled whole.)
describe('the journey\'s camera has no step and no dead stretch (every 4 px of scroll)', () => {
  it.each(LAYOUTS)('%s', (layout) => {
    const pxPerU = 4.26 * (layout === 'desktop' ? 900 : 844);
    const du = 4 / pxPerU;
    const dir = (q: ReturnType<typeof path.pose>) => {
      const d = q.target.map((x, i) => x - q.position[i]);
      const l = Math.hypot(...d);
      return d.map((x) => x / l);
    };
    let prev = path.pose(SWAP, layout);
    let pv = -1, pw = -1;
    let worstV = 0, worstW = 0, slowest = Infinity;
    for (const u of us(SWAP + du, 1 - du, du)) {
      const q = path.pose(u, layout);
      if (Math.abs(u - CUT) < 1.5 * du) {
        prev = q;
        pv = pw = -1;
        continue;
      }
      const v = (dist(q.position, prev.position) / 4) * 100; // m per 100 px
      const a = dir(q), b = dir(prev);
      const w = ((Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI / 4) * 100; // deg per 100 px
      if (pv >= 0) worstV = Math.max(worstV, Math.abs(v - pv));
      if (pw >= 0) worstW = Math.max(worstW, Math.abs(w - pw));
      if (u < CUT) slowest = Math.min(slowest, v);
      pv = v;
      pw = w;
      prev = q;
    }
    // speed changes by under 0.08 m/100px from one 4 px to the next (the climb's pace is ~1.4-1.5)
    expect(worstV).toBeLessThan(0.08);
    // the gaze's turn rate by under 0.4 °/100px
    expect(worstW).toBeLessThan(0.4);
    // and from the hand-over on, the climb never crawls: at least half its pace
    expect(slowest).toBeGreaterThan(0.65);
  });
});

// Re-review 6a-2, R-A1 / motion audit 13, against the shorter descent: the full veil spans ~35 px of scroll at 900 high
// (veil ≥ 0.9 over ~70 px). A flick's damped progress (the scroll's spring) crosses the cut in fewer frames than that;
// with the hold, every frame from the crossing on, for 50 ms at least, is veiled whole, at 30, 60 and 120 Hz.
// Fix round 1, m2: once the hold ends the veil eases out over 100 ms (it fell 1 → 0 in a frame: a 50 ms flash).
describe('the held veil eases out', () => {
  it.each([30, 60, 120])('at %i Hz: never more than a frame\'s share of the fade in a frame, gone after it', (hz) => {
    const h = createCutHold();
    cutVeil(h, CUT - 0.05, 1 / hz);
    const vs: number[] = [];
    for (let i = 0; i < hz; i++) vs.push(cutVeil(h, CUT + 0.2, 1 / hz));
    expect(vs[0]).toBe(1);
    for (let i = 1; i < vs.length; i++) expect(vs[i - 1] - vs[i]).toBeLessThanOrEqual(1.5 * (1 / hz / CUT_HOLD.fade) + 1e-9);
    expect(vs.at(-1)).toBe(0);
  });
});

describe('the hidden cut against a hard flick, in px (900 high)', () => {
  const pxU = 1 / (4.26 * 900);
  it('measures the full-veil band in px', () => {
    const band = (min: number) => {
      const us2 = us(CUT - 80 * pxU, CUT + 120 * pxU, pxU / 4).filter((u) => atmosphere(u).veil >= min);
      return (us2[us2.length - 1] - us2[0]) / pxU;
    };
    expect(band(0.999)).toBeGreaterThan(30);
    expect(band(0.9)).toBeGreaterThan(60);
  });
  it.each([30, 60, 120])('a 900 px and a 3000 px flick across it at %i Hz: whole for 50 ms from the crossing', (hz) => {
    for (const jump of [900, 3000]) {
      const spring = { x: CUT - 300 * pxU, v: 0 };
      const target = CUT + jump * pxU;
      const h = createCutHold();
      let crossedAt = -1;
      for (let i = 0; i < hz * 1.5; i++) {
        const t = i / hz;
        dampSpring(spring, Math.min(target, 1), 8.4, 1 / hz);
        const u = spring.x;
        const held = holdCut(h, u, 1 / hz);
        const veil = held ? 1 : atmosphere(u).veil;
        if (crossedAt < 0 && u >= CUT) crossedAt = t;
        if (crossedAt >= 0 && t - crossedAt < 0.05 - 1e-9) expect(veil, `${jump} px at ${hz} Hz, ${((t - crossedAt) * 1000).toFixed(0)} ms after`).toBe(1);
      }
      expect(crossedAt).toBeGreaterThanOrEqual(0);
    }
  });
});

// Task 6c fix round 1, I3: the push into the painting, on both layouts, every 4 px of scroll: its zoom rate and its
// slide up to the live view change smoothly (the slide was clamped and stopped dead inside 4 px: a step of 0.045
// view-tan/100 px against its 0.055 peak), and the zoom still ends at the climb's first rate.
describe('the push into the painting has no step (every 4 px of scroll)', () => {
  it.each([
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }],
  ] as const)('%s', (layout, view) => {
    const pxPerU = 4.26 * view.height;
    const dp = 4 / (pxPerU * SWAP);
    const end = path.handover(layout) * SWAP;
    let prev = pushCamera(0, end, view, 30);
    let pz = NaN, ps = NaN;
    let peakZ = 0, peakS = 0, stepZ = 0, stepS = 0;
    for (let p = dp; p <= 1 + 1e-9; p += dp) {
      const c = pushCamera(Math.min(1, p), end, view, 30);
      const zoom = (Math.log(prev.z / c.z) / 4) * 100; // ln per 100 px
      const slide = (((c.cy - prev.cy) / c.z) / 4) * 100; // view-tan per 100 px
      if (!Number.isNaN(pz)) {
        stepZ = Math.max(stepZ, Math.abs(zoom - pz));
        stepS = Math.max(stepS, Math.abs(slide - ps));
      }
      peakZ = Math.max(peakZ, zoom);
      peakS = Math.max(peakS, Math.abs(slide));
      pz = zoom;
      ps = slide;
      prev = c;
    }
    expect(stepZ / peakZ, `zoom: step ${stepZ.toFixed(4)} of peak ${peakZ.toFixed(4)}`).toBeLessThan(0.03);
    // (the clamp's step was 0.82 of the peak; eased, each 4 px changes it by a few %)
    expect(stepS / peakS, `slide: step ${stepS.toFixed(4)} of peak ${peakS.toFixed(4)}`).toBeLessThan(0.08);
    // registered at its end: the live view's part of the painting, at the view's height
    const last = pushCamera(1, end, view, 30);
    expect(last.cy).toBeCloseTo(targetRect(view).cy, 9);
  });
});
