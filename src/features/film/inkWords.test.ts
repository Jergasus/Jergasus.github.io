import { describe, expect, it } from 'vitest';
import { INK_REACH, boxDistance, inkAmount } from './inkWords';

describe('the cursor in ink on words', () => {
  it('lights a word fully under the cursor, less further off, not at all beyond its reach', () => {
    expect(inkAmount(0)).toBe(1);
    expect(inkAmount(INK_REACH / 2)).toBeGreaterThan(inkAmount(INK_REACH * 0.8));
    expect(inkAmount(INK_REACH)).toBe(0);
    expect(inkAmount(INK_REACH * 3)).toBe(0);
  });
  it('measures from the word\'s box (0 inside it)', () => {
    const r = { left: 10, top: 10, right: 110, bottom: 40 };
    expect(boxDistance(50, 20, r)).toBe(0);
    expect(boxDistance(0, 20, r)).toBe(10);
    expect(boxDistance(113, 44, r)).toBe(5);
  });
});
