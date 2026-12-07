import { describe, expect, it } from 'vitest';
import { wantsHint } from './plazaHint';

describe('the plaza\'s touch hint (Task 6d, item 7)', () => {
  it('is for a touch device, without reduced motion, once a session', () => {
    expect(wantsHint({ coarse: true, reduced: false, seen: false })).toBe(true);
    expect(wantsHint({ coarse: false, reduced: false, seen: false })).toBe(false);
    expect(wantsHint({ coarse: true, reduced: true, seen: false })).toBe(false);
    expect(wantsHint({ coarse: true, reduced: false, seen: true })).toBe(false);
  });
});
