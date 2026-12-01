import { describe, expect, it } from 'vitest';
import { BEATS, SECTION_ORDER } from '@/content/showcase';
import { POSES, frameAt, sectionProgress, type Layout } from './director';

const smooth = (x: number) => x * x * (3 - 2 * x);
const VH = 1000;
/** Three stacked 1000px sections whose first top sits at `y`. */
const stack = (y: number, heights = [1000, 1000, 1000]) => {
  let top = y;
  return heights.map((height) => {
    const r = { top, height };
    top += height;
    return r;
  });
};

describe('sectionProgress', () => {
  it('is 0 when a section top crosses the centre and 1 at its bottom', () => {
    expect(sectionProgress(stack(500), VH)).toEqual({ index: 0, progress: 0 });
    expect(sectionProgress(stack(500 - 1000), VH)).toEqual({ index: 0, progress: 1 });
    const mid = sectionProgress(stack(0), VH);
    expect(mid.index).toBe(0);
    expect(mid.progress).toBeCloseTo(0.5, 6);
    const next = sectionProgress(stack(-501), VH);
    expect(next.index).toBe(1);
    expect(next.progress).toBeCloseTo(0.001, 6);
  });
  it('clamps above the first and below the last section', () => {
    expect(sectionProgress(stack(900), VH)).toEqual({ index: 0, progress: 0 });
    expect(sectionProgress(stack(-9000), VH)).toEqual({ index: 2, progress: 1 });
  });
  it('skips zero-height rects but keeps full-list indices', () => {
    const rects = [{ top: 0, height: 1000 }, { top: 1000, height: 0 }, { top: 1000, height: 1000 }];
    const r = sectionProgress(rects, 2800);
    expect(r.index).toBe(2);
    expect(r.progress).toBeCloseTo(0.4, 6);
  });
  it('handles an empty list', () => {
    expect(sectionProgress([], VH)).toEqual({ index: 0, progress: 0 });
  });
});

