import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INK_IN_S, SWAY_S, hangsStill, pushEase, rollerBox, swayAt, unrollStep, wallCss } from './opening';

/*
 * The opening is the loader (spec §8i): the hanging scroll unrolls only as the world loads, never ahead of
 * it; once the world is in it finishes at once (no artificial minimum); under reduced motion it starts open.
 */
const run = (frames: number, state: { load: number; painted: boolean; reduced: boolean }, open = 0) => {
  const s = { x: open, v: 0 };
  for (let i = 0; i < frames; i++) unrollStep(s, { ...state, dt: 1 / 60 });
  return s.x;
};

describe('the opening unrolls with the load', () => {
  it('never runs ahead of the load: with nothing in it shows only its top, and stops short until the painting is in', () => {
    expect(run(600, { load: 0, painted: false, reduced: false })).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(run(600, { load: 0.5, painted: false, reduced: false })).toBeLessThanOrEqual(0.1 + 0.82 * 0.5 + 1e-9);
    expect(run(600, { load: 1, painted: false, reduced: false })).toBeLessThanOrEqual(0.92);
  });

  it('opens fully within a second of the world being in, whatever it had reached', () => {
    for (const from of [0, 0.4, 0.92]) expect(run(60, { load: 1, painted: true, reduced: false }, from), `from ${from}`).toBe(1);
    expect(INK_IN_S).toBeLessThanOrEqual(1);
  });

  it('starts already open under reduced motion', () => {
    expect(unrollStep({ x: 0, v: 0 }, { load: 0, painted: false, reduced: true, dt: 0 })).toBe(1);
  });

  // Task 6c, motion audit 15: each file loaded was a step in the goal, and the first-order lag jumped to full speed
  // there: the scroll unrolled in surges. On a spring its speed builds up and never steps.
  it('unrolls without surges as files come in: its speed never steps', () => {
    const s = { x: 0.1, v: 0 };
    let prev = 0;
    let worst = 0;
    for (let i = 1; i <= 240; i++) {
      const load = Math.min(1, Math.floor(i / 20) / 10); // a file every 20 frames
      const x0 = s.x;
      unrollStep(s, { load, painted: false, reduced: false, dt: 1 / 60 });
      const v = (s.x - x0) * 60;
      worst = Math.max(worst, Math.abs(v - prev));
      prev = v;
    }
    // per frame, the speed changes by under a tenth of a unit per second (the lag's step was ~0.25)
    expect(worst).toBeLessThan(0.1);
  });
});

// Task 6c, motion audit 6: the push into the painting ended at rest (a smoothstep): it now ends still growing, at the
// rate the climb starts with, so the hand-over keeps moving.
describe('the push into the painting', () => {
  it('starts at rest, ends with the slope asked for, and only ever goes on', () => {
    for (const end of [0, 0.39, 0.97, 2]) {
      const h = 1e-4;
      expect(pushEase(0, end)).toBe(0);
      expect(pushEase(1, end)).toBeCloseTo(1, 9);
      expect((pushEase(h, end) - pushEase(0, end)) / h).toBeLessThan(0.01);
      expect((pushEase(1, end) - pushEase(1 - h, end)) / h).toBeCloseTo(end, 2);
      for (let p = 0.01; p <= 1; p += 0.01) expect(pushEase(p, end)).toBeGreaterThanOrEqual(pushEase(p - 0.01, end));
    }
    // a smoothstep with no slope asked for (and nonsense is no slope)
    expect(pushEase(0.3, 0)).toBeCloseTo(0.3 * 0.3 * (3 - 0.6), 9);
    expect(pushEase(0.3, NaN)).toBe(pushEase(0.3, 0));
  });
});

// Task 6d, item 16 (final review): a throw while painting the scroll must not leave the renderer drawing into the
// painting's target, or the world's shared uniforms changed.
describe('painting the scroll', () => {
  it('restores the render target and the shared uniforms when a draw throws', async () => {
    const { Opening } = await import('./opening');
    const { shared } = await import('./materials');
    const { PerspectiveCamera, Scene } = await import('three');
    const targets: unknown[] = [];
    const gl = { FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, NO_ERROR: 0, checkFramebufferStatus: () => 2, getError: () => 0 };
    const renderer = {
      setRenderTarget: (t: unknown) => targets.push(t),
      render: () => {
        throw new Error('a lost context mid-draw');
      },
      getContext: () => gl,
      getPixelRatio: () => 1,
    };
    const opening = new Opening(renderer as never, { width: 4, height: 4 } as never, { reduced: false, view: () => ({ width: 390, height: 844 }) as never });
    const before = { res: shared.uRes.value.clone(), pp: shared.uPaperPx.value, rr: shared.uRevealR.value };
    await expect(opening.paint(new Scene(), new PerspectiveCamera(), 0.5)).rejects.toThrow('a lost context mid-draw');
    expect(targets.at(-1)).toBeNull();
    expect(shared.uRes.value.equals(before.res)).toBe(true);
    expect(shared.uPaperPx.value).toBe(before.pp);
    expect(shared.uRevealR.value).toBe(before.rr);
  });
});

