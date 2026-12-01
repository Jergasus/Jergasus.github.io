import { describe, expect, it } from 'vitest';
import { BEATS, CASES, PRODUCTS, SECTION_ORDER, caseBackdrop } from './showcase';

const beat = (id: string) => {
  const found = BEATS.find((b) => b.id === id);
  if (!found) throw new Error(`no beat ${id}`);
  return found;
};

describe('showcase beats', () => {
  it('has 7 beats in section order', () => {
    const ids = ['hero', 'opening', 'le-tigre-cakes', 'los-3-toboganes', 'process', 'products', 'contact'];
    expect(BEATS.map((b) => b.id)).toEqual(ids);
    expect(SECTION_ORDER).toEqual(ids);
  });

  it('assigns one backdrop per beat', () => {
    expect(BEATS.map((b) => b.backdrop)).toEqual(['navy', 'dusk', 'plum', 'terracotta', 'mist', 'cream', 'ember']);
  });

  it('keeps the hero shop closed, dark and neutral', () => {
    const rest = { shutter: 0, door: 0, explode: 0, lights: 0, dressing: 'neutral', screen: null, visible: true };
    expect(beat('hero').from).toEqual(rest);
    expect(beat('hero').to).toEqual(rest);
  });

  it('opens the shutter and lights up in the opening', () => {
    const { from, to } = beat('opening');
    expect([from.shutter, to.shutter]).toEqual([0, 1]);
    expect([from.lights, to.lights]).toEqual([0, 1]);
  });

  it('dresses the shop and plays the screen on the case beats', () => {
    for (const slug of CASES) {
      for (const state of [beat(slug).from, beat(slug).to]) {
        expect(state.dressing).toBe(slug);
        expect(state.screen).toBe(slug);
        expect(state.shutter).toBe(1);
        expect(state.lights).toBe(1);
      }
    }
  });

  it('explodes the shop in the process beat', () => {
    const { from, to } = beat('process');
    expect([from.explode, to.explode]).toEqual([0, 1]);
  });

  it('hides the shop in the products beat', () => {
    expect(beat('products').from.visible).toBe(false);
    expect(beat('products').to.visible).toBe(false);
  });

  it('opens the door in the contact beat', () => {
    const { from, to } = beat('contact');
    expect([from.door, to.door]).toEqual([0, 1]);
    expect(to.visible).toBe(true);
  });

  it('lists the cases and the products', () => {
    expect(CASES).toEqual(['le-tigre-cakes', 'los-3-toboganes']);
    expect(PRODUCTS).toEqual(['questday', 'sakurai', 'rally-voley']);
  });
});

describe('caseBackdrop', () => {
  it('a client case keeps its home colour block, the products sit on cream or mist', () => {
    expect(caseBackdrop('le-tigre-cakes')).toBe(beat('le-tigre-cakes').backdrop);
    expect(caseBackdrop('los-3-toboganes')).toBe(beat('los-3-toboganes').backdrop);
    for (const slug of PRODUCTS) expect(['cream', 'mist']).toContain(caseBackdrop(slug));
  });
});
