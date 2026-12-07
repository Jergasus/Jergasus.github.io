import { describe, expect, it } from 'vitest';
import { cubicBezier } from './ease';
import { BLUR_FROM, CLOSE, OPEN, SITE_EASE, ZOOM_EASE, filmZoom, siteIn, siteOut, zoomOrigin } from './liveTransition';

const curve = (css: string) => cubicBezier(...(css.match(/[\d.]+/g)!.map(Number) as [number, number, number, number]));

const ALLOWED = new Set(['transform', 'filter', 'opacity', 'offset', 'easing']);
const props = (frames: Keyframe[]) => frames.flatMap((f) => Object.keys(f));

describe('the explore transition (owner, 2026-12-01: zoom into the site, then blur)', () => {
  it('opens in about 600-640 ms and closes in about 450 ms', () => {
    expect(OPEN.total).toBeGreaterThanOrEqual(600);
    expect(OPEN.total).toBeLessThanOrEqual(640);
    expect(CLOSE.total).toBeLessThanOrEqual(450);
    expect(CLOSE.total).toBeGreaterThanOrEqual(350);
  });

  it('animates only transform, filter and opacity', () => {
    for (const frames of [filmZoom(), siteIn(), siteOut()]) for (const p of props(frames)) expect(ALLOWED.has(p), p).toBe(true);
  });

  it('the film zooms in first (scale ~1.35) and blurs only after its first ~35%', () => {
    const frames = filmZoom();
    expect(frames[0]).toMatchObject({ transform: 'scale(1)', filter: 'blur(0px) brightness(1)' });
    const last = frames[frames.length - 1];
    expect(last.transform).toBe('scale(1.35)');
    expect(last.filter).toMatch(/^blur\(16px\)/);
    // Still sharp until 35% of the way.
    const sharp = frames.find((f) => f.offset === BLUR_FROM)!;
    expect(sharp.filter).toBe('blur(0px) brightness(1)');
  });

  // Task 6c, motion audit 4: the old ease-in sat still for ~300 ms (scale 1.022 at 304 ms) and blurred ~70 ms after
  // the panel had arrived; the panel must come out of the blur.
  it('answers the tap at once, and the film blurs before the panel comes', () => {
    const zoom = curve(ZOOM_EASE);
    const scaleAt = (ms: number) => {
      const e = zoom(ms / OPEN.total);
      return e <= BLUR_FROM ? 1 + (0.18 * e) / BLUR_FROM : 1.18 + (0.17 * (e - BLUR_FROM)) / (1 - BLUR_FROM);
    };
    expect(scaleAt(80)).toBeGreaterThan(1.02);
    expect(scaleAt(160)).toBeGreaterThan(1.08);
    // the blur starts (eased BLUR_FROM) before the panel starts to show
    let blurAt = 0;
    while (zoom(blurAt / OPEN.total) < BLUR_FROM) blurAt += 1;
    expect(blurAt).toBeLessThan(OPEN.siteDelay);
  });

  it('the panel leaves on an ease-out: it answers Close at once', () => {
    expect(curve(SITE_EASE)(55 / CLOSE.site)).toBeGreaterThan(0.4);
    expect(CLOSE.site).toBeLessThanOrEqual(200);
  });

  it('the panel arrives from the blur, starting smaller (near the tap point, its origin), and ends sharp; it leaves the same way', () => {
    const into = siteIn();
    expect(into[0]).toMatchObject({ opacity: 0, filter: 'blur(12px)', transform: 'scale(0.86)' });
    expect(into[into.length - 1]).toMatchObject({ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' });
    const out = siteOut();
    expect(out[0]).toMatchObject({ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' });
    expect(out[out.length - 1].opacity).toBe(0);
    expect(out[out.length - 1].transform).toBe('scale(0.9)');
    expect(OPEN.siteDelay + OPEN.site).toBe(OPEN.total);
  });

  it('the exit starts from the look the site has right now, so an early Esc never flashes it sharp', () => {
    const now = { opacity: '0', filter: 'blur(12px)', transform: 'scale(0.86)' };
    const out = siteOut(now);
    expect(out[0]).toMatchObject(now);
    expect(out[out.length - 1].opacity).toBe(0);
  });

  it('zooms toward the tap point, kept on the view', () => {
    expect(zoomOrigin({ x: 200, y: 300 }, { width: 390, height: 844 })).toBe('200px 300px');
    expect(zoomOrigin({ x: -40, y: 900 }, { width: 390, height: 844 })).toBe('0px 844px');
    expect(zoomOrigin(null, { width: 1440, height: 900 })).toBe('720px 450px');
  });
});
