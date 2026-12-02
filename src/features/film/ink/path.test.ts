import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JOURNEY_MARKS } from '@/content/story';
import { hubPose } from '../hub';
import { HANDOFF, POND } from '../plaza';
import { createFrame, type CameraPose, type Layout } from '../timeline';
import { CUT, SWAP, atmosphere, createInkPath, toPlaza, type InkData } from './path';

/*
 * The ink journey's camera (spec §8i): a pure function of the journey's progress u. It pushes into the
 * hanging scroll's painting (u < SWAP), climbs a SHORT way up the stairs through the torii, never leaving
 * them and never rolling, into the clouds; a hidden cut (CUT) inside the densest cloud moves it above the
 * plaza, and it sinks onto the hub's hand-off camera as the clouds part.
 */
const raw = JSON.parse(readFileSync(resolve(process.cwd(), 'public/film/ink/data.json'), 'utf8')) as InkData;
const data = toPlaza(raw);
const path = createInkPath(data);
const LAYOUTS: Layout[] = ['mobile', 'desktop'];
const us = (from: number, to: number, step = 1e-3) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.min(from + i * step, to));
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The stairs' centreline: the torii of the tunnel, in walking order (each stands on the stairs). */
const gates = data.torii.filter((t) => !t.gate).map((t) => t.p).sort((a, b) => b[2] - a[2]);
/** The stair line at a z: interpolated between the gates around it. */
function stairAt(z: number): [number, number] | null {
  for (let i = 0; i < gates.length - 1; i++) {
    const [a, b] = [gates[i], gates[i + 1]];
    if (z <= a[2] && z >= b[2]) {
      const t = (a[2] - z) / (a[2] - b[2]);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
  }
  return null;
}

describe('the path\'s marks are the story\'s', () => {
  it('the push ends and the cut falls where the beats change', () => {
    expect(SWAP).toBe(JOURNEY_MARKS.swap);
    expect(CUT).toBe(JOURNEY_MARKS.cut);
  });
});

describe('the ink world in the plaza\'s coordinates', () => {
  it('puts the plaza where the hub has it: the hand-off cameras and the pond', () => {
    const dir = (p: readonly number[], t: readonly number[]) => {
      const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      return d.map((x) => x / l);
    };
    for (const [cam, layout] of [[data.cameras.land, 'desktop'], [data.cameras.port, 'mobile']] as const) {
      expect(dist(cam.p, HANDOFF[layout].position), layout).toBeLessThan(2e-3);
      // the same view (the export's target is another point on the same ray)
      expect(dist(dir(cam.p, cam.t), dir(HANDOFF[layout].position, HANDOFF[layout].target)), layout).toBeLessThan(1e-3);
    }
    expect(Math.hypot(data.pond.c[0] - POND.centre[0], data.pond.c[2] - POND.centre[2])).toBeLessThan(2e-3);
  });

  it('does not change the exported data it was given', () => {
    expect(raw.cameras.land.p[1]).toBeGreaterThan(40);
  });
});

describe.each(LAYOUTS)('the journey camera (%s)', (layout) => {
  const pose = (u: number, out?: CameraPose) => path.pose(u, layout, out);

  it('is pure: the same u gives the same pose, whatever came before, filling a given pose in place', () => {
    const out = createFrame().camera;
    for (const u of [0.9, 0.2, 0.61, 0.05]) pose(u, out);
    expect(pose(0.4, out)).toBe(out);
    expect(out).toEqual(pose(0.4));
  });

  it('never rolls: up is always +y, and it never looks straight up or down', () => {
    for (const u of us(0, 1)) {
      const p = pose(u);
      expect(p.roll, `u ${u}`).toBe(0);
      const f = [p.target[0] - p.position[0], p.target[1] - p.position[1], p.target[2] - p.position[2]];
      expect(Math.abs(f[1]) / Math.hypot(...f), `u ${u}`).toBeLessThan(0.9);
    }
  });

  it('holds the foot through the push into the painting (the painting is that view)', () => {
    for (const u of us(0, SWAP, 0.01)) expect(pose(u)).toEqual(pose(SWAP));
  });

  it('never leaves the stairs before the cut: at eye height over them, never off their line', () => {
    let onStairs = 0;
    for (const u of us(SWAP, CUT - 1e-6)) {
      const [x, y, z] = pose(u).position;
      const s = stairAt(z);
      if (!s) {
        // the forecourt before the first gate: on the path's line, at eye height over the paving
        expect(z, `u ${u}`).toBeGreaterThan(gates[0][2]);
        expect(Math.abs(x - gates[0][0]), `u ${u}`).toBeLessThan(1);
        expect(y - gates[0][1], `u ${u}`).toBeGreaterThan(1.2);
        expect(y - gates[0][1], `u ${u}`).toBeLessThan(2.2);
        continue;
      }
      onStairs++;
      expect(Math.abs(x - s[0]), `u ${u} lateral`).toBeLessThan(1);
      expect(y - s[1], `u ${u} eye height`).toBeGreaterThan(1.0);
      expect(y - s[1], `u ${u} eye height`).toBeLessThan(2.6);
    }
    expect(onStairs).toBeGreaterThan(100);
  });

  it('climbs only a short way (≤ 45 m of stairs, after the forecourt) before the clouds take it', () => {
    let climbed = 0;
    let prev = pose(SWAP).position;
    for (const u of us(SWAP, CUT - 1e-6)) {
      const p = pose(u).position;
      if (stairAt(p[2])) climbed += dist(prev, p);
      prev = p;
    }
    expect(climbed).toBeGreaterThan(15);
    expect(climbed).toBeLessThan(45);
  });

  it('moves continuously, except for the one hidden cut, inside the densest cloud', () => {
    let prev = pose(0);
    const jumps: number[] = [];
    for (const u of us(0, 1, 5e-4)) {
      const p = pose(u);
      if (dist(prev.position, p.position) > 0.6) jumps.push(u);
      prev = p;
    }
    expect(jumps).toHaveLength(1);
    expect(Math.abs(jumps[0] - CUT)).toBeLessThan(1e-3);
    // at the cut the view is almost all paper: the world fades within a few metres, and the plaza's clouds are dense
    const before = atmosphere(CUT - 1e-4);
    expect(before.fogUp[1]).toBeLessThan(5);
    expect(before.fogUp[2]).toBe(1);
    expect(atmosphere(CUT).plazaClouds).toBe(1);
  });

  it('lands exactly on the hub\'s hand-off camera at the end of the journey', () => {
    const end = pose(1);
    const hub = hubPose(layout, { x: 0, z: 0 });
    expect(dist(end.position, hub.position)).toBeLessThan(1e-6);
    expect(dist(end.target, hub.target)).toBeLessThan(1e-6);
    expect(end.fov).toBe(hub.fov);
    expect(end.cover).toBe(hub.cover);
  });
});

describe('the atmosphere along the journey', () => {
  it('paints the world in from the painting\'s edge as the climb starts, all of it from the cut on', () => {
    expect(atmosphere(0).revealR).toBe(atmosphere(SWAP - 1e-6).revealR);
    expect(atmosphere(0.3).revealR).toBeGreaterThan(atmosphere(SWAP).revealR);
    expect(atmosphere(CUT).revealR).toBeGreaterThanOrEqual(90);
  });

  it('closes the climb into the cloud sea, then parts the plaza\'s clouds as the camera sinks', () => {
    expect(atmosphere(0.2).fogUp[2]).toBe(0);
    expect(atmosphere(0.5).fogUp[2]).toBe(1);
    expect(atmosphere(0.5).climbClouds).toBe(1);
    expect(atmosphere(0.7).climbClouds).toBe(0);
    expect(atmosphere(0.95).plazaClouds).toBeLessThan(1);
    expect(atmosphere(1).plazaClouds).toBe(0);
    expect(atmosphere(1).fogUp[2]).toBe(0);
  });

  it('is pure and fills a given object in place', () => {
    const out = atmosphere(0.4);
    expect(atmosphere(0.4, atmosphere(0.9))).toEqual(out);
  });
});
