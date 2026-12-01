import { describe, expect, it } from 'vitest';
import { BEATS, SECTION_ORDER } from '@/content/showcase';
import { PerspectiveCamera, Vector3 } from 'three';
import {
  CAMERA_RIG,
  LANDSCAPE_QUERY,
  POSES,
  SHOP_CENTRE_Z,
  STAGE_VIEW,
  frameAt,
  handoff,
  lensFov,
  pickLayout,
  railFrame,
  sectionProgress,
  shownDressing,
  type Layout,
  type Vec3,
} from './director';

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
  it('writes into out without allocating', () => {
    const out = { index: -1, progress: -1 };
    expect(sectionProgress(stack(0), VH, out)).toBe(out);
    expect(out.index).toBe(0);
    expect(out.progress).toBeCloseTo(0.5, 6);
    expect(sectionProgress(stack(-9000), VH, out)).toBe(out);
    expect(out).toEqual({ index: 2, progress: 1 });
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
    for (const l of ['mobile', 'landscape', 'desktop'] as const) {
      for (let i = 0; i < SECTION_ORDER.length - 1; i++) {
        const a = frameAt(i, 1, l);
        const b = frameAt(i + 1, 0, l);
        const tag = `${l} ${i}`;
        for (const k of ['shutter', 'door', 'explode', 'lights'] as const) expect(a[k], `${tag} ${k}`).toBeCloseTo(b[k], 6);
        // The look on screen (the same helper the renderer uses).
        expect(shownDressing(a), tag).toBe(shownDressing(b));
        expect(b.dressingMix, tag).toBe(0);
        expect(a.screen, tag).toBe(b.screen);
        expect(a.visible, tag).toBe(b.visible);
        expect(a.pose.scale, tag).toBeCloseTo(b.pose.scale, 6);
        // Where the shop stands and how it turns only matter while it shows (it is at scale 0 around products).
        if (a.pose.scale > 0) {
          expect(a.pose.rotationY, tag).toBeCloseTo(b.pose.rotationY, 6);
          for (let k = 0; k < 3; k++) expect(a.pose.position[k], tag).toBeCloseTo(b.pose.position[k], 6);
        }
      }
    }
  });
  it('reads from-state screen and visible at the start of a section', () => {
    expect(frameAt(5, 0, 'desktop').visible).toBe(false);
    expect(frameAt(6, 0, 'desktop').visible).toBe(true);
    expect(frameAt(1, 0, 'desktop').screen).toBeNull();
  });
  it('has a pose for every section in both layouts', () => {
    for (const l of ['mobile', 'landscape', 'desktop'] as const)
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

describe('shownDressing', () => {
  it('is the dressing that dominates the cross-fade', () => {
    expect(shownDressing(frameAt(2, 0.5, 'desktop'))).toBe('le-tigre-cakes');
    expect(shownDressing(frameAt(2, 0.86, 'desktop'))).toBe('le-tigre-cakes');
    expect(shownDressing(frameAt(2, 0.9, 'desktop'))).toBe('los-3-toboganes');
    expect(shownDressing(frameAt(2, 1, 'desktop'))).toBe('los-3-toboganes');
    expect(shownDressing(frameAt(3, 0, 'desktop'))).toBe('los-3-toboganes');
    expect(shownDressing(frameAt(0, 0.5, 'mobile'))).toBe('neutral');
  });
});

describe('handoff', () => {
  it('is 0 until 75% of a section, then eases to 1 at its end', () => {
    expect(handoff(0)).toBe(0);
    expect(handoff(0.75)).toBe(0);
    expect(handoff(0.875)).toBeCloseTo(0.5, 6);
    expect(handoff(1)).toBe(1);
  });
});

describe('railFrame', () => {
  it('reads a continuous rail position as section index plus progress', () => {
    const l: Layout = 'desktop';
    expect(railFrame(1.5, l)).toEqual(frameAt(1, 0.5, l));
    expect(railFrame(3, l)).toEqual(frameAt(3, 0, l));
    expect(railFrame(0, l)).toEqual(frameAt(0, 0, l));
  });
  it('holds the last section at its end and clamps outside the rail', () => {
    const l: Layout = 'mobile';
    const last = SECTION_ORDER.length - 1;
    expect(railFrame(SECTION_ORDER.length, l)).toEqual(frameAt(last, 1, l));
    expect(railFrame(99, l)).toEqual(frameAt(last, 1, l));
    expect(railFrame(-2, l)).toEqual(frameAt(0, 0, l));
  });
  it('writes into out', () => {
    const out = frameAt(0, 0, 'desktop');
    expect(railFrame(2.25, 'desktop', out)).toBe(out);
    expect(out.section).toBe('le-tigre-cakes');
  });
});

describe('POSES', () => {
  it('turns the shop to show its left side wall, as in the approved renders', () => {
    for (const l of ['mobile', 'landscape', 'desktop'] as const)
      for (const id of SECTION_ORDER) expect(POSES[l][id].rotationY, `${l} ${id}`).toBeGreaterThan(0.2);
  });
  it('keeps every visible desktop pose inside the right-hand stage on the case beats', () => {
    for (const id of ['hero', 'le-tigre-cakes', 'los-3-toboganes'] as const) expect(POSES.desktop[id].position[0]).toBeGreaterThan(1);
  });
});

describe('lensFov', () => {
  const hfov = (vfov: number, aspect: number) => (2 * Math.atan(Math.tan(((vfov / 2) * Math.PI) / 180) * aspect) * 180) / Math.PI;
  it('shows the desktop stage width on a landscape screen (the renders\' 80 mm lens at 16:10)', () => {
    const v = lensFov(1600, 1000, 'desktop');
    expect(hfov(v, 1.6)).toBeCloseTo(25.4, 0);
    expect(lensFov(1440, 900, 'desktop')).toBeCloseTo(v, 6);
  });
  it('widens the desktop stage on a narrow desktop, so the shop clears the case card', () => {
    const at1024 = lensFov(1024, 768, 'desktop');
    const visibleW = 2 * STAGE_VIEW.distance * Math.tan(((hfov(at1024, 1024 / 768) / 2) * Math.PI) / 180);
    expect(visibleW).toBeCloseTo(STAGE_VIEW.desktop.width * 1.25, 3);
  });
  it('never shows less than the stage height on a very wide screen', () => {
    const v = lensFov(2560, 1080, 'desktop');
    const visibleH = 2 * STAGE_VIEW.distance * Math.tan(((v / 2) * Math.PI) / 180);
    expect(visibleH).toBeCloseTo(STAGE_VIEW.desktop.height, 3);
  });
  it('fits the phone stage width on a portrait phone and its height on a landscape one', () => {
    const portrait = lensFov(390, 844, 'mobile');
    const visibleW = 2 * STAGE_VIEW.distance * Math.tan(((hfov(portrait, 390 / 844) / 2) * Math.PI) / 180);
    expect(visibleW).toBeCloseTo(STAGE_VIEW.mobile.width, 3);
    const landscape = lensFov(844, 390, 'mobile');
    const visibleH = 2 * STAGE_VIEW.distance * Math.tan(((landscape / 2) * Math.PI) / 180);
    expect(visibleH).toBeCloseTo(STAGE_VIEW.mobile.height, 3);
  });
});

describe('pickLayout', () => {
  it('is desktop from 64rem, landscape on a short sideways phone, mobile otherwise', () => {
    expect(pickLayout({ desktop: true, landscape: false })).toBe('desktop');
    expect(pickLayout({ desktop: false, landscape: true })).toBe('landscape');
    expect(pickLayout({ desktop: false, landscape: false })).toBe('mobile');
  });
  it('only calls a viewport landscape below the desktop width and under 32rem tall', () => {
    expect(LANDSCAPE_QUERY).toContain('max-width: 63.99rem');
    expect(LANDSCAPE_QUERY).toContain('max-height: 32rem');
    expect(LANDSCAPE_QUERY).toContain('orientation: landscape');
  });
});

/** The camera as CameraRig sets it up at rest (no parallax), for a W x H view in a layout. */
function restCamera(W: number, H: number, layout: Layout): PerspectiveCamera {
  const camera = new PerspectiveCamera(lensFov(W, H, layout), W / H, 1, 100);
  const { distance, elevation, target } = CAMERA_RIG;
  camera.position.set(target[0], target[1] + distance * Math.sin(elevation), target[2] + distance * Math.cos(elevation));
  camera.lookAt(target[0], target[1], target[2]);
  camera.updateMatrixWorld();
  return camera;
}

/** The shop's screen box (CSS px) at a pose: the kit is 5.12 x 3.48 x 3.41 m, turned about its footprint centre. */
function shopBox(camera: PerspectiveCamera, W: number, H: number, pose: { position: Vec3; rotationY: number; scale: number }) {
  const xs: number[] = [];
  const ys: number[] = [];
  const c = Math.cos(pose.rotationY);
  const s = Math.sin(pose.rotationY);
  for (const lx of [-2.56, 2.56])
    for (const ly of [0, 3.48])
      for (const lz of [-SHOP_CENTRE_Z, SHOP_CENTRE_Z]) {
        const x = pose.position[0] + pose.scale * (lx * c + lz * s);
        const y = pose.position[1] + pose.scale * ly;
        const z = pose.position[2] + pose.scale * (-lx * s + lz * c);
        const p = new Vector3(x, y, z).project(camera);
        xs.push((p.x * 0.5 + 0.5) * W);
        ys.push((0.5 - p.y * 0.5) * H);
      }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('mobile case poses (375 x 812)', () => {
  // The case card holds the bottom of the view; with a two-line name (Los Tres / Toboganes) its kicker sits at ~444px.
  it('keep the dressed shop above the card', () => {
    const camera = restCamera(375, 812, 'mobile');
    for (const id of ['le-tigre-cakes', 'los-3-toboganes'] as const) {
      const box = shopBox(camera, 375, 812, POSES.mobile[id]);
      expect(box.bottom, id).toBeLessThan(436);
      expect(box.top, id).toBeGreaterThan(120);
    }
  });
});

describe('landscape layout (a phone held sideways, 844 x 390)', () => {
  const W = 844;
  const H = 390;
  const camera = restCamera(W, H, 'landscape');
  const screenBox = (pose: { position: Vec3; rotationY: number; scale: number }) => shopBox(camera, W, H, pose);

  it('keeps the shop on the right half, clear of the copy, and whole on screen', () => {
    for (const id of ['hero', 'opening', 'le-tigre-cakes', 'los-3-toboganes', 'contact'] as const) {
      const box = screenBox(POSES.landscape[id]);
      expect(box.left, id).toBeGreaterThan(W * 0.5);
      expect(box.right, id).toBeLessThan(W);
      expect(box.top, id).toBeGreaterThan(0);
      expect(box.bottom, id).toBeLessThan(H);
    }
  });
  it('shows the exploded process whole', () => {
    const box = screenBox(POSES.landscape.process);
    expect(box.left).toBeGreaterThan(0);
    expect(box.right).toBeLessThan(W);
  });
  it('is continuous across every section boundary', () => {
    for (let i = 0; i < SECTION_ORDER.length - 1; i++) {
      const a = frameAt(i, 1, 'landscape');
      const b = frameAt(i + 1, 0, 'landscape');
      expect(a.pose.scale, `${i}`).toBeCloseTo(b.pose.scale, 6);
      if (a.pose.scale > 0) for (let k = 0; k < 3; k++) expect(a.pose.position[k], `${i}`).toBeCloseTo(b.pose.position[k], 6);
    }
  });
});
