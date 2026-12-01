import { describe, expect, it } from 'vitest';
import { BEATS, FILM_HEIGHT_VH, beatMid } from '@/content/story';
import { NEXT_SHOP_X } from './street';
import { createFrame, fitFov, frameAt, HUD_COUNT, HUD_LABELS, layoutFor, LAYOUTS, NEXT_PHASES, nextPageCentre, pageCentre, PAPER, PIECE_COUNT, WINDOW, type FilmFrame, type Layout } from './timeline';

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
    expect(frameAt(1, layout).beat).toBe('finale');
    expect(frameAt(0, layout).p).toBe(0);
  });

  it('keeps the camera continuous at every beat boundary', () => {
    for (const b of BEATS.slice(1)) {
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

  it('shows the WhatsApp pill only from the contacto beat on (spec: no interruption during the film)', () => {
    const finale = beat('finale');
    for (const p of samples(1e-3)) {
      const { pill } = frameAt(p, layout);
      if (p < finale.from) expect(pill, `p ${p}`).toBe(0);
      if (p >= finale.from + 0.012) expect(pill, `p ${p}`).toBe(1);
    }
  });

  it('holds the camera still through beat 4 and through the placeholder beats after beat 5', () => {
    const alive = beat('alive');
    expect(cameraGap(frameAt(alive.from, layout), frameAt(alive.to - 1e-9, layout))).toBe(0);
    expect(cameraGap(frameAt(beat('next').to, layout), frameAt(1, layout))).toBe(0);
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

  it('beats 4 and 5 are real: the dimmed placeholder starts only after beat 5', () => {
    const next = beat('next');
    for (const p of samples(1e-3)) if (p <= next.to) expect(frameAt(p, layout).placeholder, `p ${p}`).toBe(0);
    expect(frameAt(beatMid(beat('street')), layout).placeholder).toBeGreaterThan(0);
  });

  it('beat 5: one continuous camera out of the window, down the street and into the next (exit → glide → dive)', () => {
    const next = beat('next');
    // It starts exactly where beat 4 holds.
    expect(cameraGap(frameAt(next.from, layout), frameAt(beat('alive').to - 1e-9, layout))).toBeLessThan(1e-6);
    let prev = frameAt(next.from, layout);
    let worst = 0;
    const phases: string[] = [];
    for (const p of samples()) {
      if (p < next.from || p > next.to) continue;
      const f = frameAt(p, layout);
      worst = Math.max(worst, cameraGap(prev, f));
      prev = f;
      const phase = f.crossed ? 'blueprint' : f.paper ? 'paper' : f.street > 0 ? 'street' : null;
      if (phase && phases.at(-1) !== phase) phases.push(phase);
    }
    expect(worst).toBeLessThan(0.12);
    // Inside the first site's blueprint, out on the street, then inside the next shop: never back.
    expect(phases).toEqual(['blueprint', 'street', 'paper']);
    // Out through the first window (the glass at WINDOW.z) and in through the next one, 1 m either side of it.
    const out = samples().find((p) => p > next.from && !frameAt(p, layout).crossed)!;
    const at = frameAt(out, layout).camera.position;
    expect(Math.abs(at[0] - WINDOW.x)).toBeLessThan(0.2);
    expect(Math.abs(at[2] - WINDOW.z)).toBeLessThan(0.2);
    const into = samples().find((p) => p > next.from && frameAt(p, layout).paper)!;
    const at2 = frameAt(into, layout).camera.position;
    expect(Math.abs(at2[0] - (NEXT_SHOP_X + WINDOW.x))).toBeLessThan(0.05);
    expect(Math.abs(at2[2] - WINDOW.z)).toBeLessThan(0.2);
    // The glide: the camera stands back on the street, well in front of the facades.
    const mid = frameAt(next.from + 0.25 * (next.to - next.from), layout).camera.position;
    expect(mid[2]).toBeGreaterThan(3);
    // It ends facing the next site's page, as beat 3 ended facing the first.
    const end = frameAt(next.to, layout).camera;
    const c = nextPageCentre(layout);
    expect(end.position[0]).toBeCloseTo(c[0], 6);
    expect(end.target[0]).toBeCloseTo(c[0], 6);
    expect(end.target[2]).toBeCloseTo(c[2], 6);
    expect(end.fov).toBeCloseTo(LAYOUTS[layout].fov, 9);
    expect(end.roll).toBeCloseTo(0, 9);
  });

  it('beat 5: the paper unfold is 0 before the beat and 1 after it', () => {
    const next = beat('next');
    const n = PAPER[layout].folds;
    let between = 0;
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      expect(f.unfold).toBeGreaterThanOrEqual(0);
      expect(f.unfold).toBeLessThanOrEqual(1);
      if (p <= next.from) {
        expect(f.unfold, `p ${p}`).toBe(0);
        expect(f.flaps, `p ${p}`).toBe(0);
        for (let i = 0; i < n; i++) expect(f.folds[i], `p ${p}`).toBe(0);
        for (const v of f.pop) expect(v, `p ${p}`).toBe(0);
        expect(f.paper).toBe(false);
      }
      if (p >= next.to) {
        expect(f.unfold, `p ${p}`).toBe(1);
        expect(f.flaps, `p ${p}`).toBe(1);
        for (let i = 0; i < n; i++) expect(f.folds[i], `p ${p}`).toBe(1);
        for (const v of f.pop) expect(v, `p ${p}`).toBe(1);
        expect(f.ink, `p ${p}`).toBe(1);
        expect(f.paper).toBe(true);
      }
      if (f.unfold > 0.05 && f.unfold < 0.95) between++;
    }
    expect(between).toBeGreaterThan(10);
    // It unfolds in order: the side flaps first, then the folds top to bottom, then the pieces flop into place.
    const flapsDone = samples(1e-4).find((p) => frameAt(p, layout).flaps >= 1)!;
    const foldStarts = Array.from({ length: n }, (_, i) => samples(1e-4).find((p) => frameAt(p, layout).folds[i] > 0)!);
    expect(foldStarts[0]).toBeGreaterThanOrEqual(flapsDone - 0.01);
    for (let i = 1; i < n; i++) expect(foldStarts[i]).toBeGreaterThan(foldStarts[i - 1]);
  });

  it('beat 5: the next site is explorable once unfolded, only inside the beat; the landing is on it', () => {
    const next = beat('next');
    for (const p of samples(1e-3)) {
      const f = frameAt(p, layout);
      if (f.exploreCase === 1 && f.explore > 0) {
        expect(p, `p ${p}`).toBeGreaterThan(next.from);
        expect(p, `p ${p}`).toBeLessThan(next.to);
        expect(f.unfold, `p ${p}`).toBe(1);
      }
      if (p >= next.to) expect(f.explore, `p ${p}`).toBe(0);
    }
    const landed = frameAt(beatMid(next), layout);
    expect(landed.exploreCase).toBe(1);
    expect(landed.explore).toBe(1);
    expect(landed.paper).toBe(true);
    expect(landed.ink).toBe(1);
  });

  it('beat 5 reuses the dive at a lighter weight: a softer warm passage only around its two glasses', () => {
    const next = beat('next');
    let peak = 0;
    for (const p of samples()) {
      const f = frameAt(p, layout);
      if (p < next.from || p > next.to) expect(f.passage, `p ${p}`).toBe(0);
      peak = Math.max(peak, f.passage);
    }
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(0.75);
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

  it('beat 5: out of the window, down the street and into the next take one build of scroll (±25 %)', () => {
    expect(within(NEXT_PHASES.cross - beat('next').from, ref)).toBeLessThanOrEqual(0.25);
    // And the dive into the next window is not rushed: at least a quarter of it.
    expect(NEXT_PHASES.cross - NEXT_PHASES.dive).toBeGreaterThan(0.2 * ref);
  });

  it('beat 5: the paper unfold takes one build of scroll, like Le Tigre\'s build (±25 %)', () => {
    expect(within(NEXT_PHASES.settled - NEXT_PHASES.cross, ref)).toBeLessThanOrEqual(0.25);
    // The unfold itself (folds and pieces), not only the landing.
    const { from } = beat('next');
    const started = samples(1e-5).find((p) => p > from && frameAt(p, 'mobile').unfold > 0)!;
    const done = samples(1e-5).find((p) => p > from && frameAt(p, 'mobile').unfold >= 1)!;
    expect(within(done - started, ref)).toBeLessThanOrEqual(0.25);
  });

  it('beat 5: the next site stays explorable about as long as Le Tigre\'s (±25 %)', () => {
    const alive = beat('alive');
    const hold = (c: number) => {
      const on = samples(1e-5).filter((p) => frameAt(p, 'mobile').exploreCase === c && frameAt(p, 'mobile').explore >= 0.5);
      return on.at(-1)! - on[0];
    };
    expect(within(hold(1), hold(0))).toBeLessThanOrEqual(0.25);
    expect(within(beat('next').to - NEXT_PHASES.settled, alive.to - alive.from)).toBeLessThanOrEqual(0.25);
  });

  it('streets and finale have at least about one build of scroll', () => {
    for (const id of ['street', 'finale']) expect((beat(id).to - beat(id).from) / ref, id).toBeGreaterThanOrEqual(0.95);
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
