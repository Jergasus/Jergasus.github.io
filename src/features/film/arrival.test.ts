import { describe, expect, it } from 'vitest';
import { BEATS, JOURNEY_MARKS, JOURNEY_END } from '@/content/story';
import { CUT } from './ink/path';
import { SETTLE, settleEase, settleMs, wantsSettle, type SettleAsk } from './arrival';

/*
 * Task 8, point 5: with the plaza live only at the completed arrival, a stop just short of it would leave the visitor
 * stuck; the film completes the last stretch by itself, calmly, and never fights the visitor.
 */
const hub = BEATS.find((b) => b.id === 'hub')!;
const ask = (over: Partial<SettleAsk> = {}): SettleAsk => ({ target: 0.9, from: hub.from, dir: 1, finger: false, settled: false, free: true, ...over });

describe('the arrival\'s settle', () => {
  it('completes a stop going down in the final stretch: the plaza in view, the descent not done', () => {
    expect(wantsSettle(ask())).toBe(true);
    expect(wantsSettle(ask({ target: hub.from }))).toBe(true);
    expect(wantsSettle(ask({ target: (JOURNEY_END + 1) / 2 }))).toBe(true);
  });

  it('starts after the hidden cut and the clouds: never crosses the cut', () => {
    // the final stretch starts where the plaza goes clear of cloud, after the cut
    expect(hub.from).toBeGreaterThan(CUT * JOURNEY_END);
    expect(hub.from).toBeCloseTo(JOURNEY_MARKS.plaza * JOURNEY_END, 1);
    expect(wantsSettle(ask({ target: hub.from - 1e-4 }))).toBe(false);
    expect(wantsSettle(ask({ target: CUT * JOURNEY_END }))).toBe(false);
  });

  it('never fights the visitor: not after a scroll up, not with a finger down, once per stop, not when busy, not at the end', () => {
    expect(wantsSettle(ask({ dir: -1 }))).toBe(false);
    expect(wantsSettle(ask({ dir: 0 }))).toBe(false);
    expect(wantsSettle(ask({ finger: true }))).toBe(false);
    expect(wantsSettle(ask({ settled: true }))).toBe(false);
    expect(wantsSettle(ask({ free: false }))).toBe(false);
    expect(wantsSettle(ask({ target: 1 }))).toBe(false);
  });

  it('takes 400-600 ms after a short pause, eased from rest to rest, never past its end', () => {
    expect(SETTLE.pauseMs).toBeGreaterThanOrEqual(150);
    expect(SETTLE.pauseMs).toBeLessThanOrEqual(400);
    for (const px of [1, 40, 300, 900, 4000]) {
      expect(settleMs(px)).toBeGreaterThanOrEqual(400);
      expect(settleMs(px)).toBeLessThanOrEqual(600);
    }
    expect(settleEase(0)).toBe(0);
    expect(settleEase(1)).toBe(1);
    const h = 1e-4;
    expect(settleEase(h) / h).toBeLessThan(0.01);
    expect((1 - settleEase(1 - h)) / h).toBeLessThan(0.01);
    for (let t = 0; t < 1; t += 0.01) expect(settleEase(t + 0.01)).toBeGreaterThanOrEqual(settleEase(t));
  });
});
