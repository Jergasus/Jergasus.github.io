import { describe, expect, it } from 'vitest';
import { projects } from './projects';
import { STOP_ORDER, stalls } from './stalls';

describe('stalls', () => {
  it('has six stalls in street order', () => {
    expect(stalls.map((s) => s.id)).toEqual([
      'le-tigre-cakes',
      'questday',
      'sakurai',
      'rally-voley',
      'yokaido',
      'tu-negocio',
    ]);
  });

  it('numbers the first five stalls and leaves the last one blank', () => {
    expect(stalls.map((s) => s.numeral)).toEqual(['一', '二', '三', '四', '五', null]);
  });

  it('alternates sides starting on the left', () => {
    expect(stalls.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
  });

  it('gives each stall its theme', () => {
    expect(stalls.map((s) => s.theme)).toEqual([
      'sweets',
      'games',
      'omikuji',
      'ball',
      'masks',
      'closed',
    ]);
  });

  it('gives each stall its screen kind', () => {
    expect(stalls.map((s) => s.screen)).toEqual(['video', 'video', 'video', 'still', 'none', 'none']);
  });

  it('points every project stall at a real project', () => {
    const slugs = projects.map((p) => p.slug);
    for (const stall of stalls) {
      if (stall.project !== null) expect(slugs).toContain(stall.project);
    }
  });

  it('orders the stops from the entrance to the shrine', () => {
    expect(STOP_ORDER).toHaveLength(8);
    expect(STOP_ORDER[0]).toBe('entrance');
    expect(STOP_ORDER[STOP_ORDER.length - 1]).toBe('shrine');
    expect(STOP_ORDER.slice(1, -1)).toEqual(stalls.map((s) => s.id));
  });
});
