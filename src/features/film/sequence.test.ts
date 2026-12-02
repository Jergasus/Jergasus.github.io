import { describe, expect, it } from 'vitest';
import {
  POSTER,
  READY_KEYS,
  coverRect,
  drawOps,
  formatFor,
  frameUrl,
  isKeyframe,
  keyframes,
  nearestLoaded,
  nextToLoad,
  parseManifest,
  readyFrames,
  sequenceFrame,
  type JourneyManifest,
} from './sequence';

const MANIFEST: JourneyManifest = {
  version: 1,
  phone: { width: 585, height: 1266, count: 97, poster: 'phone/0000.avif', keyStride: 8 },
  desktop: { width: 1440, height: 900, count: 97, poster: 'desktop/0000.avif', keyStride: 8 },
  handoff: {
    phone: { position: [-2.3, 15.6, 25.4], quaternion: [-0.2, 0, 0, 0.98], fov: 55.1 },
    desktop: { position: [-0.46, 13.4, 22.9], quaternion: [-0.2, 0, 0, 0.98], fov: 46.8 },
  },
};

describe('sequenceFrame: the frame for a sequence position (pure)', () => {
  it('maps 0 to the poster and 1 to the last frame, exactly', () => {
    expect(sequenceFrame(0, 97)).toEqual({ a: 0, b: 0, w: 0 });
    expect(sequenceFrame(1, 97)).toEqual({ a: 96, b: 96, w: 0 });
  });

  it('cross-fades between the two neighbouring frames, the weights summing to 1', () => {
    for (let s = 0; s <= 1; s += 0.0137) {
      const f = sequenceFrame(s, 97);
      expect(f.b - f.a).toBeLessThanOrEqual(1);
      expect(f.w).toBeGreaterThanOrEqual(0);
      expect(f.w).toBeLessThan(1);
      expect(f.a + f.w).toBeCloseTo(s * 96, 9);
    }
    expect(sequenceFrame(0.5 / 96, 97)).toEqual({ a: 0, b: 1, w: 0.5 });
  });

  it('is pure: the same position gives the same frame; it clamps outside 0..1 and survives a one-frame sequence', () => {
    expect(sequenceFrame(0.31, 97)).toEqual(sequenceFrame(0.31, 97));
    const out = { a: 0, b: 0, w: 0 };
    expect(sequenceFrame(0.31, 97, out)).toBe(out);
    expect(sequenceFrame(-1, 97)).toEqual({ a: 0, b: 0, w: 0 });
    expect(sequenceFrame(2, 97)).toEqual({ a: 96, b: 96, w: 0 });
    expect(sequenceFrame(0.5, 1)).toEqual({ a: 0, b: 0, w: 0 });
  });
});

describe('drawOps: the cross-fade as the canvas draws it', () => {
  /** Each frame's share of the picture after the ops, drawn source-over in order. */
  const weights = (ops: { frame: number; alpha: number }[]) => {
    const share = new Map<number, number>();
    for (const op of ops) {
      for (const [k, v] of share) share.set(k, v * (1 - op.alpha));
      share.set(op.frame, (share.get(op.frame) ?? 0) + op.alpha);
    }
    return share;
  };

  it('draws a opaque, then b at w: a × (1 - w) + b × w, the weights summing to 1', () => {
    for (let s = 0; s <= 1; s += 0.0137) {
      const f = sequenceFrame(s, 97);
      const w = weights(drawOps(f.a, f.b, f.w));
      expect(w.get(f.a)).toBeCloseTo(1 - f.w, 12);
      if (f.b !== f.a) expect(w.get(f.b) ?? 0).toBeCloseTo(f.w, 12);
      expect([...w.values()].reduce((x, y) => x + y, 0)).toBeCloseTo(1, 12);
    }
  });

  it('draws the first frame alone when there is no second (missing, or on a frame exactly)', () => {
    expect(drawOps(5, -1, 0.4)).toEqual([{ frame: 5, alpha: 1 }]);
    expect(drawOps(5, 6, 0)).toEqual([{ frame: 5, alpha: 1 }]);
  });
});

