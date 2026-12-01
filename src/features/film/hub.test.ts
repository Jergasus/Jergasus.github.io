import { describe, expect, it } from 'vitest';
import { projects, type Project, type ProjectKind, type ProjectSlug } from '@/content/projects';
import { FEATURED } from '@/content/story';
import {
  HALF_WIDTH,
  HUB,
  clampPan,
  darkSlot,
  footprint,
  frontCorners,
  hubLayout,
  hubPanBounds,
  hubPose,
  metresPerPx,
  panDrag,
  pickSlot,
  pickable,
  project,
  signHeightPx,
  type HubSlot,
  type ScreenQuad,
} from './hub';

const proj = (slug: string, kind: ProjectKind, featured = false): Project => ({ ...projects[0], slug: slug as ProjectSlug, name: slug, kind, featured });
const VIEWS = { phone: { w: 390, h: 844 }, desktop: { w: 1440, h: 900 } } as const;
const LAYOUT = { phone: 'mobile', desktop: 'desktop' } as const;

function noOverlaps(slots: readonly HubSlot[]) {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = footprint(slots[i]);
      const b = footprint(slots[j]);
      const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;
      expect(overlap, `${slots[i].slug ?? slots[i].kind} × ${slots[j].slug ?? slots[j].kind}`).toBe(false);
    }
  }
}

describe('hubLayout: the plaza of every client', () => {
  it('is deterministic: the same projects give the same plaza, slot for slot', () => {
    expect(hubLayout(projects)).toEqual(hubLayout(projects));
    expect(HUB).toEqual(hubLayout(projects));
  });

  it('makes every client a lit stall and every product a kiosk, in the data order; the lead (featured[0]) at the origin, facing the camera', () => {
    const lit = HUB.filter((s) => s.kind === 'lead' || s.kind === 'stall');
    expect(lit.map((s) => s.slug)).toEqual(projects.filter((p) => p.kind === 'business').map((p) => p.slug));
    expect(HUB.find((s) => s.kind === 'lead')).toMatchObject({ slug: FEATURED[0], x: 0, z: 0, rotY: 0 });
    expect(HUB.filter((s) => s.kind === 'kiosk').map((s) => s.slug)).toEqual(projects.filter((p) => p.kind === 'product').map((p) => p.slug));
    for (const k of HUB.filter((s) => s.kind === 'kiosk')) for (const s of HUB.filter((x) => x.kind === 'stall')) expect(k.width).toBeLessThan(s.width);
  });

  it('puts the one dark stall at the head of the plaza: on the axis, facing the arriving camera, the last one you can choose', () => {
    expect(HUB.filter((s) => s.kind === 'dark')).toHaveLength(1);
    const dark = darkSlot(HUB);
    expect(dark.rotY).toBe(0);
    // The head: nothing stands further from the entrance, and the camera arrives along its x.
    for (const s of HUB) expect(footprint(s).z1).toBeGreaterThanOrEqual(footprint(dark).z1 - 1e-9);
    for (const layout of ['mobile', 'desktop'] as const) expect(hubPose(HUB, layout, { x: 0, z: 0 }).position[0]).toBe(dark.x);
    expect(pickable(HUB).at(-1)).toBe(dark);
    expect(pickable(HUB).map((s) => s.index)).toEqual(pickable(HUB).map((_, i) => i));
    expect(HUB.filter((s) => s.kind === 'filler').every((s) => s.index === -1 && s.slug === null)).toBe(true);
  });

  it('has no two slots on the same ground: footprints never overlap, and the wings face each other across the plaza', () => {
    noOverlaps(HUB);
    for (const s of HUB.filter((x) => x.rotY !== 0)) expect(Math.abs(Math.abs(s.x - darkSlot(HUB).x) - HALF_WIDTH)).toBeLessThan(1e-9);
  });

  it('grows with the number of clients, and stays deterministic and overlap-free with the dark stall at the head', () => {
    const many = [proj('lead', 'business', true), ...Array.from({ length: 9 }, (_, i) => proj(`biz-${i}`, 'business')), proj('p1', 'product'), proj('p2', 'product')];
    const small = hubLayout(many.slice(0, 3));
    const big = hubLayout(many);
    const extent = (s: readonly HubSlot[]) => Math.max(...s.map((x) => footprint(x).z1));
    expect(extent(big)).toBeGreaterThan(extent(small));
    expect(big.filter((s) => s.kind === 'stall')).toHaveLength(9);
    expect(hubLayout(many)).toEqual(big);
    noOverlaps(big);
    expect(pickable(big).at(-1)!.kind).toBe('dark');
  });

  it('never invents a client: a slot with a name is a real project', () => {
    for (const s of HUB) if (s.slug) expect(projects.some((p) => p.slug === s.slug)).toBe(true);
  });
});

