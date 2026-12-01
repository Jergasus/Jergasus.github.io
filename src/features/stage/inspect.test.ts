import { describe, expect, it } from 'vitest';
import { easeInOut, inspectPose, isSceneTarget, isTap, pickWindow, rayRect, WINDOW } from './inspect';
import { POSES, SHOP_CENTRE_Z, type Vec3 } from './director';

describe('isSceneTarget', () => {
  /** A minimal element: tag, attributes and a parent, with `closest` over the selector forms isSceneTarget uses. */
  interface Fake {
    tagName: string;
    attrs: Record<string, string>;
    parent: Fake | null;
    closest(selector: string): Fake | null;
  }
  const matches = (el: Fake, sel: string) => {
    const s = sel.trim();
    const attr = s.match(/^\[([\w-]+)(?:=["']?([^"'\]]+)["']?)?\]$/);
    if (attr) return attr[1] in el.attrs && (attr[2] === undefined || el.attrs[attr[1]] === attr[2]);
    return el.tagName.toLowerCase() === s.toLowerCase();
  };
  const node = (tagName: string, attrs: Record<string, string> = {}, parent: Fake | null = null): Fake => {
    const el: Fake = {
      tagName,
      attrs,
      parent,
      closest(selector) {
        for (let cur: Fake | null = el; cur; cur = cur.parent) {
          if (selector.split(',').some((s) => matches(cur!, s))) return cur;
        }
        return null;
      },
    };
    return el;
  };

  const section = node('SECTION', { 'data-stage-stop': 'le-tigre-cakes' });
  const stage = node('DIV', {}, section);
  const card = node('ARTICLE', { 'data-card': '' }, section);
  const link = node('A', { href: '/work/le-tigre-cakes/' }, card);
  const text = node('P', {}, card);
  const dialog = node('DIALOG', {}, null);
  const roleDialog = node('DIV', { role: 'dialog' }, null);

  it('is true for the section background and the sticky stage', () => {
    expect(isSceneTarget(section as unknown as Element)).toBe(true);
    expect(isSceneTarget(stage as unknown as Element)).toBe(true);
  });
  it('is false for a link inside a card, and for the card itself', () => {
    expect(isSceneTarget(link as unknown as Element)).toBe(false);
    expect(isSceneTarget(text as unknown as Element)).toBe(false);
  });
  it('is false inside a dialog and for no element', () => {
    expect(isSceneTarget(dialog as unknown as Element)).toBe(false);
    expect(isSceneTarget(roleDialog as unknown as Element)).toBe(false);
    expect(isSceneTarget(null)).toBe(false);
  });
  it('is false for the hero copy, the dock, the header and its language switcher', () => {
    const hero = node('SECTION', { 'data-stage-stop': 'hero' });
    const copy = node('DIV', { 'data-ui': '' }, hero);
    const lede = node('P', {}, copy);
    const dock = node('DIV', { 'data-dock': '' });
    const header = node('HEADER');
    const switcher = node('NAV', { 'aria-label': 'Cambiar idioma' }, header);
    expect(isSceneTarget(hero as unknown as Element)).toBe(true);
    expect(isSceneTarget(lede as unknown as Element)).toBe(false);
    expect(isSceneTarget(dock as unknown as Element)).toBe(false);
    expect(isSceneTarget(header as unknown as Element)).toBe(false);
    expect(isSceneTarget(node('LI', {}, switcher) as unknown as Element)).toBe(false);
  });
  it('is false for form controls and buttons', () => {
    for (const tag of ['BUTTON', 'INPUT', 'LABEL', 'SELECT', 'TEXTAREA']) {
      expect(isSceneTarget(node(tag, {}, section) as unknown as Element)).toBe(false);
    }
  });
});

describe('isTap', () => {
  it('is a short press that barely moved', () => {
    expect(isTap({ dx: 3, dy: 4, ms: 120 })).toBe(true);
  });
  it('is not a scroll gesture or a long press', () => {
    expect(isTap({ dx: 0, dy: 8, ms: 100 })).toBe(false);
    expect(isTap({ dx: 0, dy: 0, ms: 300 })).toBe(false);
  });
});

describe('easeInOut', () => {
  it('runs 0 to 1, clamps and is symmetric', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(2)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 10);
  });
});

