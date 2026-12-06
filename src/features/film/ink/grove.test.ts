import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HUB, coverFov } from '../hub';
import { HANDOFF } from '../plaza';
import { GROVE_KEEP, balanceGrove, groveView, keepsClear, sideWeights, type TreeRow } from './grove';
import { toPlaza, type InkData } from './path';

/*
 * Owner (Task 5e): "que en la plaza a ambos lados hayan muchos árboles, porque ahora a la derecha hay más que a
 * la izquierda". The clearing is ringed by forest on both sides, and no tree ever stands in what must stay in view.
 */
const data = toPlaza(JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData);
const raw = data.trees as TreeRow[];
const flat = () => 0;
const VIEWS = [groveView('desktop'), groveView('mobile')];
const within = (a: number, b: number, share: number) => Math.min(a, b) >= Math.max(a, b) * (1 - share);

describe('the plaza\'s grove', () => {
  // the wide view, as the owner saw it (a phone's narrow view frames little of the grove's sides)
  it('was lopsided as exported, in the wide view (the case the owner saw)', () => {
    const w = sideWeights(raw.filter((t) => keepsClear(t, GROVE_KEEP)), groveView('desktop'));
    expect(within(w.left.ink, w.right.ink, 0.15) && within(w.left.n, w.right.n, 0.15)).toBe(false);
  });

  for (const layout of ['desktop', 'mobile'] as const) {
    const view = groveView(layout);

    it(`carries the same count and the same ink on both sides of the view, within 15 % (${layout})`, () => {
      const w = sideWeights(balanceGrove(raw, GROVE_KEEP, VIEWS, flat), view);
      expect(within(w.left.n, w.right.n, 0.15), JSON.stringify(w)).toBe(true);
      expect(within(w.left.ink, w.right.ink, 0.15), JSON.stringify(w)).toBe(true);
    });
  }

  it('keeps every tree out of the clearing, the stair path and the view of the stalls', () => {
    const grove = balanceGrove(raw, GROVE_KEEP, VIEWS, flat);
    for (const t of grove) expect(keepsClear(t, GROVE_KEEP), `tree ${t.map((v) => v.toFixed(1))}`).toBe(true);
    // every stall and the pond lie inside the clearing that is kept clear
    const c = GROVE_KEEP.clearing;
    for (const s of HUB) {
      expect(s.x > c.x0 + 2 && s.x < c.x1 - 2, `slot ${s.slug}`).toBe(true);
      expect(s.z > c.z0 + 2 && s.z < c.z1 - 2, `slot ${s.slug}`).toBe(true);
    }
  });

  it('stays a grove, not a wall: it adds trees, but no more than the export has near the plaza', () => {
    const before = raw.filter((t) => keepsClear(t, GROVE_KEEP)).length;
    const after = balanceGrove(raw, GROVE_KEEP, VIEWS, flat).length;
    expect(after).toBeGreaterThan(before);
    expect(after - before).toBeLessThan(80);
  });

  it('is deterministic', () => {
    expect(balanceGrove(raw, GROVE_KEEP, VIEWS, flat)).toEqual(balanceGrove(raw, GROVE_KEEP, VIEWS, flat));
  });

  it('reads its view from the plaza\'s hand-off camera', () => {
    const v = groveView('desktop');
    expect(v.position).toEqual(HANDOFF.desktop.position);
    expect(v.fov).toBeCloseTo(coverFov(HANDOFF.desktop.fov, HANDOFF.desktop.size[0] / HANDOFF.desktop.size[1], 1440 / 900), 6);
  });
});
