import { describe, expect, it } from 'vitest';
import { BEATS, FILM_HEIGHT_VH, beatMid } from '@/content/story';
import { HUB, hubPose, project } from './hub';
import { NEXT_SHOP_X } from './street';
import { createFrame, fitFov, frameAt, HUD_COUNT, HUD_LABELS, layoutFor, LAYOUTS, LINEAR_NEXT, linearNext, nextPageCentre, pageCentre, PAPER, PIECE_COUNT, WINDOW, type FilmFrame, type Layout } from './timeline';

const LAYOUT_NAMES: Layout[] = ['mobile', 'desktop'];
const STEP = 1e-4;
const samples = (step = STEP) => Array.from({ length: Math.round(1 / step) + 1 }, (_, i) => Math.min(i * step, 1));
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

describe.each(LAYOUT_NAMES)('frameAt (%s)', (layout) => {
  it('is pure: the same p gives the same frame, whatever came before', () => {
    const fresh = frameAt(0.3, layout);
    const reused = createFrame();
    for (const p of [0.9, 0.12, 0.6]) frameAt(p, layout, reused);
    frameAt(0.3, layout, reused);
    expect(reused).toEqual(fresh);
    expect(frameAt(0.3, layout)).toEqual(fresh);
  });

  it('names the beat and the progress inside it', () => {
    const build = beat('build');
    const f = frameAt((build.from + build.to) / 2, layout);
    expect(f.beat).toBe('build');
    expect(f.local).toBeCloseTo(0.5, 9);
    expect(frameAt(1, layout).beat).toBe('hub');
    expect(frameAt(0, layout).p).toBe(0);
  });

  it('keeps the camera continuous at every beat boundary', () => {
    for (const b of BEATS.slice(1, -1)) {
      const gap = cameraGap(frameAt(b.from - STEP, layout), frameAt(b.from + STEP, layout));
      expect(gap, `${b.id} at ${b.from}`).toBeLessThan(1e-3);
    }
  });

  it('never jumps anywhere in the film (no cuts)', () => {
    let prev = frameAt(0, layout);
    let worst = 0;
    for (const p of samples()) {
      const f = frameAt(p, layout);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = f;
    }
    // The fastest moment is the dive into the glass: still a few cm per 1e-4 of p.
    expect(worst).toBeLessThan(0.2);
  });

  it('builds the site only in the build beat: 0 before it, 1 after it', () => {
    const build = beat('build');
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      if (p <= build.from) expect(f.build, `p ${p}`).toBe(0);
      if (p >= build.to) expect(f.build, `p ${p}`).toBe(1);
      expect(f.build).toBeGreaterThanOrEqual(0);
      expect(f.build).toBeLessThanOrEqual(1);
    }
    expect(frameAt(build.to, layout).build).toBe(1);
    expect(frameAt(build.from + (build.to - build.from) * 0.2, layout).build).toBeGreaterThan(0);
  });

  // The flash is measured in scroll distance (p), not time: `lit` is the stretch of p where it shows.
  it('flashes inside the dive only, over less than 0.15 viewport heights of scroll', () => {
    const dive = beat('dive');
    let peak = { p: -1, value: 0 };
    let lit = 0;
    for (const p of samples()) {
      const { flash } = frameAt(p, layout);
      if (flash > peak.value) peak = { p, value: flash };
      if (flash > 0.05) lit += STEP;
      if (p < dive.from || p > dive.to) expect(flash, `p ${p}`).toBe(0);
    }
    expect(peak.p).toBeGreaterThan(dive.from);
    expect(peak.p).toBeLessThan(dive.to);
    expect(peak.value).toBeGreaterThan(0.9);
    // In viewport heights of scroll: about 0.1 vh, so ≤ 0.15 s at a calm 1 vh/s.
    expect(lit * RUN).toBeLessThan(0.15);
  });

  it('ripples only after the glass and snaps every piece in by the end of the build', () => {
    const dive = beat('dive');
    expect(frameAt(dive.from, layout).ripple).toBe(0);
    const end = frameAt(beat('build').to, layout);
    expect(end.snap).toHaveLength(PIECE_COUNT);
    for (const s of end.snap) expect(s).toBe(1);
    // The click: a piece overshoots its slot a little just before it settles.
    const overshoot = samples().some((p) => frameAt(p, layout).snap.some((s) => s > 1));
    expect(overshoot).toBe(true);
  });

  it('is back to the night pose, unlit and unbuilt, at p = 0', () => {
    const night = frameAt(0, layout);
    expect(night.build).toBe(0);
    expect(night.flash).toBe(0);
    expect(night.ripple).toBe(0);
    expect(night.snap.every((s) => s === 0)).toBe(true);
    expect(night.crossed).toBe(false);
    expect(cameraGap(night, frameAt(beat('night').to, layout))).toBe(0);
  });

  it('shows the WhatsApp pill only from the plaza on (spec §8f: hidden through act 1 and the exit)', () => {
    const street = beat('hub');
    for (const p of samples(1e-3)) {
      const { pill } = frameAt(p, layout);
      if (p < street.from) expect(pill, `p ${p}`).toBe(0);
      if (p >= street.from + 0.012) expect(pill, `p ${p}`).toBe(1);
    }
  });

  it('holds the camera still through beat 4', () => {
    const alive = beat('alive');
    expect(cameraGap(frameAt(alive.from, layout), frameAt(alive.to - 1e-9, layout))).toBe(0);
  });

  // Review fix 4: no dead scroll on the way back. The camera settles through the whole plaza beat (so the
  // first scroll up from the end visibly moves it), and the plaza's chrome only lives over its last stretch.
  it('settles over the plaza through the whole hub beat: every scroll step there moves the camera', () => {
    const hub = beat('hub');
    const len = hub.to - hub.from;
    for (let k = 0; k < 20; k++) {
      const p = hub.from + (k + 0.5) * (len / 20);
      expect(cameraGap(frameAt(p, layout), frameAt(p + len / 40, layout)), `p ${p}`).toBeGreaterThan(1e-4);
    }
  });

  // Review round 2, fix 4: the way back starts at once. Within the first 30 px of scroll up from the plaza
  // the dark stall moves visibly on screen (≥ 2 px), at both layouts' views.
  it('the first 30 px of scroll up from the plaza visibly move the view (≥ 2 px on screen)', () => {
    const view = layout === 'mobile' ? { w: 390, h: 844 } : { w: 1440, h: 900 };
    const run = (FILM_HEIGHT_VH - 1) * view.h;
    const dark = HUB.find((x) => x.kind === 'dark')!;
    const point: [number, number, number] = [dark.x, 2, dark.z - 1.36];
    for (const px of [10, 20, 30]) {
      const a = project(frameAt(1, layout).camera, view, point);
      const b = project(frameAt(1 - px / run, layout).camera, view, point);
      if (px === 30) expect(Math.hypot(a.x - b.x, a.y - b.y), `${px} px`).toBeGreaterThanOrEqual(2);
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${px} px`).toBeGreaterThan(0);
    }
  });

  it('the plaza\'s chrome (hub ≥ 0.5) turns on only within ~40 px of scroll from the end (at 390 × 844)', () => {
    const run = (FILM_HEIGHT_VH - 1) * 844;
    const on = samples(1e-5).find((p) => frameAt(p, layout).hub >= 0.5)!;
    expect((1 - on) * run).toBeLessThan(40);
    expect((1 - on) * run).toBeGreaterThan(5);
  });

  it('beat 4: once built, the page becomes explorable (its glowing outline and label), only inside the beat', () => {
    const alive = beat('alive');
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      const explore = f.exploreCase === 0 ? f.explore : 0;
      if (p <= alive.from || p >= alive.to) expect(explore, `p ${p}`).toBe(0);
      if (p > alive.from && p < alive.to) expect(f.exploreCase, `p ${p}`).toBe(0);
      expect(explore, `p ${p}`).toBeGreaterThanOrEqual(0);
      expect(explore, `p ${p}`).toBeLessThanOrEqual(1);
    }
    // A deep link to #vida lands on the explorable page.
    expect(frameAt(beatMid(alive), layout).explore).toBe(1);
  });

  it('beat 4: the explore cue is full right after the build settles, with little scroll in between', () => {
    const alive = beat('alive');
    const settled = samples(1e-4).find((p) => frameAt(p, layout).settle >= 0.999)!;
    const cued = samples(1e-4).find((p) => frameAt(p, layout).explore >= 0.5)!;
    // The settled site is explorable no later than the alive beat's start plus a sliver, and at most ~0.25 vh of idle scroll separates the two.
    expect(settled).toBeLessThanOrEqual(alive.from);
    expect((cued - settled) * RUN).toBeLessThan(0.25);
    expect(frameAt(alive.from + 0.08 * (alive.to - alive.from), layout).explore).toBe(1);
    // It fades out again near the end of the beat.
    expect(frameAt(alive.to - 0.02 * (alive.to - alive.from), layout).explore).toBeLessThan(0.5);
  });

  it('beat 4 plays no video: the frame has no clip state at all', () => {
    const f = frameAt(beatMid(beat('alive')), layout) as unknown as Record<string, unknown>;
    for (const key of ['alive', 'caption', 'clipNear']) expect(f, key).not.toHaveProperty(key);
  });

  it('no beat is a placeholder any more: nothing dims anywhere in the film', () => {
    for (const p of samples(1e-3)) expect(frameAt(p, layout).placeholder, `p ${p}`).toBe(0);
  });

  it('the exit: one continuous camera from Le Tigre\'s hold, out through its glass, up to the arrival frame over the plaza', () => {
    const exit = beat('exit');
    // It starts exactly where beat 4 holds.
    expect(cameraGap(frameAt(exit.from, layout), frameAt(beat('alive').to - 1e-9, layout))).toBeLessThan(1e-6);
    let prev = frameAt(exit.from, layout);
    let worst = 0;
    const phases: string[] = [];
    for (const p of samples()) {
      if (p < exit.from) continue;
      const f = frameAt(p, layout);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = f;
      const phase = f.crossed ? 'blueprint' : f.street > 0 ? 'street' : null;
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }
    expect(worst).toBeLessThan(0.12);
    // Inside the site's blueprint, then out on the street: never back, never into another shop.
    expect(phases).toEqual(['blueprint', 'street']);
    // Out through the first window (the glass at WINDOW.z).
    const out = samples().find((p) => p > exit.from && !frameAt(p, layout).crossed)!;
    const at = frameAt(out, layout).camera.position;
    expect(Math.abs(at[0] - WINDOW.x)).toBeLessThan(0.2);
    expect(Math.abs(at[2] - WINDOW.z)).toBeLessThan(0.2);
    // It arrives exactly on the arrival frame (pan 0, looking at the dark stall at the head) at the end of the scroll.
    const pose = hubPose(HUB, layout, { x: 0, z: 0 });
    const landed = frameAt(1, layout).camera;
    for (let i = 0; i < 3; i++) {
      expect(landed.position[i]).toBeCloseTo(pose.position[i], 6);
      expect(landed.target[i]).toBeCloseTo(pose.target[i], 6);
    }
    expect(landed.fov).toBeCloseTo(pose.fov, 6);
    expect(landed.roll).toBeCloseTo(0, 9);
  });

  it('the exit plays the lighter passage only around its glass; nothing of the old linear beat 5 shows', () => {
    const exit = beat('exit');
    let peak = 0;
    for (const p of samples()) {
      const f = frameAt(p, layout);
      if (p < exit.from || p > exit.to) expect(f.passage, `p ${p}`).toBe(0);
      peak = Math.max(peak, f.passage);
      expect(f.paper, `p ${p}`).toBe(false);
      expect(f.unfold, `p ${p}`).toBe(0);
      expect(f.nextGlass, `p ${p}`).toBe(0);
      if (p >= beat('alive').to) expect(f.explore, `p ${p}`).toBe(0);
    }
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(0.75);
  });

  it('the plaza: lit from the exit on, the hub (its taps, its cue) only as the camera arrives', () => {
    const street = beat('hub');
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      if (p < street.from + 0.5 * (street.to - street.from)) expect(f.hub, `p ${p}`).toBe(0);
      if (p >= street.from) expect(f.street, `p ${p}`).toBe(1);
    }
    expect(frameAt(beatMid(street), layout).hub).toBe(1);
    expect(frameAt(1, layout).hub).toBe(1);
  });

  it('Task 3\'s linear beat 5 is kept (for the shop stories): out, down the street and into the next, then the paper', () => {
    const out = createFrame();
    let prev = structuredClone(linearNext(0, layout, out));
    let worst = 0;
    const phases: string[] = [];
    for (let u = 0; u <= 1 + 1e-9; u += 2e-4) {
      const f = linearNext(Math.min(u, 1), layout, out);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = structuredClone(f);
      const phase = f.crossed ? 'blueprint' : f.paper ? 'paper' : f.street > 0 ? 'street' : null;
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }
    expect(worst).toBeLessThan(0.12);
    expect(phases).toEqual(['blueprint', 'street', 'paper']);
    const into = linearNext(LINEAR_NEXT.cross + 1e-4, layout, createFrame()).camera.position;
    expect(Math.abs(into[0] - (NEXT_SHOP_X + WINDOW.x))).toBeLessThan(0.05);
    const end = linearNext(1, layout, createFrame());
    expect(end.camera.target[0]).toBeCloseTo(nextPageCentre(layout)[0], 6);
    expect(end.unfold).toBe(1);
    const n = PAPER[layout].folds;
    for (let i = 0; i < n; i++) expect(end.folds[i]).toBe(1);
    expect(linearNext(0, layout, createFrame()).unfold).toBe(0);
  });

  it('beat 3: the blueprint HUD labels show only during the build, follow their pieces and decode by the snap', () => {
    expect(HUD_LABELS).toEqual(['header', 'hero', 'text', 'buttons', 'size']);
    const build = beat('build');
    let seen = 0;
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      expect(f.hud).toHaveLength(HUD_COUNT);
      expect(f.decode).toHaveLength(HUD_COUNT);
      if (p < build.from || p >= build.to) for (const h of f.hud) expect(h, `p ${p}`).toBe(0);
      // A piece's label shows only once the piece is flying in.
      for (let i = 0; i < 3; i++) if (f.appear[i] === 0) expect(f.hud[i], `p ${p} label ${i}`).toBe(0);
      // A label is fully decoded once its piece has clicked in (both buttons for theirs).
      for (let i = 0; i < 3; i++) if (f.flood[i] >= 1) expect(f.decode[i], `p ${p} label ${i}`).toBe(1);
      if (f.flood[3] < 0.5 || f.flood[4] < 0.5) expect(f.decode[3], `p ${p}`).toBeLessThan(1);
      if (f.hud.every((h) => h === 1)) seen++;
    }
    expect(seen).toBeGreaterThan(0);
    // Gone once the build has settled (and in beat 4).
    expect(frameAt(build.to, layout).hud.every((h) => h === 0)).toBe(true);
    expect(frameAt(beatMid(beat('alive')), layout).hud.every((h) => h === 0)).toBe(true);
  });

  it('fills a given frame in place: no new objects or arrays', () => {
    const out = createFrame();
    const refs = [out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood];
    const returned = frameAt(0.42, layout, out);
    expect(returned).toBe(out);
    expect([out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood]).toEqual(refs);
    refs.forEach((ref, i) => expect([out.camera, out.camera.position, out.camera.target, out.snap, out.draw, out.flood][i]).toBe(ref));
  });
});

/** The share of the view's height the settled page fills (the page faces the camera once settled). */
function pageFill(layout: Layout): number {
  const f = frameAt(BEATS.find((b) => b.id === 'build')!.to, layout);
  const c = pageCentre(layout);
  const d = Math.hypot(c[0] - f.camera.position[0], c[1] - f.camera.position[1], c[2] - f.camera.position[2]);
  return LAYOUTS[layout].page.h / (2 * d * Math.tan(((f.camera.fov / 2) * Math.PI) / 180));
}

describe('pacing (owner, 2026-12-01: each section about the same scroll)', () => {
  const build = beat('build');
  const ref = build.to - build.from;
  const within = (value: number, target: number) => Math.abs(value - target) / target;

  it('the exit, out through the glass and up over the plaza, takes one build of scroll (±25 %)', () => {
    const exit = beat('exit');
    expect(within(exit.to - exit.from, ref)).toBeLessThanOrEqual(0.25);
    // The camera is moving through all of it (no dead scroll at its end).
    const moved = (p: number) => cameraGap(frameAt(p, 'mobile'), frameAt(p + 0.002, 'mobile'));
    expect(moved(exit.to - 0.05 * (exit.to - exit.from))).toBeGreaterThan(0);
  });

  it('the scroll ends on the plaza: the last frame is the arrival frame, the hub the last scroll beat', () => {
    for (const layout of LAYOUT_NAMES) {
      const end = frameAt(1, layout);
      expect(end.beat).toBe('hub');
      expect(cameraGap(end, { ...end, camera: hubPose(HUB, layout, { x: 0, z: 0 }) })).toBeLessThan(1e-9);
    }
  });

  it('beats 1-4 are untouched: their p ranges map to the same px as the owner approved', () => {
    // 2281 px per build section at 390 × 844 (the reference): the build still takes it.
    expect((build.to - build.from) * (FILM_HEIGHT_VH - 1) * 844).toBeCloseTo(2281, 0);
  });
});

describe('layout', () => {
  it('a phone sees its built site with air around it: 76-84% of the height once settled', () => {
    const fill = pageFill('mobile');
    expect(fill).toBeGreaterThanOrEqual(0.76);
    expect(fill).toBeLessThanOrEqual(0.84);
  });

  it('a phone sees the whole settled page inside the view, a little above centre', () => {
    const f = frameAt(BEATS.find((b) => b.id === 'build')!.to, 'mobile');
    const c = pageCentre('mobile');
    // The camera looks a little below the page's centre, so the page sits a touch high (clear of the bottom chrome).
    expect(f.camera.target[1]).toBeLessThan(c[1]);
    expect(c[1] - f.camera.target[1]).toBeLessThan(0.05 * LAYOUTS.mobile.page.h * 2);
  });

  it('a portrait view builds in the phone layout', () => {
    expect(layoutFor(390 / 844)).toBe('mobile');
    expect(layoutFor(0.99)).toBe('mobile');
    expect(layoutFor(1440 / 900)).toBe('desktop');
  });

  it('starts closer to the shop on a desktop than on a phone (the phone needs the width)', () => {
    expect(frameAt(0, 'mobile').camera.position[2]).toBeGreaterThan(frameAt(0, 'desktop').camera.position[2]);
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
