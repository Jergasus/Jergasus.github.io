import { describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { HUB } from './hub';
import { FWD, HANDOFF, PLAZA_PLACES, POND, RIGHT } from './plaza';
import plaza from './plaza.camera.json';

/*
 * The plaza's numbers (plaza.ts) are the Blender layout's (art/blender camera.json, kept here as
 * plaza.camera.json: the layout the ink world's export places its stalls on, ink/stalls.test.ts): the hub's
 * mechanics, the page and the venue must agree.
 */
const LAYOUTS = ['mobile', 'desktop'] as const;
const close = (a: readonly number[], b: readonly number[], digits = 4) => a.forEach((v, i) => expect(v, `[${i}]`).toBeCloseTo(b[i], digits));

describe('plaza.ts is the Blender plaza (camera.json)', () => {
  it('the plaza\'s axes', () => {
    close(RIGHT, plaza.env.right, 9);
    close(FWD, plaza.env.fwd, 9);
  });

  it('every place of both wings, in the script\'s order, and who stands there', () => {
    expect(PLAZA_PLACES).toHaveLength(plaza.slots.length);
    PLAZA_PLACES.forEach((p, i) => {
      const s = plaza.slots[i];
      expect(p.wing).toBe(s.wing);
      expect(p.k).toBe(s.k);
      close(p.position, s.position, 4);
      expect(p.yaw).toBeCloseTo(s.yaw, 3);
    });
    // The app fills the places as the script does: the same project on the same place.
    for (const s of plaza.slots) {
      const slot = HUB.find((h) => h.slug === s.slug && Math.abs(h.x - s.position[0]) < 1e-3);
      if (s.slug) expect(slot, s.slug).toBeDefined();
      else expect(HUB.some((h) => h.kind === 'spare' && Math.abs(h.x - s.position[0]) < 1e-3)).toBe(true);
    }
    expect(plaza.slots.filter((s: { slug: string | null }) => s.slug).length).toBe(projects.length);
  });

  it('the pond', () => {
    close(POND.centre, plaza.pond.centre, 6);
    expect(POND.ra).toBe(plaza.pond.ra);
    expect(POND.rb).toBe(plaza.pond.rb);
  });

  it.each(LAYOUTS)('the %s hand-off camera', (layout) => {
    const L = plaza.layouts[layout];
    expect(HANDOFF[layout].size).toEqual(L.size);
    expect(HANDOFF[layout].fov).toBeCloseTo(L.fov, 4);
    close(HANDOFF[layout].position, L.position, 4);
    close(HANDOFF[layout].target, L.target, 4);
  });
});