describe('frameAt', () => {
  it('eases numbers over the first 75% of a section', () => {
    const f = frameAt(1, 0.5, 'desktop');
    expect(f.shutter).toBeCloseTo(smooth(0.5 / 0.75), 6);
    expect(f.lights).toBeCloseTo(smooth(0.5 / 0.75), 6);
    expect(frameAt(1, 0.75, 'desktop').shutter).toBeCloseTo(1, 6);
  });
  it('starts a dressed section with no cross-fade', () => {
    const f = frameAt(2, 0, 'desktop');
    expect(f.dressing).toBe('le-tigre-cakes');
    expect(f.dressingMix).toBe(0);
    expect(f.screen).toBe('le-tigre-cakes');
  });
  it('cross-fades dressing over the last 25%', () => {
    const f = frameAt(2, 0.875, 'desktop');
    expect(f.dressing).toBe('le-tigre-cakes');
    expect(f.dressingTo).toBe('los-3-toboganes');
    expect(f.dressingMix).toBeCloseTo(0.5, 6);
    expect(frameAt(2, 1, 'desktop').dressingMix).toBeCloseTo(1, 6);
  });
  it('has no mix when dressing does not change', () => {
    const f = frameAt(4, 0.9, 'desktop');
    expect(f.dressingTo).toBe(f.dressing);
    expect(f.dressingMix).toBe(0);
  });
  it('switches screen and visible at the window midpoint', () => {
    expect(frameAt(3, 0.874, 'desktop').screen).toBe('los-3-toboganes');
    expect(frameAt(3, 0.9, 'desktop').screen).toBeNull();
    expect(frameAt(4, 0.874, 'desktop').visible).toBe(true);
    expect(frameAt(4, 0.9, 'desktop').visible).toBe(false);
    expect(frameAt(5, 0.5, 'desktop').visible).toBe(false);
    expect(frameAt(5, 0.95, 'desktop').visible).toBe(true);
  });
  it('ends the contact beat with the door open', () => {
    expect(frameAt(6, 1, 'desktop').door).toBe(1);
  });
  it('blends the pose from this section to the next in the window', () => {
    const l: Layout = 'desktop';
    expect(frameAt(0, 0.7, l).pose.position).toEqual(POSES[l].hero.position);
    const half = frameAt(0, 0.875, l).pose.position[0];
    expect(half).toBeCloseTo((POSES[l].hero.position[0] + POSES[l].opening.position[0]) / 2, 6);
    expect(frameAt(0, 1, l).pose.position[0]).toBeCloseTo(POSES[l].opening.position[0], 6);
  });
  it('shrinks the shop to 0 around products and keeps its place', () => {
    const l: Layout = 'desktop';
    expect(frameAt(4, 0.8, l).pose.scale).toBeGreaterThan(0);
    expect(frameAt(4, 0.875, l).pose.scale).toBeCloseTo(0, 6);
    expect(frameAt(5, 0.5, l).pose.scale).toBe(0);
    expect(frameAt(5, 0.875, l).pose.scale).toBeCloseTo(0, 6);
    expect(frameAt(5, 1, l).pose.scale).toBeCloseTo(POSES[l].contact.scale, 6);
    expect(frameAt(4, 0.9, l).pose.position).toEqual(POSES[l].process.position);
  });
  it('clamps index and progress and reports the section', () => {
    expect(frameAt(-3, -1, 'mobile').section).toBe(SECTION_ORDER[0]);
    const last = frameAt(99, 7, 'mobile');
    expect(last.section).toBe(SECTION_ORDER[SECTION_ORDER.length - 1]);
    expect(last.progress).toBe(1);
  });
  it('puts both desktop case poses opposite the left-hand cards', () => {
    expect(POSES.desktop['le-tigre-cakes'].position[0]).toBeGreaterThan(0);
    expect(POSES.desktop['los-3-toboganes'].position[0]).toBeGreaterThan(0);
  });
  it('is continuous across every section boundary', () => {
    for (const l of ['mobile', 'desktop'] as const) {
      for (let i = 0; i < SECTION_ORDER.length - 1; i++) {
        const a = frameAt(i, 1, l);
        const b = frameAt(i + 1, 0, l);
        const tag = `${l} ${i}`;
        for (const k of ['shutter', 'door', 'explode', 'lights'] as const) expect(a[k], `${tag} ${k}`).toBeCloseTo(b[k], 6);
        // The look on screen: `dressingTo` once the cross-fade is complete.
        const look = (f: typeof a) => (f.dressingMix >= 1 ? f.dressingTo : f.dressing);
        expect(look(a), tag).toBe(look(b));
        expect(b.dressingMix, tag).toBe(0);
        expect(a.screen, tag).toBe(b.screen);
        expect(a.visible, tag).toBe(b.visible);
        expect(a.pose.scale, tag).toBeCloseTo(b.pose.scale, 6);
        expect(a.pose.rotationY, tag).toBeCloseTo(b.pose.rotationY, 6);
        if (a.pose.scale > 0) for (let k = 0; k < 3; k++) expect(a.pose.position[k], tag).toBeCloseTo(b.pose.position[k], 6);
      }
    }
  });
  it('reads from-state screen and visible at the start of a section', () => {
    expect(frameAt(5, 0, 'desktop').visible).toBe(false);
    expect(frameAt(6, 0, 'desktop').visible).toBe(true);
    expect(frameAt(1, 0, 'desktop').screen).toBeNull();
  });
  it('has a pose for every section in both layouts', () => {
    for (const l of ['mobile', 'desktop'] as const)
      for (const b of BEATS) expect(POSES[l][b.id].position).toHaveLength(3);
  });
  it('writes into out without allocating', () => {
    const out = frameAt(0, 0, 'desktop');
    const pose = out.pose;
    const position = out.pose.position;
    const r = frameAt(2, 0.9, 'mobile', out);
    expect(r).toBe(out);
    expect(out.pose).toBe(pose);
    expect(out.pose.position).toBe(position);
    expect(out.section).toBe('le-tigre-cakes');
    expect(position).toEqual(frameAt(2, 0.9, 'mobile').pose.position);
  });
  it('does not mutate POSES through out', () => {
    const before = [...POSES.desktop.hero.position];
    const out = frameAt(0, 0, 'desktop');
    frameAt(3, 0.5, 'desktop', out);
    expect(POSES.desktop.hero.position).toEqual(before);
  });
});
