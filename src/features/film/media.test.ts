import { describe, expect, it } from 'vitest';
import { filmMedia } from './media';
import { PIECE_NAMES } from './timeline';

describe('filmMedia', () => {
  it('a portrait phone builds from the 390 shot', () => {
    const m = filmMedia('le-tigre-cakes', 'mobile');
    expect(m.image).toBe('/film/shots/le-tigre-cakes.390.webp');
    expect(m.size).toEqual({ width: 390, height: 844 });
  });

  it('a desktop builds from the 1440 shot', () => {
    const m = filmMedia('los-3-toboganes', 'desktop');
    expect(m.image).toBe('/film/shots/los-3-toboganes.1440.webp');
    // (cropped to its hero's end, at the desktop's width: fix round 1, m6; the sheet takes its ratio, Paper.ts)
    expect(m.size).toEqual({ width: 1440, height: 785 });
  });

  it('gives a slice per piece, from the data (the slices change with the layout)', () => {
    const phone = filmMedia('le-tigre-cakes', 'mobile');
    const desk = filmMedia('le-tigre-cakes', 'desktop');
    for (const name of PIECE_NAMES) {
      expect(phone.slices[name]).toHaveLength(4);
      expect(desk.slices[name]).toHaveLength(4);
    }
    expect(phone.slices.hero).not.toEqual(desk.slices.hero);
  });
});
