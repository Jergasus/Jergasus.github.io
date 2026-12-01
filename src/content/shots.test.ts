import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projects } from './projects';
import { SHOTS, SHOT_PIECES } from './shots';

/*
 * Every featured case (spec §8c) gets the full dive and build, so it needs its
 * film media: the 390 and 1440 shots with the slices of its pieces
 * (scripts/capture-shots.ts) and a clip per size for the moment it comes alive.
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
    expect(data['390']).toMatchObject({ width: 390, height: 844 });
    expect(data['1440']).toMatchObject({ width: 1440, height: 900 });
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

  it.each([
    ['mobile', '390'],
    ['desktop', '1440'],
  ] as const)('%s: its clip exists and stays within the 1.2 MB budget', (layout, size) => {
    const clip = project.film![layout].clip;
    expect(clip).toBe(`/film/clips/${slug}.${size}.mp4`);
    expect(existsSync(file(clip)), clip).toBe(true);
    expect(statSync(file(clip)).size).toBeLessThanOrEqual(1_258_291);
  });
});