describe('progressive loading: the poster, every keyStride-th frame, then the rest', () => {
  it('the keyframes are every keyStride-th frame, the poster first and the last frame (the hand-off) always among them', () => {
    expect(keyframes(97, 8)).toEqual([0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96]);
    expect(keyframes(100, 8).at(-1)).toBe(99);
    expect(isKeyframe(99, 100, 8)).toBe(true);
    expect(isKeyframe(9, 100, 8)).toBe(false);
  });

  it('loads in order: the poster, then the keyframes, then the rest (nearest the view first)', () => {
    const loaded = new Uint8Array(17);
    const order: number[] = [];
    for (let i = 0; i < 17; i++) {
      const next = nextToLoad(loaded, 4, 0);
      order.push(next);
      loaded[next] = 1;
    }
    expect(order).toEqual([0, 4, 8, 12, 16, 1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]);
    expect(nextToLoad(loaded, 4, 0)).toBe(-1);
  });

  it('fills the rest around where the visitor is, so a deep scroll sharpens first where it looks', () => {
    const loaded = new Uint8Array(17);
    for (const k of keyframes(17, 4)) loaded[k] = 1;
    expect(nextToLoad(loaded, 4, 10)).toBe(10);
    loaded[10] = 1;
    expect([9, 11]).toContain(nextToLoad(loaded, 4, 10));
  });

  it('a missing frame falls back to the nearest loaded one (the earlier on a tie), none when nothing is loaded', () => {
    const loaded = new Uint8Array(20);
    expect(nearestLoaded(5, loaded)).toBe(-1);
    loaded[0] = 1;
    loaded[8] = 1;
    expect(nearestLoaded(5, loaded)).toBe(8);
    expect(nearestLoaded(4, loaded)).toBe(0);
    expect(nearestLoaded(3, loaded)).toBe(0);
    expect(nearestLoaded(8, loaded)).toBe(8);
    expect(nearestLoaded(19, loaded)).toBe(8);
  });

  it('the real load is the poster and the first keyframes: what the opening needs', () => {
    expect(readyFrames(97, 8)).toEqual([0, 8, 16, 24, 32].slice(0, READY_KEYS + 1));
    expect(readyFrames(3, 8)).toEqual([0, 2]);
  });
});

describe('the manifest (the frame contract shared with the art task)', () => {
  it('reads a valid manifest', () => {
    expect(parseManifest(structuredClone(MANIFEST))).toEqual(MANIFEST);
  });

  it('refuses a manifest that breaks the contract', () => {
    const broken = (patch: (m: Record<string, unknown>) => void) => {
      const m = structuredClone(MANIFEST) as unknown as Record<string, unknown>;
      patch(m);
      return () => parseManifest(m);
    };
    expect(broken((m) => (m.version = 2))).toThrow();
    expect(broken((m) => delete m.phone)).toThrow();
    expect(broken((m) => ((m.desktop as Record<string, unknown>).count = 0))).toThrow();
    expect(broken((m) => ((m.phone as Record<string, unknown>).keyStride = 0))).toThrow();
    expect(broken((m) => delete (m.handoff as Record<string, unknown>).desktop)).toThrow();
    expect(broken((m) => (((m.handoff as Record<string, Record<string, unknown>>).phone).quaternion = [0, 0, 1]))).toThrow();
  });

  it('names its frames with four digits from 0000, per format; the poster is the first', () => {
    expect(frameUrl('/film/journey', 'phone', 0)).toBe('/film/journey/phone/0000.avif');
    expect(POSTER).toEqual({ phone: 'phone/0000.avif', desktop: 'desktop/0000.avif' });
    expect(frameUrl('/film/journey', 'desktop', 123)).toBe('/film/journey/desktop/0123.avif');
  });

  it('a portrait view plays the phone frames, a landscape one the desktop frames (as the 3D layout)', () => {
    expect(formatFor(390 / 844)).toBe('phone');
    expect(formatFor(0.99)).toBe('phone');
    expect(formatFor(1)).toBe('desktop');
    expect(formatFor(1440 / 900)).toBe('desktop');
  });
});

describe('coverRect: a frame drawn as object-fit: cover', () => {
  it('fills the view, centred, cropping the overflow', () => {
    expect(coverRect(585, 1266, 585, 1266)).toEqual({ x: 0, y: 0, w: 585, h: 1266 });
    const wide = coverRect(100, 200, 200, 200);
    expect(wide).toEqual({ x: 0, y: -100, w: 200, h: 400 });
    const tall = coverRect(200, 100, 100, 100);
    expect(tall).toEqual({ x: -50, y: 0, w: 200, h: 100 });
  });
});
