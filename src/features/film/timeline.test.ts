import { describe, expect, it } from 'vitest';
import { BEATS } from '@/content/story';
import { createFrame, fitFov, frameAt, layoutFor, PIECE_COUNT, type FilmFrame, type Layout } from './timeline';

const LAYOUTS: Layout[] = ['mobile', 'desktop'];
const STEP = 1e-4;
const samples = (step = STEP) => Array.from({ length: Math.round(1 / step) + 1 }, (_, i) => Math.min(i * step, 1));
const beat = (id: string) => BEATS.find((b) => b.id === id)!;

/** The largest difference between two camera poses (position, target, fov, roll). */
function cameraGap(a: FilmFrame, b: FilmFrame): number {
  let worst = Math.abs(a.camera.fov - b.camera.fov);
  worst = Math.max(worst, Math.abs(a.camera.roll - b.camera.roll));
  for (let i = 0; i < 3; i++) {
    worst = Math.max(worst, Math.abs(a.camera.position[i] - b.camera.position[i]));
    worst = Math.max(worst, Math.abs(a.camera.target[i] - b.camera.target[i]));
  }
  return worst;
}

describe.each(LAYOUTS)('frameAt (%s)', (layout) => {
  it('is pure: the same p gives the same frame, whatever came before', () => {
    const fresh = frameAt(0.3, layout);
    const reused = createFrame();
    for (const p of [0.9, 0.12, 0.6]) frameAt(p, layout, reused);
    frameAt(0.3, layout, reused);
    expect(reused).toEqual(fresh);
    expect(frameAt(0.3, layout)).toEqual(fresh);
  });

  it('names the beat and the progress inside it', () => {
    const build = beat('build');
    const f = frameAt((build.from + build.to) / 2, layout);
    expect(f.beat).toBe('build');
    expect(f.local).toBeCloseTo(0.5, 9);
    expect(frameAt(1, layout).beat).toBe('finale');
    expect(frameAt(0, layout).p).toBe(0);
  });

  it('keeps the camera continuous at every beat boundary', () => {
    for (const b of BEATS.slice(1)) {
      const gap = cameraGap(frameAt(b.from - STEP, layout), frameAt(b.from + STEP, layout));
      expect(gap, `${b.id} at ${b.from}`).toBeLessThan(1e-3);
    }
  });

  it('never jumps anywhere in the film (no cuts)', () => {
    let prev = frameAt(0, layout);
    let worst = 0;
    for (const p of samples()) {
      const f = frameAt(p, layout);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = f;
    }
    // The fastest moment is the dive into the glass: still a few cm per 1e-4 of p.
    expect(worst).toBeLessThan(0.2);
  });

  it('builds the site only in the build beat: 0 before it, 1 after it', () => {
    const build = beat('build');
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      if (p <= build.from) expect(f.build, `p ${p}`).toBe(0);
      if (p >= build.to) expect(f.build, `p ${p}`).toBe(1);
      expect(f.build).toBeGreaterThanOrEqual(0);
      expect(f.build).toBeLessThanOrEqual(1);
    }
    expect(frameAt((build.from + build.to) / 2, layout).build).toBe(1);
    expect(frameAt(build.from + (build.to - build.from) * 0.2, layout).build).toBeGreaterThan(0);
  });

  it('flashes inside the dive only, warm and short', () => {
    const dive = beat('dive');
    let peak = { p: -1, value: 0 };
    let lit = 0;
    for (const p of samples()) {
      const { flash } = frameAt(p, layout);
      if (flash > peak.value) peak = { p, value: flash };
      if (flash > 0.05) lit += STEP;
      if (p < dive.from || p > dive.to) expect(flash, `p ${p}`).toBe(0);
    }
    expect(peak.p).toBeGreaterThan(dive.from);
    expect(peak.p).toBeLessThan(dive.to);
    expect(peak.value).toBeGreaterThan(0.9);
    // About 0.1 viewport heights of scroll: ≤ 0.15 s at a calm scroll (the film is 13 vh of scroll).
    expect(lit * 13).toBeLessThan(0.15);
  });

  it('ripples only after the glass and snaps every piece in by the end of the build', () => {
    const dive = beat('dive');
    expect(frameAt(dive.from, layout).ripple).toBe(0);
    const end = frameAt(beat('build').to, layout);
    expect(end.snap).toHaveLength(PIECE_COUNT);
    for (const s of end.snap) expect(s).toBe(1);
    // The click: a piece overshoots its slot a little just before it settles.
    const overshoot = samples().some((p) => frameAt(p, layout).snap.some((s) => s > 1));
    expect(overshoot).toBe(true);
  });

  it('is back to the night pose, unlit and unbuilt, at p = 0', () => {
    const night = frameAt(0, layout);
    expect(night.build).toBe(0);
    expect(night.flash).toBe(0);
    expect(night.ripple).toBe(0);
    expect(night.snap.every((s) => s === 0)).toBe(true);
    expect(night.crossed).toBe(false);
    expect(cameraGap(night, frameAt(beat('night').to, layout))).toBe(0);
  });

  it('holds the camera still through the placeholder beats', () => {
    const alive = beat('alive');
    expect(cameraGap(frameAt(alive.from, layout), frameAt(1, layout))).toBe(0);
  });

  it('fills a given frame in place: no new objects or arrays', () => {
    const out = createFrame();
    const refs = [out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood];
    const returned = frameAt(0.42, layout, out);
    expect(returned).toBe(out);
    expect([out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood]).toEqual(refs);
    refs.forEach((ref, i) => expect([out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood][i]).toBe(ref));
  });
});

describe('layout', () => {
  it('a portrait view builds in the phone layout', () => {
    expect(layoutFor(390 / 844)).toBe('mobile');
    expect(layoutFor(0.99)).toBe('mobile');
    expect(layoutFor(1440 / 900)).toBe('desktop');
  });

  it('starts closer to the shop on a desktop than on a phone (the phone needs the width)', () => {
    expect(frameAt(0, 'mobile').camera.position[2]).toBeGreaterThan(frameAt(0, 'desktop').camera.position[2]);
  });

  it('fitFov keeps the authored width on a narrower view and the authored height on a wider one', () => {
    expect(fitFov(50, 'mobile', 390 / 844)).toBeCloseTo(50, 9);
    expect(fitFov(50, 'mobile', 0.6)).toBe(50);
    const narrow = fitFov(50, 'mobile', 0.4);
    expect(narrow).toBeGreaterThan(50);
    const tanH = (fov: number, aspect: number) => Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
    expect(tanH(narrow, 0.4)).toBeCloseTo(tanH(50, 390 / 844), 9);
  });
});
