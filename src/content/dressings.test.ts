import { describe, expect, it } from 'vitest';
import { FEATURED } from './story';
import { DRESSINGS, doorColor, dressingOf } from './dressings';

const HEX = /^#[0-9a-f]{6}$/i;

describe('DRESSINGS', () => {
  it('has the three dressings', () => {
    expect(Object.keys(DRESSINGS).sort()).toEqual(['le-tigre-cakes', 'los-3-toboganes', 'neutral']);
  });

  it.each(Object.entries(DRESSINGS))('%s uses valid hex colours', (_id, d) => {
    for (const c of [d.facade, d.trim, doorColor(d), d.sign.color, d.sign.glow, d.window, ...d.awning]) {
      expect(c).toMatch(HEX);
    }
  });

  it('reads TU NEGOCIO / EL TEU NEGOCI / YOUR BUSINESS on the neutral sign', () => {
    expect(DRESSINGS.neutral.sign.text).toEqual({ es: 'TU NEGOCIO', ca: 'EL TEU NEGOCI', en: 'YOUR BUSINESS' });
  });

  it('shows the client names in every locale on the case signs', () => {
    for (const [id, name] of [['le-tigre-cakes', 'LE TIGRE'], ['los-3-toboganes', 'LOS TRES TOBOGANES']] as const) {
      expect(DRESSINGS[id].sign.text).toEqual({ es: name, ca: name, en: name });
    }
  });

  it('has non-empty sign text everywhere and the right font', () => {
    for (const d of Object.values(DRESSINGS)) {
      for (const t of Object.values(d.sign.text)) expect(t.length).toBeGreaterThan(0);
    }
    expect(DRESSINGS['los-3-toboganes'].sign.font).toBe('serif');
    expect(DRESSINGS.neutral.sign.font).toBe('display');
    expect(DRESSINGS['le-tigre-cakes'].sign.font).toBe('display');
  });

  it('paints the Los 3 Toboganes door burgundy (esc-4) and every other door in its trim', () => {
    expect(doorColor(DRESSINGS['los-3-toboganes'])).toBe('#5e1b1d');
    expect(doorColor(DRESSINGS.neutral)).toBe(DRESSINGS.neutral.trim);
    expect(doorColor(DRESSINGS['le-tigre-cakes'])).toBe(DRESSINGS['le-tigre-cakes'].trim);
  });

  it('stripes the neutral awning cream and terracotta (esc-1, esc-5)', () => {
    expect(DRESSINGS.neutral.awning).toEqual(['#f2f0ec', '#e07a55']);
  });

  it('builds Le Tigre in near-black charcoal, not purple (esc-3)', () => {
    for (const c of [DRESSINGS['le-tigre-cakes'].facade, DRESSINGS['le-tigre-cakes'].trim]) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      expect(Math.max(r, g, b), c).toBeLessThan(0x40);
      expect(Math.max(r, g, b) - Math.min(r, g, b), c).toBeLessThanOrEqual(0x0b);
    }
  });

  it('dresses every featured case (the film builds a shop for each from its data)', () => {
    for (const slug of FEATURED) expect(Object.keys(DRESSINGS), slug).toContain(slug);
    for (const slug of FEATURED) expect(dressingOf(slug), slug).toBe(slug);
  });

  it('has no dressing for anything else: a missing one is null, never a crash (nor the neutral sign)', () => {
    expect(dressingOf('questday')).toBeNull();
    expect(dressingOf('neutral')).toBeNull();
    expect(dressingOf('toString')).toBeNull();
  });
});
