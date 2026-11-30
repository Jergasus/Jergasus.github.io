import { describe, expect, it } from 'vitest';
import { pickTier, TIER_SETTINGS } from './tier';

const base = { reducedMotion: false, webgl: true, deviceMemory: undefined as number | undefined };

describe('pickTier', () => {
  it('is static for reduced motion', () => expect(pickTier({ ...base, reducedMotion: true })).toBe('static'));
  it('is static without webgl', () => expect(pickTier({ ...base, webgl: false })).toBe('static'));
  it('is lite on 2 GB', () => expect(pickTier({ ...base, deviceMemory: 2 })).toBe('lite'));
  it('is full on 4 GB', () => expect(pickTier({ ...base, deviceMemory: 4 })).toBe('full'));
  it('is full when unknown', () => expect(pickTier(base)).toBe('full'));
});

describe('TIER_SETTINGS', () => {
  it('caps dpr', () => {
    expect(TIER_SETTINGS.full.dpr[1]).toBeLessThanOrEqual(1.5);
    expect(TIER_SETTINGS.lite.dpr).toEqual([1, 1]);
  });

  it('sets the life layer per tier: lite has fewer people and fireflies, and no smoke', () => {
    expect(TIER_SETTINGS.full).toMatchObject({ crowd: 24, fireflies: 120, life: 'full' });
    expect(TIER_SETTINGS.lite).toMatchObject({ crowd: 10, fireflies: 40, life: 'reduced' });
  });
});
