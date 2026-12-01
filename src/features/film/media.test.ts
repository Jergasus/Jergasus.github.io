import { describe, expect, it } from 'vitest';
import { filmMedia } from './media';
import { PIECE_NAMES } from './timeline';

describe('filmMedia', () => {
  it('a portrait phone builds from the 390 shot and plays the 390 clip', () => {
    const m = filmMedia('le-tigre-cakes', 'mobile');
    expect(m.image).toBe('/film/shots/le-tigre-cakes.390.webp');
    expect(m.clip).toBe('/film/clips/le-tigre-cakes.390.mp4');
    expect(m.size).toEqual({ width: 390, height: 844 });
  });

  it('a desktop builds from the 1440 shot and plays the 1440 clip', () => {
    const m = filmMedia('los-3-toboganes', 'desktop');
    expect(m.image).toBe('/film/shots/los-3-toboganes.1440.webp');
    expect(m.clip).toBe('/film/clips/los-3-toboganes.1440.mp4');
    expect(m.size).toEqual({ width: 1440, height: 900 });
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
