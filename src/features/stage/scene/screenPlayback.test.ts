import { describe, expect, it } from 'vitest';
import { classifyPlayError, screenLevel } from './screenPlayback';

const named = (name: string) => Object.assign(new Error(name), { name });

describe('classifyPlayError', () => {
  it('does not fail the screen when pause() interrupted play() (AbortError)', () => {
    expect(classifyPlayError(named('AbortError'))).toBe('retry');
  });
  it('falls back to the poster when autoplay is refused', () => {
    expect(classifyPlayError(named('NotAllowedError'))).toBe('poster');
  });
  it('falls back to the poster when the source is unsupported', () => {
    expect(classifyPlayError(named('NotSupportedError'))).toBe('poster');
  });
  it('treats anything unknown as transient', () => {
    expect(classifyPlayError(undefined)).toBe('retry');
    expect(classifyPlayError('boom')).toBe('retry');
  });
});

describe('screenLevel', () => {
  it('is dark with nothing in the window', () => {
    expect(screenLevel({ screen: null, lights: 1, dressingMix: 0 })).toBe(0);
  });
  it('follows the lights', () => {
    expect(screenLevel({ screen: 'le-tigre-cakes', lights: 1, dressingMix: 0 })).toBe(1);
    expect(screenLevel({ screen: 'le-tigre-cakes', lights: 0.4, dressingMix: 0 })).toBeCloseTo(0.4, 9);
  });
  it('fades to dark glass at the middle of a dressing hand-over and back', () => {
    const at = (mix: number) => screenLevel({ screen: 'los-3-toboganes', lights: 1, dressingMix: mix });
    expect(at(0.5)).toBe(0);
    expect(at(0.25)).toBeCloseTo(0.5, 9);
    expect(at(0.75)).toBeCloseTo(0.5, 9);
    expect(at(1)).toBe(1);
  });
});
