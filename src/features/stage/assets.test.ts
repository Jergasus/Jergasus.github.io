import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The sites that play in the shop window: a clip and a poster each, plus one still. */
const SCREENS = resolve(process.cwd(), 'public/stage/screens');
const MAX_CLIP_BYTES = 1_258_291;

describe('shop window screens', () => {
  it.each(['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai'])('%s has a clip within 1.2 MB and a poster', (id) => {
    const clip = resolve(SCREENS, `${id}.mp4`);
    expect(existsSync(clip), `${id}.mp4`).toBe(true);
    expect(statSync(clip).size).toBeLessThanOrEqual(MAX_CLIP_BYTES);
    expect(existsSync(resolve(SCREENS, `${id}.webp`)), `${id}.webp`).toBe(true);
  });

  it('shows Rally Voley as a still', () => {
    expect(existsSync(resolve(SCREENS, 'rally-voley.webp'))).toBe(true);
  });
});
