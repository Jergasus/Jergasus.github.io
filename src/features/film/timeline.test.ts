import { describe, expect, it } from 'vitest';
import { BEATS, FILM_HEIGHT_VH, JOURNEY_END, SECTION_VH } from '@/content/story';
import { hubPose } from './hub';
import { NEXT_SHOP_X } from './street';
import {
  HUD_COUNT,
  HUD_LABELS,
  LAYOUTS,
  LINEAR_NEXT,
  PAPER,
  PIECE_COUNT,
  SPIKE_CLOCK as T,
  WINDOW,
  aliveFrameAt,
  createFrame,
  fitFov,
  frameAt,
  layoutFor,
  linearNext,
  nextPageCentre,
  pageCentre,
  spikeFrameAt,
  type FilmFrame,
  type Layout,
} from './timeline';

const LAYOUT_NAMES: Layout[] = ['mobile', 'desktop'];
const STEP = 1e-4;
const samples = (step = STEP, from = 0, to = 1) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.min(from + i * step, to));
const beat = (id: string) => BEATS.find((b) => b.id === id)!;
/** The film's scroll in viewport heights. */
const RUN = FILM_HEIGHT_VH - 1;

/** The largest difference between two camera poses (position, target, fov, roll). */
function cameraGap(a: FilmFrame, b: FilmFrame): number {
  let worst = Math.abs(a.camera.fov - b.camera.fov);
  worst = Math.max(worst, Math.abs(a.camera.roll - b.camera.roll));
  for (let i = 0; i < 3; i++) {
    worst = Math.max(worst, Math.abs(a.camera.position[i] - b.camera.position[i]));
    worst = Math.max(worst, Math.abs(a.camera.target[i] - b.camera.target[i]));
  }
  return worst;
}

describe.each(LAYOUT_NAMES)('frameAt: the journey, then the plaza (%s)', (layout) => {
  it('is pure: the same p gives the same frame, whatever came before', () => {
    const fresh = frameAt(0.3, layout);
    const reused = createFrame();
    for (const p of [0.9, 0.12, 1, 0.6]) frameAt(p, layout, reused);
    frameAt(0.3, layout, reused);
    expect(reused).toEqual(fresh);
    expect(frameAt(0.3, layout)).toEqual(fresh);
  });

  it('names the beat and the progress inside it', () => {
    const climb = beat('climb');
    const f = frameAt((climb.from + climb.to) / 2, layout);
    expect(f.beat).toBe('climb');
    expect(f.local).toBeCloseTo(0.5, 9);
    expect(frameAt(1, layout).beat).toBe('hub');
    expect(frameAt(0, layout).p).toBe(0);
  });

  it('runs the journey\'s progress linearly: 0 at the top, 1 at its end, then holds it', () => {
    expect(frameAt(0, layout).seq).toBe(0);
    expect(frameAt(JOURNEY_END / 2, layout).seq).toBeCloseTo(0.5, 9);
    expect(frameAt(JOURNEY_END, layout).seq).toBe(1);
    expect(frameAt(1, layout).seq).toBe(1);
    let prev = -1;
    for (const p of samples(1e-3)) {
      const { seq } = frameAt(p, layout);
      expect(seq, `p ${p}`).toBeGreaterThanOrEqual(prev);
      prev = seq;
    }
  });

  it('hands over to the real-time plaza exactly where the sequence ends, never before', () => {
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      expect(f.plaza, `p ${p}`).toBe(p >= JOURNEY_END);
      // The ink world shows all along (the plaza is part of it), and nothing of the old night or build ever does.
      expect(f.street, `p ${p}`).toBe(1);
      expect(f.build).toBe(0);
      expect(f.crossed).toBe(false);
      expect(f.flash).toBe(0);
      expect(f.explore).toBe(0);
      expect(f.paper).toBe(false);
      expect(f.shop).toBe(false);
    }
  });

  it('holds the real-time camera on the hand-off camera (the journey\'s last frame) all through', () => {
    const pose = hubPose(layout, { x: 0, z: 0 });
    for (const p of [0, 0.5, JOURNEY_END, 1]) {
      const f = frameAt(p, layout);
      expect(f.camera.position).toEqual(pose.position);
      expect(f.camera.target).toEqual(pose.target);
      expect(f.camera.fov).toBe(pose.fov);
      expect(f.camera.cover).toBe(pose.cover);
      expect(f.camera.roll).toBe(0);
    }
  });

  // Task 8, point 5 (owner: "la línea del bottom con toda la info aparece antes de haber completado el scroll en la
  // plaza y poderte mover"): the plaza goes live, and its chrome shows, only once the arrival is complete: the descent
  // done and the camera at rest on the hand-off view (the damped progress past the journey's end, in the hold). Task
  // 6a had it live from the plaza beat on, ~0.6 vh of scroll before.
  it('the plaza is live (hub ≥ 0.5) only once the arrival is complete: the camera at rest on the hand-off view', () => {
    const on = samples(1e-5, 0.5).find((p) => frameAt(p, layout).hub >= 0.5)!;
    expect(on).toBeGreaterThanOrEqual(JOURNEY_END);
    expect(frameAt(on, layout).plaza).toBe(true);
    expect(frameAt(on, layout).seq).toBe(1);
    // just inside the hold at the end of the scroll (~0.01 vh past the arrival), well before its end
    expect((on - JOURNEY_END) * RUN).toBeLessThan(0.02);
    expect(on).toBeLessThan(1);
    expect(frameAt(1, layout).hub).toBe(1);
    for (const p of samples(1e-3)) if (p < JOURNEY_END) expect(frameAt(p, layout).hub, `p ${p}`).toBe(0);
    // no longer at the plaza beat's start (Task 6a's early live plaza)
    expect(frameAt(beat('hub').from + 0.02, layout).hub).toBe(0);
  });

  it('shows the WhatsApp pill with the plaza: only once the arrival is complete', () => {
    for (const p of samples(1e-4)) {
      const f = frameAt(p, layout);
      if (p < JOURNEY_END) expect(f.pill, `p ${p}`).toBe(0);
      expect(f.pill, `p ${p}`).toBe(f.hub);
    }
    expect(frameAt(1, layout).pill).toBe(1);
  });

  it('shows the name and the scroll cue at the top, gone as the climb starts', () => {
    expect(frameAt(0, layout).name).toBe(1);
    expect(frameAt(0, layout).cue).toBe(1);
    expect(frameAt(beat('climb').from, layout).name).toBe(0);
    expect(frameAt(beat('climb').from, layout).cue).toBe(0);
  });

  // Task 6d, item 6: the cue leaves at the first scroll, within ~40 px (a film of RUN_VH x 900 px)
  it('drops the scroll cue at the first scroll', () => {
    const px = (n: number) => n / (FILM_HEIGHT_VH * 900 - 900);
    expect(frameAt(px(2), layout).cue).toBe(1);
    expect(frameAt(px(45), layout).cue).toBe(0);
  });

  it('fills a given frame in place: no new objects or arrays', () => {
    const out = createFrame();
    const refs = [out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood];
    expect(frameAt(0.42, layout, out)).toBe(out);
    refs.forEach((ref, i) => expect([out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood][i]).toBe(ref));
  });
});

