import { describe, expect, it } from 'vitest';
import { getProject, projects } from './projects';
import es from '../../messages/es.json';
import { BEATS, BEAT_VH, FEATURED, FILM_HEIGHT_VH, FIRST_CASE, SCROLL_BEATS, beatAt, beatByAnchor, beatMid, beatValues } from './story';

describe('the film story', () => {
  // Spec §8f (revised): act 1 (night, dive, build, alive), out through the glass, and the scroll ends
  // on the plaza (the hub). The finale (your business) is reached by a tap on the dark stall, never by scroll.
  it('has the beats in order: act 1, the exit, the hub, and the tap-only finale', () => {
    expect(BEATS.map((b) => b.id)).toEqual(['night', 'dive', 'build', 'alive', 'exit', 'hub', 'finale']);
    expect(SCROLL_BEATS.map((b) => b.id)).toEqual(['night', 'dive', 'build', 'alive', 'exit', 'hub']);
  });

  it('is contiguous from 0 to 1, every scroll beat with a length; the finale takes no scroll and sits on the plaza at 1', () => {
    expect(BEATS[0].from).toBe(0);
    expect(SCROLL_BEATS.at(-1)!.to).toBe(1);
    for (let i = 0; i < SCROLL_BEATS.length; i++) {
      expect(SCROLL_BEATS[i].to, SCROLL_BEATS[i].id).toBeGreaterThan(SCROLL_BEATS[i].from);
      if (i > 0) expect(SCROLL_BEATS[i].from, SCROLL_BEATS[i].id).toBe(SCROLL_BEATS[i - 1].to);
    }
    const finale = BEATS.at(-1)!;
    expect(finale.id).toBe('finale');
    expect([finale.from, finale.to]).toEqual([1, 1]);
    expect(BEAT_VH.finale).toBe(0);
  });

  it('has unique anchors, the ones the deep links use', () => {
    const anchors = BEATS.map((b) => b.anchor);
    expect(new Set(anchors).size).toBe(anchors.length);
    expect(anchors).toEqual(['noche', 'cristal', 'construccion', 'vida', 'salida', 'plaza', 'contacto']);
  });

  // The owner's pacing rule (2026-12-01): each section about the same scroll. Beats 1-4 keep their px,
  // the exit is one section, the plaza a short settle where the scroll ends: about 10.5 viewport heights.
  it('is about 10.5 viewport heights long, every beat its own scroll in vh', () => {
    expect(FILM_HEIGHT_VH).toBeGreaterThanOrEqual(10);
    expect(FILM_HEIGHT_VH).toBeLessThanOrEqual(11);
    const run = FILM_HEIGHT_VH - 1;
    for (const b of BEATS) expect((b.to - b.from) * run, b.id).toBeCloseTo(BEAT_VH[b.id], 9);
  });

  it('keeps beats 1-4 exactly as the owner approved them (their old scroll, in vh)', () => {
    const run = FILM_HEIGHT_VH - 1;
    const old = { night: [0, 0.035], dive: [0.035, 0.195], build: [0.195, 0.4029], alive: [0.4029, 0.48] } as const;
    for (const b of BEATS.slice(0, 4)) {
      const [from, to] = old[b.id as keyof typeof old];
      expect(b.from * run, b.id).toBeCloseTo(from * 13, 9);
      expect(b.to * run, b.id).toBeCloseTo(to * 13, 9);
    }
  });

  it('the exit is one section (a build of scroll), the plaza settles over half of beat 4\'s hold', () => {
    expect(BEAT_VH.exit).toBeCloseTo(BEAT_VH.build, 9);
    expect(BEAT_VH.hub).toBeCloseTo(0.5 * BEAT_VH.alive, 9);
  });

  it('finds the beat at any progress: the plaza at 1 (the scroll ends there), never the tap-only finale', () => {
    expect(beatAt(0).id).toBe('night');
    expect(beatAt(BEATS[2].from).id).toBe('build');
    expect(beatAt(1).id).toBe('hub');
    expect(beatAt(-1).id).toBe('night');
    expect(beatAt(2).id).toBe('hub');
  });

  it('finds a beat by its anchor and gives where a deep link lands (the build lands on the finished site, the rest in the middle)', () => {
    const build = beatByAnchor('construccion')!;
    expect(build.id).toBe('build');
    expect(beatMid(build)).toBeCloseTo(build.from + (build.to - build.from) * 0.74, 12);
    expect(beatByAnchor('nope')).toBeUndefined();
  });

  it('names the featured case beat 4 shows: Le Tigre comes alive (the only case in the scroll now)', () => {
    const by = Object.fromEntries(BEATS.map((b) => [b.id, b.project]));
    expect(by.alive).toBe('le-tigre-cakes');
    expect(BEATS.filter((b) => b.project).map((b) => b.id)).toEqual(['alive']);
    for (const b of BEATS.filter((x) => x.project)) expect(getProject(b.project!)?.featured, b.id).toBe(true);
  });

  it('takes the featured order from the data: featured[0] is the guided first story', () => {
    expect(FEATURED).toEqual(projects.filter((p) => p.featured).map((p) => p.slug));
    expect(FEATURED.length).toBeGreaterThanOrEqual(1);
    expect(FEATURED.length).toBeLessThanOrEqual(3);
    expect(FIRST_CASE).toBe(FEATURED[0]);
  });

  it('#plaza lands on the plaza once the camera has settled there, #contacto on the plaza at the very end', () => {
    const hub = beatByAnchor('plaza')!;
    expect(hub.id).toBe('hub');
    // On the arrival frame, at the very end of the scroll (review fix 4: the camera settles until then).
    expect(beatMid(hub)).toBe(1);
    expect(beatMid(beatByAnchor('contacto')!)).toBe(1);
    expect(beatByAnchor('siguiente')).toBeUndefined();
    expect(beatByAnchor('calle')).toBeUndefined();
  });

  // Review fix 13: the plaza's copy is built from the data, so it grows with N and names no client itself.
  it('builds the exit and plaza copy from the data, never naming a client in the messages', () => {
    for (const p of projects) {
      expect(es.film.beats.hub.body).not.toContain(p.name);
      expect(es.film.beats.exit.body).not.toContain(p.name);
    }
    const hub = beatValues('hub', 'es');
    for (const p of projects.filter((x) => x.kind === 'business')) expect(hub.clients).toContain(p.name);
    for (const p of projects.filter((x) => x.kind === 'product')) expect(hub.products).toContain(p.name);
    expect(hub.clients).toBe('Le Tigre Cakes y Los Tres Toboganes');
    expect(beatValues('hub', 'ca').products).toBe('QuestDay, SakurAI i Rally Voley');
    expect(beatValues('hub', 'en').products).toBe('QuestDay, SakurAI and Rally Voley');
    expect(beatValues('exit', 'es')).toEqual({ lead: getProject(FEATURED[0])!.name });
    expect(beatValues('night', 'es')).toEqual({});
  });
});
