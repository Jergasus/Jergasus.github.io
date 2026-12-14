import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projects } from './projects';
import { SHOTS, SHOT_PIECES } from './shots';

/*
 * Every featured case (spec §8c) gets the full dive and build, so it needs its
 * film media: the 390 and 1440 shots with the slices of its pieces
 * (scripts/capture-shots.ts). No clips: beat 4 makes the built page itself explorable.
 */
const featured = projects.filter((p) => p.featured);
const file = (url: string) => resolve(process.cwd(), 'public', url.replace(/^\//, ''));

describe('the featured cases', () => {
  it('are two or three (spec §8c), Le Tigre and Los Tres Toboganes today', () => {
    expect(featured.map((p) => p.slug)).toEqual(['le-tigre-cakes', 'los-3-toboganes']);
  });

  it.each(featured.map((p) => [p.slug, p] as const))('%s is a live business with film media', (_slug, p) => {
    expect(p.kind).toBe('business');
    expect(p.liveUrl).toMatch(/^https:\/\//);
    expect(p.film).not.toBeNull();
  });
});

describe.each(featured.map((p) => [p.slug, p] as const))('%s film media', (slug, project) => {
  const data = SHOTS[slug as keyof typeof SHOTS];

  it('has slice metadata for both shots', () => {
    expect(data, slug).toBeDefined();
    // a first screen at the layout's width, no taller than the screen (cropped to its first section's end when that is
    // shorter: fix round 1, m6)
    expect(data['390'].width).toBe(390);
    expect(data['390'].height).toBeLessThanOrEqual(844);
    expect(data['390'].height).toBeGreaterThan(844 * 0.6);
    expect(data['1440'].width).toBe(1440);
    expect(data['1440'].height).toBeLessThanOrEqual(900);
    expect(data['1440'].height).toBeGreaterThan(900 * 0.6);
  });

  it.each([
    ['mobile', '390'],
    ['desktop', '1440'],
  ] as const)('%s: the project points at the %s shot, which exists, with every piece inside it', (layout, size) => {
    const shot = data[size];
    expect(project.film![layout].shot).toBe(shot.image);
    expect(shot.image).toBe(`/film/shots/${slug}.${size}.webp`);
    expect(existsSync(file(shot.image)), shot.image).toBe(true);
    expect(statSync(file(shot.image)).size).toBeLessThan(400_000);
    for (const name of SHOT_PIECES) {
      const [x0, y0, x1, y1] = shot.slices[name];
      expect(x0, name).toBeGreaterThanOrEqual(0);
      expect(y0, name).toBeGreaterThanOrEqual(0);
      expect(x1, name).toBeLessThanOrEqual(1);
      expect(y1, name).toBeLessThanOrEqual(1);
      expect(x1, name).toBeGreaterThan(x0);
      expect(y1, name).toBeGreaterThan(y0);
    }
  });

  it('plays no video in the film (owner, 2026-12-01: the scroll stays continuous)', () => {
    expect(Object.keys(project.film!.mobile)).toEqual(['shot']);
    expect(Object.keys(project.film!.desktop)).toEqual(['shot']);
    expect(existsSync(resolve(process.cwd(), 'public/film/clips'))).toBe(false);
  });
});