/*
 * The stall stories' dive and build (shopTimeline.ts) run on the approved spike's clock s: the approach,
 * the glass at T.pc, the landing at T.pl, the build to T.end. The journey no longer plays it, the stories do.
 */
describe.each(LAYOUT_NAMES)('spikeFrameAt: the dive and the build on the spike clock (%s)', (layout) => {
  const S = samples(STEP, T.p0, T.end);

  it('is pure and never jumps (no cuts)', () => {
    expect(spikeFrameAt(0.5, layout)).toEqual(spikeFrameAt(0.5, layout, spikeFrameAt(0.2, layout)));
    let prev = spikeFrameAt(T.p0, layout);
    let worst = 0;
    for (const s of S) {
      const f = spikeFrameAt(s, layout);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = f;
    }
    expect(worst).toBeLessThan(0.2);
  });

  it('builds the site only after the landing: 0 before it, 1 once every piece is in', () => {
    for (const s of S) {
      const f = spikeFrameAt(s, layout);
      if (s <= T.pl) expect(f.build, `s ${s}`).toBe(0);
      expect(f.build).toBeGreaterThanOrEqual(0);
      expect(f.build).toBeLessThanOrEqual(1);
    }
    expect(spikeFrameAt(T.end, layout).build).toBe(1);
  });

  // The flash is measured in scroll: a story's dive section (SECTION_VH.dive) runs s from T.p0 to T.pl.
  it('flashes at the glass only, over less than 0.15 viewport heights of the dive\'s scroll', () => {
    let peak = { s: -1, value: 0 };
    let lit = 0;
    for (const s of S) {
      const { flash } = spikeFrameAt(s, layout);
      if (flash > peak.value) peak = { s, value: flash };
      if (flash > 0.05 && s <= T.pl) lit += STEP;
    }
    expect(Math.abs(peak.s - T.pc)).toBeLessThan(0.01);
    expect(peak.value).toBeGreaterThan(0.9);
    expect((lit / (T.pl - T.p0)) * SECTION_VH.dive).toBeLessThan(0.15);
  });

  it('ripples only after the glass and snaps every piece in by the end of the build', () => {
    expect(spikeFrameAt(T.p0, layout).ripple).toBe(0);
    const end = spikeFrameAt(T.end, layout);
    expect(end.snap).toHaveLength(PIECE_COUNT);
    for (const s of end.snap) expect(s).toBe(1);
    expect(S.some((s) => spikeFrameAt(s, layout).snap.some((x) => x > 1))).toBe(true);
  });

  it('the build HUD labels show only during the build, follow their pieces and decode by the snap', () => {
    expect(HUD_LABELS).toEqual(['header', 'hero', 'text', 'buttons', 'size']);
    let seen = 0;
    for (const s of samples(1e-3, T.p0, T.end)) {
      const f = spikeFrameAt(s, layout);
      expect(f.hud).toHaveLength(HUD_COUNT);
      if (s < T.pl) for (const h of f.hud) expect(h, `s ${s}`).toBe(0);
      for (let i = 0; i < 3; i++) if (f.appear[i] === 0) expect(f.hud[i], `s ${s} label ${i}`).toBe(0);
      for (let i = 0; i < 3; i++) if (f.flood[i] >= 1) expect(f.decode[i], `s ${s} label ${i}`).toBe(1);
      if (f.hud.every((h) => h === 1)) seen++;
    }
    expect(seen).toBeGreaterThan(0);
    expect(spikeFrameAt(T.end, layout).hud.every((h) => h === 0)).toBe(true);
  });
});

