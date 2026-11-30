import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOREN_TINT, PALETTE } from './palette';

const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1]?.toLowerCase();

describe('palette', () => {
  it('uses the CSS night tokens, so the HTML and the 3D are one world', () => {
    expect(PALETTE.night).toBe(token('night'));
    expect(PALETTE.night2).toBe(token('night-2'));
    expect(PALETTE.lantern).toBe(token('lantern'));
    expect(PALETTE.paper).toBe(token('paper'));
    expect(PALETTE.ink).toBe(token('ink'));
    expect(PALETTE.torii).toBe(token('torii'));
  });

  it('tints a noren for every stall theme', () => {
    for (const theme of ['sweets', 'games', 'omikuji', 'ball', 'masks', 'closed'] as const) {
      expect(NOREN_TINT[theme]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
