import { describe, expect, it } from 'vitest';
import { HUD_GLYPHS, decodeText, hudSide } from './hud';

describe('decodeText (the build HUD labels decode in)', () => {
  const text = 'BOTONES ✓';

  it('is empty before it starts and the exact text once done', () => {
    expect(decodeText(text, 0)).toBe('');
    expect(decodeText(text, -1)).toBe('');
    expect(decodeText(text, 1)).toBe(text);
    expect(decodeText(text, 2)).toBe(text);
  });

  it('is a pure function of its progress', () => {
    for (const t of [0.1, 0.33, 0.5, 0.77]) expect(decodeText(text, t)).toBe(decodeText(text, t));
  });

  it('shows random glyphs that settle into the letters, left to right, spaces kept', () => {
    const mid = decodeText('CABECERA', 0.5);
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.length).toBeLessThanOrEqual(8);
    expect(mid).not.toBe('CABECERA'.slice(0, mid.length));
    for (const c of mid) expect(HUD_GLYPHS + 'CABECERA').toContain(c);
    // Once every character is typed, the settled ones are a prefix of the text.
    const late = decodeText('CABECERA', 0.8);
    expect(late).toHaveLength(8);
    expect(late.startsWith('CABE')).toBe(true);
    expect(decodeText('A B', 0.6)[1]).toBe(' ');
    // The tick settles last.
    expect(decodeText(text, 0.95).endsWith('✓')).toBe(false);
  });

  it('flickers: the scramble changes as the progress moves', () => {
    const seen = new Set([0.4, 0.42, 0.44, 0.46, 0.48].map((t) => decodeText('IMAGEN', t)));
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('hudSide (a label never leaves the view)', () => {
  it('keeps the preferred side when it fits, and flips when it does not', () => {
    expect(hudSide(300, 1440, 120, 'right')).toBe('right');
    expect(hudSide(1400, 1440, 120, 'right')).toBe('left');
    expect(hudSide(40, 390, 120, 'left')).toBe('right');
    expect(hudSide(200, 390, 120, 'left')).toBe('left');
  });
});
