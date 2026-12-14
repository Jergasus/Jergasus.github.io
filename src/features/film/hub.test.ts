import { describe, expect, it } from 'vitest';
import { projects, type Project, type ProjectKind, type ProjectSlug } from '@/content/projects';
import {
  FLING_DECAY,
  FLING_MAX,
  HUB,
  clampPan,
  flingTarget,
  flingVelocity,
  glideStep,
  releaseGlide,
  coverFov,
  footprint,
  frontCorners,
  hubLayout,
  hubPanBounds,
  hubPose,
  metresPerPx,
  panDrag,
  pickSlot,
  pickable,
  pondSlot,
  project,
  type HubSlot,
  type ScreenQuad,
} from './hub';
import { FWD, HANDOFF, POND, RIGHT } from './plaza';

const proj = (slug: string, kind: ProjectKind): Project => ({ ...projects[0], slug: slug as ProjectSlug, name: slug, kind, featured: false });
const VIEWS = { phone: { w: 390, h: 844 }, desktop: { w: 1440, h: 900 } } as const;
const LAYOUT = { phone: 'mobile', desktop: 'desktop' } as const;
const name = (s: HubSlot) => s.slug ?? s.kind;

function noOverlaps(slots: readonly HubSlot[]) {
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = footprint(slots[i]);
      const b = footprint(slots[j]);
      const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-6;
      expect(overlap, `${name(slots[i])} × ${name(slots[j])}`).toBe(false);
    }
  }
}

describe('hubLayout: two wings around the koi pond (spec §8h)', () => {
  it('is deterministic: the same projects give the same plaza, slot for slot', () => {
    expect(hubLayout(projects)).toEqual(hubLayout(projects));
    expect(HUB).toEqual(hubLayout(projects));
  });

  it('puts every client in the business wing (left) and every product in the product wing (right), in the data order', () => {
    expect(HUB.filter((s) => s.kind === 'stall').map((s) => s.slug)).toEqual(projects.filter((p) => p.kind === 'business').map((p) => p.slug));
    expect(HUB.filter((s) => s.kind === 'kiosk').map((s) => s.slug)).toEqual(projects.filter((p) => p.kind === 'product').map((p) => p.slug));
    for (const s of HUB.filter((x) => x.wing === 'business')) expect(s.x * RIGHT[0] + s.z * RIGHT[2]).toBeLessThan(0);
    for (const s of HUB.filter((x) => x.wing === 'product')) expect(s.x * RIGHT[0] + s.z * RIGHT[2]).toBeGreaterThan(0);
  });

  it('keeps three places a wing: the business wing has a spare garden for the next client', () => {
    expect(HUB.filter((s) => s.wing === 'business')).toHaveLength(3);
    expect(HUB.filter((s) => s.wing === 'product')).toHaveLength(3);
    expect(HUB.filter((s) => s.kind === 'spare').map((s) => s.wing)).toEqual(['business']);
    expect(HUB.filter((s) => s.kind === 'spare').every((s) => s.index === -1 && s.slug === null)).toBe(true);
  });

  it('has the koi pond at its centre, on the axis, which nothing chooses yet (its dive is Task 5b)', () => {
    const pond = pondSlot(HUB);
    expect(pond).toMatchObject({ kind: 'pond', slug: null, index: -1 });
    expect(Math.abs(pond.x * RIGHT[0] + pond.z * RIGHT[2])).toBeLessThan(0.1);
    expect(pickable(HUB).some((s) => s.kind === 'pond')).toBe(false);
  });

  it('turns every stall to face the arriving camera (its front toward +z, across the pond)', () => {
    for (const s of HUB.filter((x) => x.kind === 'stall' || x.kind === 'kiosk')) {
      const facing = [Math.sin(s.rotY), Math.cos(s.rotY)];
      expect(facing[1], name(s)).toBeGreaterThan(0.4);
      // and roughly toward the axis
      expect(Math.sign(facing[0]), name(s)).toBe(-Math.sign(s.x));
    }
  });

  it('chooses the stalls in index order 0..n-1: the businesses from the head out, then the products', () => {
    const list = pickable(HUB);
    expect(list.map((s) => s.index)).toEqual(list.map((_, i) => i));
    expect(list.map((s) => s.slug)).toEqual([...projects.filter((p) => p.kind === 'business'), ...projects.filter((p) => p.kind === 'product')].map((p) => p.slug));
  });

  it('has no two slots on the same ground', () => {
    noOverlaps(HUB);
  });

  it('places only as many projects as a wing has places (the script adds a place first)', () => {
    const many = [...Array.from({ length: 5 }, (_, i) => proj(`biz-${i}`, 'business')), proj('p1', 'product')];
    const slots = hubLayout(many);
    expect(slots.filter((s) => s.kind === 'stall')).toHaveLength(3);
    expect(slots.filter((s) => s.kind === 'kiosk')).toHaveLength(1);
    expect(slots.filter((s) => s.kind === 'spare')).toHaveLength(2);
  });

  it('never invents a client: a slot with a name is a real project', () => {
    for (const s of HUB) if (s.slug) expect(projects.some((p) => p.slug === s.slug)).toBe(true);
  });
});