// Task 8: on arrival the scroll may settle with a barely perceptible sway, still and flat by the time the visitor can
// push in (the painting's registration with the world at the hand-over is exact); none under reduced motion.
describe('the scroll settling on its nail', () => {
  it('sways a hair and dies out within about a second, exactly still from then on', () => {
    let peak = 0;
    for (let t = 0; t < SWAY_S; t += 1 / 240) peak = Math.max(peak, Math.abs(swayAt(t, 0, false)));
    // barely perceptible: the roller, ~3 units below the nail, moves under 0.015 units (~4 px at 1440 × 900)
    expect(peak).toBeGreaterThan(0.001);
    expect(peak * 3.1).toBeLessThan(0.015);
    expect(SWAY_S).toBeLessThanOrEqual(1.2);
    for (const t of [0, SWAY_S, SWAY_S + 0.5, 60]) expect(swayAt(t, 0, false)).toBe(0);
    // and it fades to nothing, never ends on a jump
    expect(Math.abs(swayAt(SWAY_S - 1 / 60, 0, false))).toBeLessThan(peak * 0.01);
  });

  // (review 8, m2: it was 0 only from push 0.02, ~17 px of scroll, fading over them)
  it('never sways under reduced motion, nor once the push has started at all', () => {
    for (let t = 0; t < SWAY_S; t += 0.05)
      for (const push of [1e-9, 1e-4, 0.01, 0.02, 0.5, 1]) {
        expect(swayAt(t, 0, true)).toBe(0);
        expect(swayAt(t, push, false), `t ${t}, push ${push}`).toBe(0);
      }
  });

  // The film reports ready (the scroll is released, the push can start) only once the scroll hangs still: so the sway
  // is over by time before any push, and the push never cuts it short.
  it('hangs still only once fully open and its sway is over (at once under reduced motion)', () => {
    expect(hangsStill(0.99, 5, false)).toBe(false);
    expect(hangsStill(1, 0, false)).toBe(false);
    expect(hangsStill(1, SWAY_S - 1e-6, false)).toBe(false);
    expect(hangsStill(1, SWAY_S, false)).toBe(true);
    expect(hangsStill(1, 0, true)).toBe(true);
    expect(hangsStill(0.5, 0, true)).toBe(false);
    // still means no sway, whatever the clock after it
    for (let t = 0; t < 3; t += 1 / 120) if (hangsStill(1, t, false)) expect(swayAt(t, 0, false)).toBe(0);
  });
});

// The wall and the cue are drawn by the stylesheet before the scene's first frame (and the calm page's opening sits on
// the same wall): its numbers are the scene's (wallCss), in its units.
describe('the stylesheet\'s wall and cue, in step with the scene', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
  const w = wallCss();
  const rule = (sel: string) => {
    const i = css.indexOf(`${sel} {`);
    expect(i, sel).toBeGreaterThan(-1);
    return css.slice(i, css.indexOf('\n  }', i));
  };

  it('draws the wall in the scene\'s units, its pool of light where the scene\'s is, in its colours', () => {
    const canvas = rule('.film-canvas');
    // one unit for the canvas and the cue, set once
    expect(css.match(/--wall-unit:[^;]*;/g)).toEqual([`--wall-unit: ${w.unit};`]);
    expect(canvas).toContain(`calc(var(--wall-unit) * ${w.radii[0]}) calc(var(--wall-unit) * ${w.radii[1]}) at 50% calc(50% - var(--wall-unit) * ${w.light})`);
    for (const stop of w.stops) expect(canvas).toContain(stop);
    expect(canvas).toContain(`${w.edge};`);
    // the veil the jump back to the start happens under, and the calm page's opening: the same wall
    expect(rule('.film-rewind')).toContain(`background: ${w.edge};`);
    const calm = css.slice(css.indexOf('& .beat[data-beat="foot"] {'));
    for (const stop of [w.stops[0], w.stops[4]]) expect(calm.slice(0, 600)).toContain(stop);
  });

  it('puts the cue just under the roller, its size in the scene\'s units', () => {
    const cue = rule('.film-cue');
    expect(cue).toContain(`--cue-under: calc(50lvh + var(--wall-unit) * ${w.cueTop});`);
    expect(cue).toContain(`--cue-above: calc(50lvh + var(--wall-unit) * ${w.cueAbove});`);
    expect(cue).toContain(`height: calc(var(--wall-unit) * ${w.cueH});`);
  });

  // Review 8, m11: a phone's toolbar hides the bottom of the large viewport the scroll is laid out in; with no room for
  // the cue under the roller in what shows, it rises to the visible bottom, never onto the roller (at most to just above
  // it, on the mount's bottom silk, under the painting: a portrait phone has no room beside the knobs).
  it('has a place just above the roller, on the bottom silk: clear of the roller and its knobs, under the painting', () => {
    const roller = rollerBox();
    expect(w.cueTop).toBeGreaterThan(roller.bottom);
    expect(w.cueAbove + w.cueH).toBeLessThan(roller.top);
    expect(w.cueAbove).toBeGreaterThan(roller.paintingBottom);
    // and beside the knobs there is no room on a portrait phone (the frame is the scroll's width there)
    expect(roller.narrowHalf - roller.half).toBeLessThan((w.cueH * 5) / 7);
  });
});
