import { describe, expect, it } from 'vitest';
import { LEAN, createTipLean, leanMove, leanStep } from './tipLean';

/** A pointer moving right at `speed` px/s for `moving` s with events at `events` Hz, frames at `frames` Hz; then still. */
function run(speed: number, moving: number, events: number, frames: number, total: number) {
  const s = createTipLean();
  const out: { t: number; lean: number; live: boolean }[] = [];
  let nextEvent = 0;
  for (let i = 1; i <= total * frames; i++) {
    const t = i / frames;
    while (nextEvent <= t && nextEvent <= moving) {
      leanMove(s, speed * nextEvent, 300, nextEvent);
      nextEvent += 1 / events;
    }
    const live = leanStep(s, t, 1 / frames);
    out.push({ t, lean: s.lean.x, live });
  }
  return out;
}

describe('the brush tip leans into its travel (Task 6c, motion audit 5)', () => {
  it('leans the same at 60 and 120 Hz (events and frames)', () => {
    const at = (hz: number) => run(1200, 0.4, hz, hz, 0.3).at(-1)!.lean;
    expect(at(60)).toBeGreaterThan(5);
    expect(Math.abs(at(60) - at(120))).toBeLessThan(0.6);
  });
  it('never past its cap', () => {
    expect(Math.max(...run(20000, 0.4, 120, 60, 0.4).map((o) => o.lean))).toBeLessThanOrEqual(LEAN.max + 0.5);
  });
  it('straightens once the mouse stops, and its loop ends there', () => {
    const out = run(1200, 0.3, 60, 60, 1.2);
    const stopped = out.find((o) => !o.live)!;
    expect(stopped).toBeDefined();
    expect(stopped.t).toBeLessThan(0.3 + LEAN.rest + 0.5);
    expect(stopped.lean).toBe(0);
    expect(out.at(-1)!.live).toBe(false);
  });
  it('eases in and out, never a jump of more than a few degrees a frame', () => {
    const out = run(3000, 0.3, 120, 60, 1);
    for (let i = 1; i < out.length; i++) expect(Math.abs(out[i].lean - out[i - 1].lean)).toBeLessThan(4);
  });
});
