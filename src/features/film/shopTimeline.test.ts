import { describe, expect, it } from 'vitest';
import { getProject, projects } from '@/content/projects';
import { SECTION_VH } from '@/content/story';
import { HUB, project, slotPoint } from './hub';
import { FWD, PLAZA_HALF, POND, RIGHT, STALL } from './plaza';
import { SHOP_STORY, STORY_HEIGHT_VH, STORY_STORIES, facingPose, shopFrameAt, storyFrameAt, storyOf, windowOf } from './shopTimeline';
import { createFrame, type FilmFrame, type Layout } from './timeline';

const LAYOUT_NAMES: Layout[] = ['mobile', 'desktop'];
const VIEW: Record<Layout, { w: number; h: number }> = { mobile: { w: 390, h: 844 }, desktop: { w: 1440, h: 900 } };
const samples = (step: number) => Array.from({ length: Math.round(1 / step) + 1 }, (_, i) => Math.min(i * step, 1));

function cameraGap(a: FilmFrame, b: FilmFrame): number {
  let worst = Math.abs(a.camera.fov - b.camera.fov) + Math.abs(a.camera.roll - b.camera.roll);
  for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(a.camera.position[i] - b.camera.position[i]), Math.abs(a.camera.target[i] - b.camera.target[i]));
  return worst;
}
/** How much of the view is light at a frame: the pane turned to light, the warm flash, a passage's. */
const light = (f: FilmFrame) => Math.max(f.glass, f.exitGlass, f.flash, f.passage);

describe('the stories (spec §8f/§8g: every client with film media has one, its build style from its data)', () => {
  it('a story for every project with film media, none for the products', () => {
    expect(STORY_STORIES.map((s) => s.slug).sort()).toEqual(projects.filter((p) => p.film).map((p) => p.slug).sort());
    for (const p of projects) {
      const story = storyOf(p.slug);
      if (!p.film) expect(story, p.slug).toBeNull();
      else {
        expect(story!.build, p.slug).toBe(p.film.build);
        expect(story!.slot.slug).toBe(p.slug);
      }
    }
    expect(storyOf('nope')).toBeNull();
    expect(storyOf('')).toBeNull();
  });

  it('Le Tigre flies in, Los Tres Toboganes unfolds as paper (as the data says)', () => {
    expect(getProject('le-tigre-cakes')!.film!.build).toBe('fly');
    expect(getProject('los-3-toboganes')!.film!.build).toBe('paper');
  });

  it('the same stall built the other way follows the style it is given, not its slug', () => {
    const toboganes = storyOf('los-3-toboganes')!;
    const flown = storyFrameAt({ ...toboganes, build: 'fly' }, SHOP_STORY.build[1], 'mobile');
    expect(flown.crossed).toBe(true);
    expect(flown.paper).toBe(false);
    expect(flown.build).toBe(1);
    const folded = storyFrameAt(toboganes, SHOP_STORY.build[1], 'mobile');
    expect(folded.paper).toBe(true);
    expect(folded.crossed).toBe(false);
    expect(folded.unfold).toBe(1);
  });

  it('every stall with a story has an opening to dive through: under its noren, across its front', () => {
    for (const s of STORY_STORIES) {
      const w = windowOf(s.slot);
      expect(w.z, s.slug).toBe(STALL.front);
      expect(w.w, s.slug).toBeLessThan(s.slot.width);
      expect(w.y - w.h / 2, s.slug).toBeGreaterThan(0.5);
      expect(w.y + w.h / 2, s.slug).toBeLessThan(2.3);
    }
  });
});

