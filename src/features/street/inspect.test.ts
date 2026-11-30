import { describe, expect, it } from 'vitest';
import { stalls, type StallId } from '@/content/stalls';
import {
  INSPECT_DISTANCE,
  inspectable,
  inspectPose,
  isSceneTarget,
  isTap,
  leanToward,
  pickStall,
  rayBox,
  screenCenter,
  screenNormal,
  stallBox,
} from './inspect';
import { stallPlacement, type Vec3 } from './layout';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(...a);
const deg = (d: number) => (d * Math.PI) / 180;

describe('inspectPose', () => {
  const screens = stalls.filter((s) => s.screen !== 'none').map((s) => s.id);

  it('puts the camera on the screen normal, 0.9-1.6 m in front of it, looking at its centre', () => {
    for (const id of screens) {
      const { position, target } = inspectPose(id);
      const centre = screenCenter(id);
      expect(target).toEqual(centre);
      const offset = sub(position, centre);
      const d = len(offset);
      expect(d).toBeGreaterThanOrEqual(0.9 - 1e-9);
      expect(d).toBeLessThanOrEqual(1.6 + 1e-9);
      // Along the normal: no sideways or vertical component.
      const n = screenNormal(id);
      const along = offset[0] * n[0] + offset[1] * n[1] + offset[2] * n[2];
      expect(along).toBeCloseTo(d, 6);
    }
  });

  it('faces the street: the camera stands between the screen and the centreline', () => {
    for (const id of screens) {
      const { position } = inspectPose(id);
      const stallX = stallPlacement(id).position[0];
      expect(Math.abs(position[0])).toBeLessThan(Math.abs(stallX));
    }
  });

  it('backs off on a tall phone so the whole screen width fits', () => {
    const desktop = len(sub(inspectPose('questday').position, screenCenter('questday')));
    const phone = len(sub(inspectPose('questday', { aspect: 375 / 812, fov: 72 }).position, screenCenter('questday')));
    expect(phone).toBeGreaterThan(desktop);
    expect(phone).toBeLessThanOrEqual(INSPECT_DISTANCE.max);
  });

  it('throws for a stall without a screen', () => {
    expect(() => inspectPose('yokaido')).toThrow();
  });
});

describe('inspectable', () => {
  it('follows stalls[].screen', () => {
    const expected: Record<StallId, string> = {
      'le-tigre-cakes': 'clip',
      questday: 'clip',
      sakurai: 'clip',
      'rally-voley': 'still',
      yokaido: 'section',
      'tu-negocio': 'section',
    };
    for (const s of stalls) expect(inspectable(s.id)).toBe(expected[s.id]);
  });
});

describe('pickStall', () => {
  it('returns the nearest hit', () => {
    expect(
      pickStall([
        { id: 'sakurai', distance: 9 },
        { id: 'questday', distance: 4 },
        { id: 'rally-voley', distance: 12 },
      ]),
    ).toBe('questday');
  });
  it('returns null with no hit', () => {
    expect(pickStall([])).toBeNull();
  });
});

describe('rayBox', () => {
  const box = { min: [-1, -1, -1] as Vec3, max: [1, 1, 1] as Vec3 };
  it('hits a box in front and gives the entry distance', () => {
    expect(rayBox([0, 0, 5], [0, 0, -1], box)).toBeCloseTo(4, 6);
  });
  it('misses a box beside or behind the ray', () => {
    expect(rayBox([3, 0, 5], [0, 0, -1], box)).toBeNull();
    expect(rayBox([0, 0, 5], [0, 0, 1], box)).toBeNull();
  });
  it('a ray from the street centre toward a stall hits its box', () => {
    const [x, , z] = stallPlacement('questday').position;
    const origin: Vec3 = [0, 1.6, z + 2];
    const dir = sub([x, 1.3, z], origin);
    const n = len(dir);
    expect(rayBox(origin, [dir[0] / n, dir[1] / n, dir[2] / n], stallBox('questday'))).not.toBeNull();
  });
});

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

  const section = node('SECTION', { 'data-street-stop': 'questday' });
  const stage = node('DIV', {}, section);
  const card = node('ARTICLE', { 'data-card': '' }, section);
  const link = node('A', { href: '/work/questday/' }, card);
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
    const hero = node('SECTION', { 'data-street-stop': 'entrance' });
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

describe('leanToward', () => {
  it('turns toward a point off to the side, capped at the max', () => {
    const out = { yaw: 0, pitch: 0 };
    leanToward(out, [0, 1.6, 0], [0, 1.6, -10], [10, 1.6, -10], deg(2));
    expect(out.yaw).toBeCloseTo(deg(2), 6);
    expect(out.pitch).toBeCloseTo(0, 6);
  });
  it('turns only as far as needed when the point is nearly in view', () => {
    const out = { yaw: 0, pitch: 0 };
    const angle = deg(1);
    leanToward(out, [0, 1.6, 0], [0, 1.6, -10], [Math.tan(angle) * 10, 1.6, -10], deg(2));
    expect(out.yaw).toBeCloseTo(angle, 6);
  });
  it('turns left and down for a point left and below', () => {
    const out = { yaw: 0, pitch: 0 };
    leanToward(out, [0, 1.6, 0], [0, 1.6, -10], [-10, 0, -10], deg(2));
    expect(out.yaw).toBeCloseTo(-deg(2), 6);
    expect(out.pitch).toBeCloseTo(-deg(2), 6);
  });
});