describe('the camera over the plaza: the journey\'s hand-off camera', () => {
  it('is the hand-off camera at pan 0, with the frame\'s fov and its aspect to cover the view', () => {
    for (const layout of ['mobile', 'desktop'] as const) {
      const pose = hubPose(layout, { x: 0, z: 0 });
      expect(pose.position).toEqual(HANDOFF[layout].position);
      expect(pose.target).toEqual(HANDOFF[layout].target);
      expect(pose.fov).toBe(HANDOFF[layout].fov);
      expect(pose.cover).toBeCloseTo(HANDOFF[layout].size[0] / HANDOFF[layout].size[1], 9);
      expect(pose.roll).toBe(0);
    }
  });

  it('looks down at the game-like plaza angle (about 26°)', () => {
    for (const layout of ['mobile', 'desktop'] as const) {
      const pose = hubPose(layout, { x: 0, z: 0 });
      const dy = pose.position[1] - pose.target[1];
      const flat = Math.hypot(pose.position[0] - pose.target[0], pose.position[2] - pose.target[2]);
      expect((Math.atan2(dy, flat) * 180) / Math.PI).toBeCloseTo(26, 0);
    }
  });

  it('pans over the paving along the plaza\'s own axes: x across (RIGHT), z back toward the entrance (-FWD)', () => {
    const a = hubPose('mobile', { x: 0, z: 0 });
    const b = hubPose('mobile', { x: 2, z: -3 });
    for (let i = 0; i < 3; i++) {
      const want = RIGHT[i] * 2 - FWD[i] * -3;
      expect(b.position[i] - a.position[i]).toBeCloseTo(want, 9);
      expect(b.target[i] - a.target[i]).toBeCloseTo(want, 9);
    }
  });

  it('covers the view as the frame does: a view wider than the frame sees less height, a narrower one keeps it', () => {
    expect(coverFov(50, 0.5, 0.5)).toBeCloseTo(50, 9);
    expect(coverFov(50, 0.5, 0.4)).toBeCloseTo(50, 9);
    expect(coverFov(50, 0.5, 1)).toBeLessThan(50);
    const t = Math.tan((coverFov(50, 0.5, 1) / 2) * (Math.PI / 180));
    expect(t).toBeCloseTo(Math.tan((25 * Math.PI) / 180) * 0.5, 9);
  });

  it('shows Le Tigre Cakes whole in the hand-off frame at 390 and 1440 (spec §8h), and every client and product on screen at 1440', () => {
    for (const [view, layout] of [[VIEWS.phone, 'mobile'], [VIEWS.desktop, 'desktop']] as const) {
      const pose = hubPose(layout, { x: 0, z: 0 });
      const tigre = HUB.find((s) => s.slug === 'le-tigre-cakes')!;
      for (const c of frontCorners(tigre)) {
        const at = project(pose, view, c);
        expect(at.depth).toBeGreaterThan(0);
        expect(at.x).toBeGreaterThanOrEqual(0);
        expect(at.x).toBeLessThanOrEqual(view.w);
        expect(at.y).toBeGreaterThanOrEqual(0);
        expect(at.y).toBeLessThanOrEqual(view.h);
      }
    }
    const pose = hubPose('desktop', { x: 0, z: 0 });
    for (const s of pickable(HUB)) {
      const at = project(pose, VIEWS.desktop, frontCorners(s)[0]);
      expect(at.x, name(s)).toBeGreaterThan(-0.05 * VIEWS.desktop.w);
      expect(at.x, name(s)).toBeLessThan(1.05 * VIEWS.desktop.w);
    }
  });
});