describe('the camera over the plaza', () => {
  it('looks down at a high three-quarter angle (30-65°), along the axis', () => {
    for (const layout of ['mobile', 'desktop'] as const) {
      const pose = hubPose(HUB, layout, { x: 0, z: 0 });
      const dy = pose.position[1] - pose.target[1];
      const flat = Math.hypot(pose.position[0] - pose.target[0], pose.position[2] - pose.target[2]);
      const pitch = (Math.atan2(dy, flat) * 180) / Math.PI;
      expect(pitch).toBeGreaterThan(30);
      expect(pitch).toBeLessThan(65);
    }
  });

  it('pans over the ground: the pan shifts position and target alike, in x and z', () => {
    const a = hubPose(HUB, 'mobile', { x: 0, z: 0 });
    const b = hubPose(HUB, 'mobile', { x: 2, z: -3 });
    expect(b.position[0] - a.position[0]).toBeCloseTo(2, 9);
    expect(b.target[0] - a.target[0]).toBeCloseTo(2, 9);
    expect(b.position[2] - a.position[2]).toBeCloseTo(-3, 9);
    expect(b.target[2] - a.target[2]).toBeCloseTo(-3, 9);
    expect(b.position[1]).toBe(a.position[1]);
  });

  it('reads the dark stall\'s sign in the arrival frame on a phone (at least 14 px tall, on screen)', () => {
    const pose = hubPose(HUB, 'mobile', { x: 0, z: 0 });
    const dark = darkSlot(HUB);
    expect(signHeightPx(dark, pose, VIEWS.phone)).toBeGreaterThanOrEqual(14);
    for (const c of frontCorners(dark)) {
      const at = project(pose, VIEWS.phone, c);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x).toBeLessThanOrEqual(VIEWS.phone.w);
      expect(at.y).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('hubPanBounds: the 2D pan reaches every stall', () => {
  it('starts at the arrival frame (0, 0) and pans both ways across, toward the head along', () => {
    for (const view of Object.values(VIEWS)) {
      const b = hubPanBounds(HUB, view);
      expect(b.x[0]).toBeLessThan(0);
      expect(b.x[1]).toBeGreaterThan(0);
      expect(b.z[0]).toBeLessThan(0);
      // The arrival frame (0) is inside, with a little room to pull back past it.
      expect(b.z[1]).toBeGreaterThan(0);
    }
  });

  it('every stall comes on screen, its sign readable (≥ 12 px), at some pan in bounds', () => {
    for (const [name, view] of Object.entries(VIEWS) as [keyof typeof VIEWS, { w: number; h: number }][]) {
      const b = hubPanBounds(HUB, view);
      for (const s of pickable(HUB)) {
        let best = 0;
        for (let x = b.x[0]; x <= b.x[1] + 1e-9; x += 0.25) {
          for (let z = b.z[0]; z <= b.z[1] + 1e-9; z += 0.25) {
            const pose = hubPose(HUB, LAYOUT[name], { x, z });
            const onScreen = frontCorners(s).every((c) => {
              const at = project(pose, view, c);
              return at.depth > 0 && at.x >= -1 && at.x <= view.w + 1 && at.y >= -1 && at.y <= view.h + 1;
            });
            if (onScreen) best = Math.max(best, signHeightPx(s, pose, view));
          }
        }
        expect(best, `${name} ${s.slug ?? 'dark'}`).toBeGreaterThanOrEqual(12);
      }
    }
  });

  it('clamps a pan into the bounds', () => {
    const b = hubPanBounds(HUB, VIEWS.phone);
    expect(clampPan({ x: -1e6, z: 1e6 }, b)).toEqual({ x: b.x[0], z: b.z[1] });
    expect(clampPan({ x: 1e6, z: -1e6 }, b)).toEqual({ x: b.x[1], z: b.z[0] });
  });
});

// Owner (round 2): "moverte de arriba a abajo está al revés … debería ser movimiento libre". A drag grabs the
// world on both axes (the ground under the finger follows it), is always a free 2D pan (never the page's
// scroll), and past the bounds it gives a little (a rubber band, ~15 %) and springs back on release.
describe('panDrag: grab the world, free in 2D, a rubber band at the edges', () => {
  const b = hubPanBounds(HUB, VIEWS.phone);
  const k = metresPerPx('mobile', VIEWS.phone);
  const ground: [number, number, number] = [darkSlot(HUB).x, 0, 2];
  /** Where a ground point moves on screen for a drag of (dx, dy) from the arrival frame. */
  const moved = (dx: number, dy: number) => {
    const before = project(hubPose(HUB, 'mobile', { x: 0, z: 0 }), VIEWS.phone, ground);
    const r = panDrag({ x: 0, z: 0 }, dx, dy, k, b);
    const after = project(hubPose(HUB, 'mobile', r.pan), VIEWS.phone, ground);
    return { x: after.x - before.x, y: after.y - before.y };
  };

  it('the ground follows the finger on both axes (a drag down moves the plaza down, right moves it right)', () => {
    expect(moved(0, 60).y).toBeGreaterThan(10);
    expect(moved(0, -60).y).toBeLessThan(-10);
    expect(moved(60, 0).x).toBeGreaterThan(10);
    expect(moved(-60, 0).x).toBeLessThan(-10);
  });

  it('never hands anything to the page: a drag only ever moves the pan', () => {
    const r = panDrag({ x: 0, z: 0 }, 0, 5000, k, b);
    expect(Object.keys(r).sort()).toEqual(['pan', 'raw']);
  });

  it('past an edge it gives about 15 % of the range at most, then springs back to the edge (clampPan)', () => {
    const range = b.z[1] - b.z[0];
    const far = panDrag({ x: 0, z: 0 }, 0, -100000, k, b);
    expect(far.pan.z).toBeGreaterThan(b.z[1]);
    expect(far.pan.z).toBeLessThanOrEqual(b.z[1] + 0.15 * range + 1e-9);
    // A little past the edge gives almost all of it; much further gives ever less (resistance).
    const near = panDrag({ x: 0, z: b.z[1] }, 0, -10, k, b);
    expect(near.pan.z - b.z[1]).toBeGreaterThan(0.8 * 10 * k);
    expect(clampPan(far.pan, b).z).toBe(b.z[1]);
    // The drag keeps its own unbounded position, so coming back is immediate (no dead zone).
    const back = panDrag(far.raw, 0, 100000, k, b);
    expect(back.pan.z).toBeCloseTo(0, 6);
  });

  it('within the bounds it is exactly the drag (no resistance)', () => {
    const r = panDrag({ x: 0, z: 0 }, 40, 30, k, b);
    expect(r.pan.x).toBeCloseTo(-40 * k, 9);
    expect(r.pan.z).toBeCloseTo(-30 * k, 9);
    expect(r.raw).toEqual(r.pan);
  });
});

describe('pickSlot: a tap on the plaza chooses the nearest stall under it', () => {
  const quad = (index: number, depth: number, x0: number, y0: number, x1: number, y1: number): ScreenQuad => ({ index, depth, pts: [x0, y0, x1, y0, x1, y1, x0, y1] });
  it('returns the slot under the point, the nearer one where two overlap, -1 off every stall', () => {
    const quads = [quad(0, 20, 0, 0, 100, 100), quad(1, 10, 50, 50, 150, 150)];
    expect(pickSlot({ x: 10, y: 10 }, quads)).toBe(0);
    expect(pickSlot({ x: 75, y: 75 }, quads)).toBe(1);
    expect(pickSlot({ x: 400, y: 10 }, quads)).toBe(-1);
  });
  it('follows a perspective quad (not its bounding box), and never picks behind the camera', () => {
    const slanted: ScreenQuad = { index: 3, depth: 5, pts: [0, 0, 100, 40, 100, 60, 0, 100] };
    expect(pickSlot({ x: 90, y: 50 }, [slanted])).toBe(3);
    expect(pickSlot({ x: 90, y: 5 }, [slanted])).toBe(-1);
    expect(pickSlot({ x: 90, y: 50 }, [{ ...slanted, depth: -1 }])).toBe(-1);
  });
});
