import { describe, expect, it } from 'vitest';
import { DRESSINGS } from './dressings';

const HEX = /^#[0-9a-f]{6}$/i;

describe('DRESSINGS', () => {
  it('has the three dressings', () => {
    expect(Object.keys(DRESSINGS).sort()).toEqual(['le-tigre-cakes', 'los-3-toboganes', 'neutral']);
  });

  it.each(Object.entries(DRESSINGS))('%s uses valid hex colours', (_id, d) => {
    for (const c of [d.facade, d.trim, d.sign.color, d.sign.glow, d.window, ...d.awning]) {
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
});