describe('hubPanBounds: Task 4b\'s measured bounds for this plaza', () => {
  it('a phone: x −4.60…+8.20 m across, −11.55…+3 m along', () => {
    const b = hubPanBounds(HUB, VIEWS.phone);
    expect(b.x[0]).toBeCloseTo(-4.6, 2);
    expect(b.x[1]).toBeCloseTo(8.2, 2);
    expect(b.z[0]).toBeCloseTo(-11.55, 2);
    expect(b.z[1]).toBe(3);
  });

  it('a desktop: ±5.78 m across, the same along', () => {
    const b = hubPanBounds(HUB, VIEWS.desktop);
    expect(b.x[0]).toBeCloseTo(-5.78, 2);
    expect(b.x[1]).toBeCloseTo(5.78, 2);
    expect(b.z[0]).toBeCloseTo(-11.55, 2);
    expect(b.z[1]).toBe(3);
  });

  it('every stall comes on screen at some pan in bounds', () => {
    for (const [nameOf, view] of Object.entries(VIEWS) as [keyof typeof VIEWS, { w: number; h: number }][]) {
      const b = hubPanBounds(HUB, view);
      for (const s of pickable(HUB)) {
        let seen = false;
        for (let x = b.x[0]; x <= b.x[1] + 1e-9 && !seen; x += 0.5) {
          for (let z = b.z[0]; z <= b.z[1] + 1e-9 && !seen; z += 0.5) {
            const pose = hubPose(LAYOUT[nameOf], { x, z });
            seen = frontCorners(s).every((c) => {
              const at = project(pose, view, c);
              return at.depth > 0 && at.x >= -1 && at.x <= view.w + 1 && at.y >= -1 && at.y <= view.h + 1;
            });
          }
        }
        expect(seen, `${nameOf} ${name(s)}`).toBe(true);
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
  const ground: [number, number, number] = [POND.centre[0], 0, POND.centre[2] + 4];
  /** Where a ground point moves on screen for a drag of (dx, dy) from the arrival frame. */
  const moved = (dx: number, dy: number) => {
    const before = project(hubPose('mobile', { x: 0, z: 0 }), VIEWS.phone, ground);
    const r = panDrag({ x: 0, z: 0 }, dx, dy, k, b);
    const after = project(hubPose('mobile', r.pan), VIEWS.phone, ground);
    return { x: after.x - before.x, y: after.y - before.y };
  };

  it('the ground follows the finger on both axes (a drag down moves the plaza down, right moves it right)', () => {
    expect(moved(0, 60).y).toBeGreaterThan(10);
    expect(moved(0, -60).y).toBeLessThan(-10);
    expect(moved(60, 0).x).toBeGreaterThan(10);
    expect(moved(-60, 0).x).toBeLessThan(-10);
  });

  it('moves the ground about as far as the finger across (grab the world)', () => {
    expect(moved(60, 0).x).toBeGreaterThan(40);
    expect(moved(60, 0).x).toBeLessThan(90);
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
    const near = panDrag({ x: 0, z: b.z[1] }, 0, -10, k, b);
    expect(near.pan.z - b.z[1]).toBeGreaterThan(0.8 * 10 * k);
    expect(clampPan(far.pan, b).z).toBe(b.z[1]);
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

// Task 6c, motion audit 3: a drag that lets go glides on with its own velocity, as every native scroller does.
describe('the fling: a released drag glides on', () => {
  const k = 0.02; // m per px
  const b = { x: [-6, 6] as [number, number], z: [-4, 4] as [number, number] };
  it('reads the velocity over the last 80 ms of moves (the world moves against the finger)', () => {
    // 1000 px/s to the right, 500 px/s down, a move every 16 ms
    const samples = Array.from({ length: 10 }, (_, i) => ({ t: i * 16, x: i * 16, y: i * 8 }));
    const v = flingVelocity(samples, 150, k);
    expect(v.x).toBeCloseTo(-1000 * k, 3);
    expect(v.z).toBeCloseTo(-500 * k, 3);
  });
  it('is no fling when the finger had stopped before letting go, or barely moved', () => {
    const samples = Array.from({ length: 10 }, (_, i) => ({ t: i * 16, x: i * 16, y: 0 }));
    expect(flingVelocity(samples, 144 + 41, k)).toEqual({ x: 0, z: 0 });
    expect(flingVelocity(samples.slice(-1), 150, k)).toEqual({ x: 0, z: 0 });
    expect(flingVelocity([], 0, k)).toEqual({ x: 0, z: 0 });
  });
  it('is capped, and glides v / 4 on, inside the bounds', () => {
    const wild = flingVelocity([{ t: 0, x: 0, y: 0 }, { t: 20, x: 2000, y: 0 }], 25, k);
    expect(Math.hypot(wild.x, wild.z)).toBeCloseTo(FLING_MAX, 6);
    expect(flingTarget({ x: 0, z: 0 }, { x: 4, z: -2 }, b)).toEqual({ x: 4 / FLING_DECAY, z: -2 / FLING_DECAY });
    expect(flingTarget({ x: 5, z: 0 }, { x: 20, z: 0 }, b)).toEqual({ x: 6, z: 0 });
  });
});

// Task 6c fix round 1, I1: the glide handed a spring the fling's full velocity toward a clamped target and went
// 2.2-3.7 m past the plaza's edge (the rubber band gives at most 1.74 m on desktop). Swept here: release speeds up to
// the cap, positions from deep inside to the edge and past it (in the rubber band), at 30, 60 and 120 Hz.
describe('the glide never passes the plaza\'s edge', () => {
  const b = hubPanBounds(HUB, { w: 1440, h: 900 });
  it.each([30, 60, 120])('at %i Hz', (hz) => {
    for (const vx of [-FLING_MAX, -12, -4, -1, 1, 4, 12, FLING_MAX])
      for (const at of [b.x[0] - 1.2, b.x[0], b.x[0] + 0.5, (b.x[0] + b.x[1]) / 2, b.x[1] - 0.5, b.x[1], b.x[1] + 1.2]) {
        const r = releaseGlide({ x: at, z: 0 }, { x: vx, z: 0 }, b);
        const sx = { x: at, v: r.glide ? vx : 0 };
        const lo = Math.min(at, b.x[0]), hi = Math.max(at, b.x[1]);
        for (let i = 0; i < hz * 3; i++) {
          if (r.glide) glideStep(sx, r.target.x, 1 / hz);
          else {
            // (let go past an edge: the spring back, from rest)
            const e = Math.exp(-18 / hz);
            const d = sx.x - r.target.x, c = sx.v + 18 * d;
            sx.x = r.target.x + (d + c / hz) * e;
            sx.v = (c - 18 * (d + c / hz)) * e;
          }
          expect(sx.x, `${vx} m/s from ${at.toFixed(2)}`).toBeGreaterThanOrEqual(lo - 1e-9);
          expect(sx.x, `${vx} m/s from ${at.toFixed(2)}`).toBeLessThanOrEqual(hi + 1e-9);
        }
        // it ends inside the bounds
        expect(sx.x).toBeGreaterThanOrEqual(b.x[0] - 1e-3);
        expect(sx.x).toBeLessThanOrEqual(b.x[1] + 1e-3);
      }
  });
  it('leaves at the release\'s own speed when nothing clamps it, and the same way at any frame rate', () => {
    const at = (hz: number) => {
      const s = { x: 0, v: 6 };
      for (let i = 0; i < hz * 0.3; i++) glideStep(s, 6 / FLING_DECAY, 1 / hz);
      return s.x;
    };
    const s = { x: 0, v: 6 };
    glideStep(s, 6 / FLING_DECAY, 1 / 240);
    expect(s.v).toBeCloseTo(6, 0);
    expect(at(30)).toBeCloseTo(at(120), 6);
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
