import { describe, expect, it } from 'vitest';
import { getProject, projects } from './projects';
import { BEATS, FEATURED, FILM_HEIGHT_VH, FIRST_CASE, NEXT_CASE, beatAt, beatByAnchor, beatMid } from './story';

describe('the film story', () => {
  it('has the seven beats in order', () => {
    expect(BEATS.map((b) => b.id)).toEqual(['night', 'dive', 'build', 'alive', 'next', 'street', 'finale']);
  });

  it('is contiguous from 0 to 1, every beat with a length', () => {
    expect(BEATS[0].from).toBe(0);
    expect(BEATS.at(-1)!.to).toBe(1);
    for (let i = 0; i < BEATS.length; i++) {
      expect(BEATS[i].to, BEATS[i].id).toBeGreaterThan(BEATS[i].from);
      if (i > 0) expect(BEATS[i].from, BEATS[i].id).toBe(BEATS[i - 1].to);
    }
  });

  it('has unique anchors, the ones the deep links use', () => {
    const anchors = BEATS.map((b) => b.anchor);
    expect(new Set(anchors).size).toBe(anchors.length);
    expect(anchors).toEqual(['noche', 'cristal', 'construccion', 'vida', 'siguiente', 'calle', 'contacto']);
  });

  it('is about 12-16 viewport heights long (spec §4)', () => {
    expect(FILM_HEIGHT_VH).toBeGreaterThanOrEqual(12);
    expect(FILM_HEIGHT_VH).toBeLessThanOrEqual(16);
  });

  it('finds the beat at any progress, the last one at 1', () => {
    expect(beatAt(0).id).toBe('night');
    expect(beatAt(BEATS[2].from).id).toBe('build');
    expect(beatAt(1).id).toBe('finale');
    expect(beatAt(-1).id).toBe('night');
    expect(beatAt(2).id).toBe('finale');
  });

  it('finds a beat by its anchor and gives where a deep link lands (the build lands on the finished site, the rest in the middle)', () => {
    const build = beatByAnchor('construccion')!;
    expect(build.id).toBe('build');
    expect(beatMid(build)).toBeCloseTo(build.from + (build.to - build.from) * 0.74, 12);
    expect(beatByAnchor('nope')).toBeUndefined();
  });

  it('names the featured case each case beat shows: Le Tigre comes alive, Los Tres Toboganes is next', () => {
    const by = Object.fromEntries(BEATS.map((b) => [b.id, b.project]));
    expect(by.alive).toBe('le-tigre-cakes');
    expect(by.next).toBe('los-3-toboganes');
    for (const b of BEATS.filter((x) => x.project)) expect(getProject(b.project!)?.featured, b.id).toBe(true);
  });

  it('takes the featured order from the data: featured[0] is the first dive, featured[1] the second', () => {
    expect(FEATURED).toEqual(projects.filter((p) => p.featured).map((p) => p.slug));
    expect(FEATURED.length).toBeGreaterThanOrEqual(2);
    expect(FEATURED.length).toBeLessThanOrEqual(3);
    const by = Object.fromEntries(BEATS.map((b) => [b.id, b.project]));
    expect(by.alive).toBe(FEATURED[0]);
    expect(by.next).toBe(FEATURED[1]);
    expect(FIRST_CASE).toBe(FEATURED[0]);
    expect(NEXT_CASE).toBe(FEATURED[1]);
  });

  it('beat 5 lands on the second site built and explorable (near the end of the beat)', () => {
    const next = beatByAnchor('siguiente')!;
    expect(next.id).toBe('next');
    expect(next.land).toBeGreaterThan(0.8);
    expect(next.land).toBeLessThan(0.95);
  });
});
