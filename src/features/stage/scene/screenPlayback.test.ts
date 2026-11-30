import { describe, expect, it } from 'vitest';
import { classifyPlayError } from './screenPlayback';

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
