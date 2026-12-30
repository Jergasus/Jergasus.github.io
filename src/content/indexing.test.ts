import { describe, expect, it } from 'vitest';
import { isNoindex, robotsFor } from './indexing';

describe('the noindex switch', () => {
  it('keeps the site out of search unless SITE_NOINDEX is exactly "false"', () => {
    for (const value of [undefined, '', 'true', '1', '0', 'no', 'FALSE', 'False', ' false', 'false ']) {
      expect(isNoindex(value), JSON.stringify(value)).toBe(true);
    }
    expect(isNoindex('false')).toBe(false);
  });

  it('gives the robots metadata: noindex and nofollow, or nothing at all once it is switched off', () => {
    expect(robotsFor(undefined)).toEqual({ index: false, follow: false });
    expect(robotsFor('false')).toBeUndefined();
  });
});