describe.each(LAYOUT_NAMES)('shopFrameAt (%s)', (layout) => {
  it.each(STORY_STORIES.map((s) => s.slug))('%s: pure, the same q gives the same frame whatever came before', (slug) => {
    const fresh = shopFrameAt(slug, 0.42, layout);
    const reused = createFrame();
    for (const q of [0.9, 0.1, 0.6, 1, 0]) shopFrameAt(slug, q, layout, reused);
    shopFrameAt(slug, 0.42, layout, reused);
    expect(reused).toEqual(fresh);
  });

  it.each(STORY_STORIES.map((s) => s.slug))('%s: continuous; the camera only jumps through a pane of light', (slug) => {
    const out = createFrame();
    let prev = structuredClone(shopFrameAt(slug, 0, layout, out));
    let jumps = 0;
    for (const q of samples(5e-5).slice(1)) {
      const f = shopFrameAt(slug, q, layout, out);
      const gap = cameraGap(prev, f);
      if (gap > 0.12) {
        // A jump is the camera passing a window (in or out): one side of it is all light.
        expect(prev.crossed !== f.crossed || prev.paper !== f.paper, `${slug} q ${q}`).toBe(true);
        expect(Math.max(light(prev), light(f)), `${slug} q ${q}`).toBeGreaterThanOrEqual(0.9);
        jumps++;
      }
      prev = structuredClone(f);
    }
    expect(jumps).toBeLessThanOrEqual(2);
  });

  it.each(STORY_STORIES.map((s) => s.slug))('%s: starts and ends facing its stall (the fly to it and back lands there)', (slug) => {
    const story = storyOf(slug)!;
    const pose = facingPose(story.slot, layout);
    for (const q of [0, 1]) {
      const f = shopFrameAt(slug, q, layout);
      expect(cameraGap(f, { ...f, camera: pose } as FilmFrame), `q ${q}`).toBeLessThan(1e-9);
      expect(f.street).toBe(1);
      expect(f.crossed || f.paper).toBe(false);
    }
    // Facing it: the front's centre is near the middle of the view, the camera out in front of its facade.
    const front = project(pose, VIEW[layout], slotPoint(story.slot, 0, 1.75, STALL.front));
    expect(front.depth).toBeGreaterThan(3);
    expect(Math.abs(front.x - VIEW[layout].w / 2)).toBeLessThan(VIEW[layout].w * 0.2);
    expect(Math.abs(front.y - VIEW[layout].h / 2)).toBeLessThan(VIEW[layout].h * 0.25);
  });

  it.each(STORY_STORIES.map((s) => s.slug))('%s: faced from inside the plaza, in front of it, never over the pond', (slug) => {
    const story = storyOf(slug)!;
    const pose = facingPose(story.slot, layout);
    const [x, , z] = pose.position;
    const across = x * RIGHT[0] + z * RIGHT[2];
    const along = x * FWD[0] + z * FWD[2];
    expect(Math.abs(across)).toBeLessThan(PLAZA_HALF.across);
    expect(Math.abs(along)).toBeLessThan(PLAZA_HALF.along);
    const da = (x - POND.centre[0]) * RIGHT[0] + (z - POND.centre[2]) * RIGHT[2];
    const db = (x - POND.centre[0]) * FWD[0] + (z - POND.centre[2]) * FWD[2];
    expect((da / POND.ra) ** 2 + (db / POND.rb) ** 2, 'outside the pond').toBeGreaterThan(1);
    const out = Math.hypot(x - story.slot.x, z - story.slot.z);
    expect(out).toBeGreaterThan(4);
    expect(out).toBeLessThan(12);
  });

  it.each(STORY_STORIES.map((s) => s.slug))('%s: dives, builds, holds explorable, comes back out; never the night, never the plaza', (slug) => {
    const story = storyOf(slug)!;
    let maxBuild = 0;
    let maxExplore = 0;
    for (const q of samples(1e-3)) {
      const f = shopFrameAt(slug, q, layout);
      expect(f.shop).toBe(true);
      expect(f.hub).toBe(0);
      expect(f.pill).toBe(0);
      expect(f.name).toBe(0);
      expect(f.cue).toBe(0);
      expect(f.idle).toBe(0);
      maxBuild = Math.max(maxBuild, story.build === 'fly' ? f.build : f.unfold);
      if (q < SHOP_STORY.hold[0] || q > SHOP_STORY.out[0]) expect(f.explore, `q ${q}`).toBe(0);
      maxExplore = Math.max(maxExplore, f.explore);
      if (f.explore > 0) expect(f.exploreCase).toBe(story.build === 'fly' ? 0 : 1);
      if (story.build === 'fly') expect(f.paper).toBe(false);
      else expect(f.crossed).toBe(false);
    }
    expect(maxBuild).toBe(1);
    expect(maxExplore).toBe(1);
    // Through the glass in the dive, back out in the out.
    const inside = shopFrameAt(slug, (SHOP_STORY.build[0] + SHOP_STORY.build[1]) / 2, layout);
    expect(inside.crossed || inside.paper).toBe(true);
    expect(inside.street).toBe(0);
    const late = shopFrameAt(slug, 0.995, layout);
    expect(late.crossed || late.paper).toBe(false);
  });

  it('Le Tigre\'s story is its stall on the plaza: the business wing\'s first place', () => {
    const slot = storyOf('le-tigre-cakes')!.slot;
    expect(slot).toBe(HUB.find((s) => s.slug === 'le-tigre-cakes'));
    expect(slot.wing).toBe('business');
    expect(slot.index).toBe(0);
  });
});

describe('pacing (owner: each section about the same scroll)', () => {
  const storyRun = STORY_HEIGHT_VH - 1;
  const px = (share: number, run: number) => share * run * 844;

  it('the build takes the reference section (2281 px at 390), the hold the approved one', () => {
    expect(px(SHOP_STORY.build[1] - SHOP_STORY.build[0], storyRun)).toBeCloseTo(SECTION_VH.build * 844, 0);
    expect(px(SHOP_STORY.build[1] - SHOP_STORY.build[0], storyRun)).toBeCloseTo(2281, -1);
    expect(px(SHOP_STORY.hold[1] - SHOP_STORY.hold[0], storyRun)).toBeCloseTo(SECTION_VH.alive * 844, 0);
  });

  it('the sections run in order and cover the story', () => {
    expect(SHOP_STORY.dive[0]).toBe(0);
    expect(SHOP_STORY.dive[1]).toBe(SHOP_STORY.build[0]);
    expect(SHOP_STORY.build[1]).toBe(SHOP_STORY.hold[0]);
    expect(SHOP_STORY.hold[1]).toBe(SHOP_STORY.out[0]);
    expect(SHOP_STORY.out[1]).toBe(1);
  });
});
