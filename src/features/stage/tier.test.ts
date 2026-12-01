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

  it('fakes a bloom on full only, and never posts', () => {
    expect(TIER_SETTINGS.full.bloom).toBe(true);
    expect(TIER_SETTINGS.lite.bloom).toBe(false);
  });

  it('antialiases on full only', () => {
    expect(TIER_SETTINGS.full.antialias).toBe(true);
    expect(TIER_SETTINGS.lite.antialias).toBe(false);
  });

  it('plays clips on full and posters on lite', () => {
    expect(TIER_SETTINGS.full.screens).toBe('video');
    expect(TIER_SETTINGS.lite.screens).toBe('poster');
  });
});
