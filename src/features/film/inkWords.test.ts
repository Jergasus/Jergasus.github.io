import { describe, expect, it } from 'vitest';
import { INK_REACH, WET, boxDistance, contrast, inkAmount, mixRgb, parseRgb, wetInkTo } from './inkWords';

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

describe('wet ink only ever raises a word\'s contrast', () => {
  it('reads colours and measures contrast as WCAG does', () => {
    expect(parseRgb('rgb(255, 255, 255)')).toEqual([255, 255, 255, 1]);
    expect(parseRgb('rgba(10, 20, 30, 0.5)')).toEqual([10, 20, 30, 0.5]);
    expect(parseRgb('color(srgb 1 0.5 0 / 0.25)')).toEqual([255, 127.5, 0, 0.25]);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
  });
  it('dark ink on a light ground darkens, a light word on a dark ground brightens: never less contrast', () => {
    const cases: [number[], number[]][] = [
      [[154, 146, 134], [242, 233, 213]], // grey on washi
      [[154, 146, 134], [19, 16, 14]], // the same grey on the scroll's dark wall
      [[201, 198, 210], [14, 10, 21]], // soft paper on the footer's night
      [[20, 17, 15], [250, 246, 236]], // ink on paper
      [[0, 0, 0], [60, 60, 60]], // dark on a darkish ground: deeper, never through the ground
      [[150, 150, 150], [180, 180, 180]], // the low-contrast middle
    ];
    for (const [text, ground] of cases) {
      const to = wetInkTo(text, ground);
      for (const a of [0.25, 0.5, 1]) {
        const lit = mixRgb(text, to, a * WET);
        expect(contrast(lit, ground), `${text} on ${ground} at ${a}`).toBeGreaterThanOrEqual(contrast(text, ground) - 1e-9);
      }
    }
  });
});
