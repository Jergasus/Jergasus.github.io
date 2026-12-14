import { describe, expect, it } from 'vitest';
import { PANEL, PHONE_MAX_HEIGHT, PHONE_MAX_WIDTH, livePanel, panelOrigin } from './livePlacement';

describe('livePanel (where the real site opens: near full screen, Igloo style)', () => {
  it('takes the whole screen on a phone', () => {
    expect(livePanel({ width: 390, height: 844 })).toEqual({ mode: 'full', x: 0, y: 0, width: 390, height: 844 });
    expect(livePanel({ width: PHONE_MAX_WIDTH - 1, height: 500 }).mode).toBe('full');
  });

  it('takes the whole screen on a phone on its side too (a landscape phone is wide but short)', () => {
    expect(livePanel({ width: 844, height: 390 })).toEqual({ mode: 'full', x: 0, y: 0, width: 844, height: 390 });
    expect(livePanel({ width: 932, height: PHONE_MAX_HEIGHT - 1 }).mode).toBe('full');
    expect(livePanel({ width: 1024, height: 768 }).mode).toBe('panel');
  });

  it('is a centred panel of min(94vw, 1600px) × 90vh on a tablet or a desktop', () => {
    const desk = livePanel({ width: 1440, height: 900 });
    expect(desk.mode).toBe('panel');
    expect(desk.width).toBeCloseTo(0.94 * 1440, 9);
    expect(desk.height).toBeCloseTo(0.9 * 900, 9);
    expect(desk.x).toBeCloseTo((1440 - desk.width) / 2, 9);
    expect(desk.y).toBeCloseTo((900 - desk.height) / 2, 9);
    const wide = livePanel({ width: 2560, height: 1440 });
    expect(wide.width).toBe(PANEL.maxWidth);
    expect(wide.x).toBe((2560 - 1600) / 2);
    const tablet = livePanel({ width: PHONE_MAX_WIDTH, height: 1024 });
    expect(tablet.mode).toBe('panel');
    expect(tablet.width).toBeCloseTo(0.94 * PHONE_MAX_WIDTH, 9);
  });

  it('starts from the tap point: the panel grows out of where the visitor tapped (its transform origin)', () => {
    const panel = livePanel({ width: 1440, height: 900 });
    expect(panelOrigin({ x: 700, y: 400 }, panel)).toBe(`${Math.round(700 - panel.x)}px ${Math.round(400 - panel.y)}px`);
    // A tap outside the panel is kept on its edge.
    expect(panelOrigin({ x: 0, y: 0 }, panel)).toBe('0px 0px');
    expect(panelOrigin(null, panel)).toBe(`${Math.round(panel.width / 2)}px ${Math.round(panel.height / 2)}px`);
  });
});
