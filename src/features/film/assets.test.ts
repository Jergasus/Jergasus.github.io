import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import shots from '@/content/shots/le-tigre-cakes.json';
import { PIECE_NAMES, SHOT_LAYOUT } from './timeline';

describe('the build shots (scripts/capture-shots.ts)', () => {
  it.each(Object.entries(SHOT_LAYOUT))('%s uses a shot that exists, with every piece inside the screen', (layout, size) => {
    const shot = shots[size];
    expect(shot, layout).toBeDefined();
    const file = resolve(process.cwd(), 'public', shot.image.replace(/^\//, ''));
    expect(existsSync(file), file).toBe(true);
    expect(statSync(file).size).toBeLessThan(400_000);
    for (const name of PIECE_NAMES) {
      const [x0, y0, x1, y1] = shot.slices[name];
      expect(x0, name).toBeGreaterThanOrEqual(0);
      expect(y0, name).toBeGreaterThanOrEqual(0);
      expect(x1, name).toBeLessThanOrEqual(1);
      expect(y1, name).toBeLessThanOrEqual(1);
      expect(x1, name).toBeGreaterThan(x0);
      expect(y1, name).toBeGreaterThan(y0);
    }
  });

  it('the phone shot is the 390 px first screen', () => {
    expect(shots['390']).toMatchObject({ width: 390, height: 844 });
    expect(shots['1440']).toMatchObject({ width: 1440, height: 900 });
  });
});