describe('rayRect', () => {
  // Identity: the window rectangle as modelled, facing +Z.
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const [cx, cy, cz] = WINDOW.centre;

  it('hits the window from the front and gives the distance', () => {
    expect(rayRect({ origin: [cx, cy, cz + 10], dir: [0, 0, -1] }, identity)).toBeCloseTo(10, 6);
  });
  it('misses just outside its edges, and from behind', () => {
    expect(rayRect({ origin: [cx + WINDOW.width / 2 + 0.01, cy, cz + 10], dir: [0, 0, -1] }, identity)).toBeNull();
    expect(rayRect({ origin: [cx, cy + WINDOW.height / 2 + 0.01, cz + 10], dir: [0, 0, -1] }, identity)).toBeNull();
    expect(rayRect({ origin: [cx, cy, cz - 10], dir: [0, 0, 1] }, identity)).toBeNull();
    expect(rayRect({ origin: [cx, cy, cz + 10], dir: [0, 0, 1] }, identity)).toBeNull();
  });
  it('follows the shop: turned 90° about +y, scaled by 2 and moved', () => {
    // Column-major: x -> -z, z -> x (rotation +90° about y), scale 2, translation (5, 0, 0).
    const m = [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 5, 0, 0, 1];
    const world: Vec3 = [5 + 2 * cz, 2 * cy, -2 * cx];
    expect(rayRect({ origin: [world[0] + 10, world[1], world[2]], dir: [-1, 0, 0] }, m)).toBeCloseTo(10, 6);
    // 1.5 m off along the window's width: inside the doubled half-width (2.02), outside the original (1.01).
    expect(rayRect({ origin: [world[0] + 10, world[1], world[2] + 1.5], dir: [-1, 0, 0] }, m)).not.toBeNull();
    expect(rayRect({ origin: [world[0] + 10, world[1] + 1.3, world[2]], dir: [-1, 0, 0] }, m)).toBeNull();
  });
});

describe('pickWindow', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const [cx, cy, cz] = WINDOW.centre;
  const hit = { origin: [cx, cy, cz + 10] as Vec3, dir: [0, 0, -1] as Vec3 };
  const miss = { origin: [cx + 5, cy, cz + 10] as Vec3, dir: [0, 0, -1] as Vec3 };

  it('returns the case playing in the window when the ray hits it', () => {
    expect(pickWindow(hit, identity, { screen: 'le-tigre-cakes', dressingMix: 0 })).toBe('le-tigre-cakes');
    expect(pickWindow(miss, identity, { screen: 'le-tigre-cakes', dressingMix: 0 })).toBeNull();
  });
  it('returns null when nothing plays in the window', () => {
    expect(pickWindow(hit, identity, { screen: null, dressingMix: 0 })).toBeNull();
  });
  // Review Focus 5: never open a case while two dressings are half mixed.
  it('opens nothing mid dressing transition, only the case that is fully shown', () => {
    for (const mix of [0.06, 0.3, 0.5, 0.7, 0.94]) {
      expect(pickWindow(hit, identity, { screen: 'los-3-toboganes', dressingMix: mix }), String(mix)).toBeNull();
    }
    expect(pickWindow(hit, identity, { screen: 'le-tigre-cakes', dressingMix: 0.05 })).toBe('le-tigre-cakes');
    expect(pickWindow(hit, identity, { screen: 'los-3-toboganes', dressingMix: 0.95 })).toBe('los-3-toboganes');
    expect(pickWindow(hit, identity, { screen: 'los-3-toboganes', dressingMix: 1 })).toBe('los-3-toboganes');
  });
});

describe('inspectPose', () => {
  const view = { aspect: 1440 / 900, fov: 16 };

  it('stands on the window normal and looks at its centre', () => {
    for (const layout of ['desktop', 'landscape', 'mobile'] as const) {
      for (const slug of ['le-tigre-cakes', 'los-3-toboganes'] as const) {
        const { position, target } = inspectPose(slug, layout, view);
        const { rotationY } = POSES[layout][slug];
        const d = [position[0] - target[0], position[1] - target[1], position[2] - target[2]];
        const len = Math.hypot(d[0], d[1], d[2]);
        expect(d[0] / len).toBeCloseTo(Math.sin(rotationY), 6);
        expect(d[1]).toBeCloseTo(0, 6);
        expect(d[2] / len).toBeCloseTo(Math.cos(rotationY), 6);
      }
    }
  });
  it('puts the window centre where the shop pose carries it', () => {
    const { position: p, rotationY: r, scale: s } = POSES.desktop['le-tigre-cakes'];
    const [x, y, z] = [WINDOW.centre[0], WINDOW.centre[1], WINDOW.centre[2] + SHOP_CENTRE_Z];
    const { target } = inspectPose('le-tigre-cakes', 'desktop', view);
    expect(target[0]).toBeCloseTo(p[0] + s * (x * Math.cos(r) + z * Math.sin(r)), 6);
    expect(target[1]).toBeCloseTo(p[1] + s * y, 6);
    expect(target[2]).toBeCloseTo(p[2] + s * (-x * Math.sin(r) + z * Math.cos(r)), 6);
  });
  it('frames the window at about 75% of the view height on a wide view', () => {
    const { position, target } = inspectPose('le-tigre-cakes', 'desktop', view);
    const d = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
    const visibleH = 2 * d * Math.tan(((view.fov / 2) * Math.PI) / 180);
    expect(WINDOW.height / visibleH).toBeCloseTo(0.75, 3);
  });
  it('backs off on a tall phone so the whole window width fits', () => {
    const phone = { aspect: 390 / 844, fov: 34 };
    const { position, target } = inspectPose('le-tigre-cakes', 'mobile', phone);
    const d = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
    const visibleW = 2 * d * Math.tan(((phone.fov / 2) * Math.PI) / 180) * phone.aspect;
    expect(WINDOW.width / visibleW).toBeLessThanOrEqual(0.9 + 1e-9);
    expect(WINDOW.width / visibleW).toBeGreaterThan(0.85);
  });
});