describe.each(LAYOUT_NAMES)('aliveFrameAt: the built site, explorable (%s)', (layout) => {
  it('holds the camera still where the build settled', () => {
    expect(cameraGap(aliveFrameAt(0, layout), spikeFrameAt(T.end, layout))).toBeLessThan(1e-9);
    expect(cameraGap(aliveFrameAt(0, layout), aliveFrameAt(1, layout))).toBe(0);
  });

  it('is explorable right as it starts and stops before it ends', () => {
    expect(aliveFrameAt(0, layout).explore).toBe(0);
    expect(aliveFrameAt(0.08, layout).explore).toBe(1);
    expect(aliveFrameAt(0.5, layout).explore).toBe(1);
    expect(aliveFrameAt(0.98, layout).explore).toBeLessThan(0.5);
    expect(aliveFrameAt(1, layout).explore).toBe(0);
    expect(aliveFrameAt(0.5, layout).exploreCase).toBe(0);
  });

  it('plays no video: the frame has no clip state at all', () => {
    const f = aliveFrameAt(0.5, layout) as unknown as Record<string, unknown>;
    for (const key of ['alive', 'caption', 'clipNear']) expect(f, key).not.toHaveProperty(key);
  });
});

describe.each(LAYOUT_NAMES)('linearNext: Task 3\'s paper unfold, kept for the stories (%s)', (layout) => {
  it('out, down the street and into the next, then the paper', () => {
    const out = createFrame();
    let prev = structuredClone(linearNext(0, layout, out));
    let worst = 0;
    const phases: string[] = [];
    for (let u = 0; u <= 1 + 1e-9; u += 2e-4) {
      const f = linearNext(Math.min(u, 1), layout, out);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = structuredClone(f);
      const phase = f.crossed ? 'sketch' : f.paper ? 'paper' : f.street > 0 ? 'street' : null;
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }
    expect(worst).toBeLessThan(0.12);
    expect(phases).toEqual(['sketch', 'street', 'paper']);
    const into = linearNext(LINEAR_NEXT.cross + 1e-4, layout, createFrame()).camera.position;
    expect(Math.abs(into[0] - (NEXT_SHOP_X + WINDOW.x))).toBeLessThan(0.05);
    const end = linearNext(1, layout, createFrame());
    expect(end.camera.target[0]).toBeCloseTo(nextPageCentre(layout)[0], 6);
    expect(end.unfold).toBe(1);
    for (let i = 0; i < PAPER[layout].folds; i++) expect(end.folds[i]).toBe(1);
    expect(linearNext(0, layout, createFrame()).unfold).toBe(0);
  });
});

/** The share of the view's height the settled page fills (the page faces the camera once settled). */
function pageFill(layout: Layout): number {
  const f = spikeFrameAt(T.end, layout);
  const c = pageCentre(layout);
  const d = Math.hypot(c[0] - f.camera.position[0], c[1] - f.camera.position[1], c[2] - f.camera.position[2]);
  return LAYOUTS[layout].page.h / (2 * d * Math.tan(((f.camera.fov / 2) * Math.PI) / 180));
}

describe('layout', () => {
  it('a phone sees its built site with air around it: 76-84% of the height once settled', () => {
    const fill = pageFill('mobile');
    expect(fill).toBeGreaterThanOrEqual(0.76);
    expect(fill).toBeLessThanOrEqual(0.84);
  });

  it('a phone sees the whole settled page inside the view, a little above centre', () => {
    const f = spikeFrameAt(T.end, 'mobile');
    const c = pageCentre('mobile');
    expect(f.camera.target[1]).toBeLessThan(c[1]);
    expect(c[1] - f.camera.target[1]).toBeLessThan(0.05 * LAYOUTS.mobile.page.h * 2);
  });

  it('a portrait view builds in the phone layout', () => {
    expect(layoutFor(390 / 844)).toBe('mobile');
    expect(layoutFor(0.99)).toBe('mobile');
    expect(layoutFor(1440 / 900)).toBe('desktop');
  });

  it('fitFov keeps the authored width on a narrower view and the authored height on a wider one', () => {
    expect(fitFov(50, 'mobile', 390 / 844)).toBeCloseTo(50, 9);
    expect(fitFov(50, 'mobile', 0.6)).toBe(50);
    const narrow = fitFov(50, 'mobile', 0.4);
    expect(narrow).toBeGreaterThan(50);
    const tanH = (fov: number, aspect: number) => Math.tan(((fov / 2) * Math.PI) / 180) * aspect;
    expect(tanH(narrow, 0.4)).toBeCloseTo(tanH(50, 390 / 844), 9);
  });
});
